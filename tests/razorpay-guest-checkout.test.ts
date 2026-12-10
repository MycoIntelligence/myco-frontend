import {NextRequest} from 'next/server'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {POST as createOrder} from '@/app/api/create-order/route'
import {POST as verifyPayment} from '@/app/api/verify-payment/route'
import {signPaymentValue} from '@/lib/razorpay-checkout'
import {getWebsiteCustomerSession} from '@/lib/supabase/server'

const {create, fetchPayment} = vi.hoisted(() => ({create: vi.fn(), fetchPayment: vi.fn()}))

vi.mock('razorpay', () => ({
  default: class {
    orders = {create}
    payments = {fetch: fetchPayment}
  },
}))
vi.mock('@/lib/supabase/server', () => ({
  getWebsiteCustomerSession: vi.fn(async () => null),
  createWebsiteSignupAdmin: vi.fn(() => null),
}))

function post(path: string, body: object, ip?: string) {
  return new NextRequest(`https://example.test/api/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(ip ? {'x-forwarded-for': ip} : {}),
    },
    body: JSON.stringify(body),
  })
}

describe('Razorpay preview guest checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getWebsiteCustomerSession).mockResolvedValue(null)
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'grege-dev')
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_example')
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'example-secret')
    vi.stubEnv('RAZORPAY_MONTHLY_AMOUNT_PAISE', '100')
    create.mockResolvedValue({id: 'order_123', currency: 'INR'})
    fetchPayment.mockResolvedValue({order_id: 'order_123', status: 'captured'})
  })

  afterEach(() => vi.unstubAllEnvs())

  it('creates and verifies a test order without contacting Supabase', async () => {
    const response = await createOrder(post('create-order', {period: 'monthly'}))
    expect(response.status).toBe(200)
    expect(create).toHaveBeenCalledWith({amount: 100, currency: 'INR', receipt: expect.any(String)})
    const order = await response.json()
    const payload = {
      order_id: order.order_id,
      order_proof: order.order_proof,
      razorpay_order_id: order.order_id,
      razorpay_payment_id: 'pay_123',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_123'),
    }
    expect((await verifyPayment(post('verify-payment', {...payload, order_proof: '0'.repeat(64)}))).status).toBe(400)
    expect(fetchPayment).not.toHaveBeenCalled()
    const verified = await verifyPayment(post('verify-payment', payload))
    expect(verified.status).toBe(200)
    expect(await verified.json()).toEqual({ok: true})
    expect(getWebsiteCustomerSession).not.toHaveBeenCalled()
  })

  it.each([
    ['production', 'grege-dev', 'rzp_test_example'],
    ['preview', 'main', 'rzp_test_example'],
    ['preview', 'grege-dev', 'rzp_live_example'],
    [undefined, 'grege-dev', 'rzp_test_example'],
  ])('requires sign-in for %s / %s / %s', async (environment, branch, key) => {
    vi.stubEnv('VERCEL_ENV', environment)
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', branch)
    vi.stubEnv('RAZORPAY_KEY_ID', key)
    expect((await createOrder(post('create-order', {period: 'monthly'}))).status).toBe(401)
    expect((await verifyPayment(post('verify-payment', {}))).status).toBe(401)
    expect(create).not.toHaveBeenCalled()
    expect(fetchPayment).not.toHaveBeenCalled()
  })

  it('rejects amount mismatch, isolates per-IP checkout limits, and persists signed-in payment proof', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'main')
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_example')

    const {createWebsiteSignupAdmin} = await import('@/lib/supabase/server')
    const updateUserById = vi.fn(async () => ({error: null}))
    const customerUpdateEq = vi.fn(async () => ({error: null}))
    const customerUpdate = vi.fn(() => ({eq: customerUpdateEq}))
    const maybeSingle = vi.fn(async () => ({data: {id: 'cust_1', organization_id: 'org_1', purchased_seats: 1}}))
    const limit = vi.fn(() => ({maybeSingle}))
    const neq = vi.fn(() => ({limit}))
    const ilike = vi.fn(() => ({neq}))
    const select = vi.fn(() => ({ilike}))
    const upsert = vi.fn(async () => ({error: null}))
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      auth: {admin: {updateUserById}},
      from: (table: string) => (table === 'customers' ? {select, update: customerUpdate} : {upsert}),
    } as never)

    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: {id: 'usr_paid_1', email: 'buyer@acme.com', user_metadata: {myco_contact_email: 'buyer@acme.com'}, app_metadata: {}},
      supabase: {} as never,
      accessToken: 'tok',
    })

    const orderRes = await createOrder(post('create-order', {period: 'monthly'}, '198.51.100.10'))
    expect(orderRes.status).toBe(200)
    const order = await orderRes.json()

    // Mismatched amount is rejected
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 1, currency: 'INR'})
    const mismatchRes = await verifyPayment(post('verify-payment', {
      order_id: order.order_id,
      order_proof: order.order_proof,
      razorpay_order_id: order.order_id,
      razorpay_payment_id: 'pay_mismatch',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_mismatch'),
      period: 'monthly',
    }, '198.51.100.10'))
    expect(mismatchRes.status).toBe(400)
    expect(updateUserById).not.toHaveBeenCalled()

    // Valid captured payment persists user metadata & Supabase customer paid status
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const okRes = await verifyPayment(post('verify-payment', {
      order_id: order.order_id,
      order_proof: order.order_proof,
      razorpay_order_id: order.order_id,
      razorpay_payment_id: 'pay_ok123',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_ok123'),
      period: 'monthly',
    }, '198.51.100.10'))
    expect(okRes.status).toBe(200)
    expect(updateUserById).toHaveBeenCalledTimes(1)
    expect(customerUpdateEq).toHaveBeenCalledWith('id', 'cust_1')
    expect(upsert).toHaveBeenCalledTimes(1)

    // Unauthenticated flood on IP A does not block signed-in user B
    vi.mocked(getWebsiteCustomerSession).mockResolvedValueOnce(null)
    for (let i = 0; i < 20; i++) {
      await createOrder(post('create-order', {period: 'monthly'}, '203.0.113.200'))
    }
    const blockedIp = await createOrder(post('create-order', {period: 'monthly'}, '203.0.113.200'))
    expect(blockedIp.status).toBe(429)

    vi.mocked(getWebsiteCustomerSession).mockResolvedValueOnce({
      user: {id: 'usr_paid_2', email: 'other@acme.com', user_metadata: {}, app_metadata: {}},
      supabase: {} as never,
      accessToken: 'tok2',
    })
    const otherUserRes = await createOrder(post('create-order', {period: 'monthly'}, '203.0.113.201'))
    expect(otherUserRes.status).toBe(200)
  })

  it('activates signed-in customer plans on preview when auth cookie is present and surfaces DB update failures', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'grege-dev')
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_example')

    const {createWebsiteSignupAdmin} = await import('@/lib/supabase/server')
    const updateUserById = vi.fn(async () => ({error: null}))
    const customerUpdateEq = vi.fn(async () => ({error: null}))
    const customerUpdate = vi.fn(() => ({eq: customerUpdateEq}))
    const maybeSingle = vi.fn(async () => ({data: {id: 'cust_prev_1', organization_id: 'org_prev_1', purchased_seats: 2}}))
    const limit = vi.fn(() => ({maybeSingle}))
    const neq = vi.fn(() => ({limit}))
    const ilike = vi.fn(() => ({neq}))
    const select = vi.fn(() => ({ilike}))
    const upsert = vi.fn(async () => ({error: null}))
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      auth: {admin: {updateUserById}},
      from: (table: string) => (table === 'customers' ? {select, update: customerUpdate} : {upsert}),
    } as never)

    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: {
        id: 'usr_prev_paid',
        email: 'hash@myco-website.invalid',
        app_metadata: {myco_website_password_account: true, myco_contact_email: 'preview@acme.com'},
        user_metadata: {},
      },
      supabase: {} as never,
      accessToken: 'tok_prev',
    })

    const authedPost = (path: string, body: object) =>
      new NextRequest(`https://example.test/api/${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: 'sb-proj-auth-token=tok_prev',
          'x-forwarded-for': '203.0.113.210',
        },
        body: JSON.stringify(body),
      })

    const orderRes = await createOrder(authedPost('create-order', {period: 'monthly'}))
    expect(orderRes.status).toBe(200)
    expect(getWebsiteCustomerSession).toHaveBeenCalledWith()
    const order = await orderRes.json()

    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const okRes = await verifyPayment(authedPost('verify-payment', {
      order_id: order.order_id,
      order_proof: order.order_proof,
      razorpay_order_id: order.order_id,
      razorpay_payment_id: 'pay_prevok1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_prevok1'),
      period: 'monthly',
    }))
    expect(okRes.status).toBe(200)
    expect(getWebsiteCustomerSession).toHaveBeenLastCalledWith()
    expect(customerUpdateEq).toHaveBeenCalledWith('id', 'cust_prev_1')
    expect(upsert).toHaveBeenCalledTimes(1)

    // Replaying an already-processed payment ID / order ID must be a no-op (never resets expiry)
    vi.mocked(getWebsiteCustomerSession).mockResolvedValueOnce({
      user: {
        id: 'usr_prev_paid',
        email: 'hash@myco-website.invalid',
        app_metadata: {myco_website_password_account: true, myco_contact_email: 'preview@acme.com'},
        user_metadata: {last_razorpay_payment_id: 'pay_prevok1', last_razorpay_order_id: order.order_id},
      },
      supabase: {} as never,
      accessToken: 'tok_prev',
    })
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const replayRes = await verifyPayment(authedPost('verify-payment', {
      order_id: order.order_id,
      order_proof: order.order_proof,
      razorpay_order_id: order.order_id,
      razorpay_payment_id: 'pay_prevok1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_prevok1'),
      period: 'monthly',
    }))
    expect(replayRes.status).toBe(200)
    expect(updateUserById).toHaveBeenCalledTimes(1)
    expect(customerUpdateEq).toHaveBeenCalledTimes(1)
    expect(upsert).toHaveBeenCalledTimes(1)

    // Surface customer activation error instead of returning 200 silently, and allow retry to complete activation
    customerUpdateEq.mockResolvedValueOnce({error: {message: 'db write failure'} as never})
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const failRes = await verifyPayment(authedPost('verify-payment', {
      order_id: order.order_id,
      order_proof: order.order_proof,
      razorpay_order_id: order.order_id,
      razorpay_payment_id: 'pay_preverr1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_preverr1'),
      period: 'monthly',
    }))
    expect(failRes.status).toBe(500)
    expect(updateUserById).toHaveBeenCalledTimes(1)

    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const retryRes = await verifyPayment(authedPost('verify-payment', {
      order_id: order.order_id,
      order_proof: order.order_proof,
      razorpay_order_id: order.order_id,
      razorpay_payment_id: 'pay_preverr1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_preverr1'),
      period: 'monthly',
    }))
    expect(retryRes.status).toBe(200)
    expect(updateUserById).toHaveBeenCalledTimes(2)
    expect(customerUpdateEq).toHaveBeenCalledTimes(3)
    expect(upsert).toHaveBeenCalledTimes(2)
  })

  it('blocks checkout before order creation and fails payment verification if no customer workspace exists', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'main')
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_example')

    const {createWebsiteSignupAdmin} = await import('@/lib/supabase/server')
    const updateUserById = vi.fn(async () => ({error: null}))
    const maybeSingle = vi.fn(async () => ({data: null, error: null}))
    const limit = vi.fn(() => ({maybeSingle}))
    const neq = vi.fn(() => ({limit}))
    const ilike = vi.fn(() => ({neq}))
    const select = vi.fn(() => ({ilike}))
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      auth: {admin: {updateUserById}},
      from: () => ({select}),
    } as never)

    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: {id: 'usr_unonboarded', email: 'newuser@acme.com', user_metadata: {}, app_metadata: {}},
      supabase: {} as never,
      accessToken: 'tok_unonboarded',
    })

    const orderRes = await createOrder(post('create-order', {period: 'monthly'}, '203.0.113.220'))
    expect(orderRes.status).toBe(409)
    expect(await orderRes.json()).toMatchObject({
      requiresOnboarding: true,
      onboardingUrl: '/api/dashboard-handoff',
    })
    expect(create).not.toHaveBeenCalled()

    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const verifyRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: signPaymentValue('example-secret', 'myco-order|usr_unonboarded|order_123'),
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_noworkspace',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_noworkspace'),
      period: 'monthly',
    }, '203.0.113.220'))
    expect(verifyRes.status).toBe(500)
    expect(updateUserById).not.toHaveBeenCalled()
  })

  it('validates string/missing payment amounts and falls back cleanly on strict Supabase customers constraints', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'main')
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_example')
    vi.stubEnv('RAZORPAY_ANNUAL_AMOUNT_PAISE', '19200')

    const {createWebsiteSignupAdmin} = await import('@/lib/supabase/server')
    const updateUserById = vi.fn(async () => ({error: null}))
    const customerUpdateEq = vi.fn()
      .mockResolvedValueOnce({error: {code: '23514', message: 'violates check constraint "customers_status_check"'}})
      .mockResolvedValueOnce({error: null})
    const customerUpdate = vi.fn(() => ({eq: customerUpdateEq}))
    const maybeSingle = vi.fn(async () => ({data: {id: 'cust_chk_1', organization_id: 'org_chk_1', purchased_seats: 3}}))
    const limit = vi.fn(() => ({maybeSingle}))
    const neq = vi.fn(() => ({limit}))
    const ilike = vi.fn(() => ({neq}))
    const select = vi.fn(() => ({ilike}))
    const upsert = vi.fn(async () => ({error: null}))
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      auth: {admin: {updateUserById}},
      from: (table: string) => (table === 'customers' ? {select, update: customerUpdate} : {upsert}),
    } as never)

    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: {id: 'usr_chk_1', email: 'chk@acme.com', user_metadata: {}, app_metadata: {}},
      supabase: {} as never,
      accessToken: 'tok_chk',
    })

    const proof = signPaymentValue('example-secret', 'myco-order|usr_chk_1|order_123')

    // Missing payment.amount must fail for authenticated checkout
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', currency: 'INR'})
    const missingAmtRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: proof,
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_noamt',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_noamt'),
      period: 'annual',
    }, '203.0.113.221'))
    expect(missingAmtRes.status).toBe(400)

    // Numeric string mismatch ("100" when annual is 19200) must also fail
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: '100', currency: 'INR'})
    const strMismatchRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: proof,
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_strmis',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_strmis'),
      period: 'annual',
    }, '203.0.113.221'))
    expect(strMismatchRes.status).toBe(400)

    // Matching numeric string falls back cleanly from 23514 check constraint to approved/active + adapter_ready
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: '100', currency: 'INR'})
    const fallbackOkRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: proof,
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_strok1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_strok1'),
      period: 'monthly',
    }, '203.0.113.221'))
    expect(fallbackOkRes.status).toBe(200)
    expect(customerUpdate).toHaveBeenNthCalledWith(1, expect.objectContaining({status: 'active_paid', billing_status: 'active', paid_plan_type: 'monthly'}))
    expect(customerUpdate).toHaveBeenNthCalledWith(2, expect.objectContaining({status: 'approved', billing_status: 'active', paid_plan_type: 'monthly'}))
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({provider_status: 'adapter_ready', status: 'active'}),
      {onConflict: 'organization_id'}
    )
    expect(updateUserById).toHaveBeenCalledWith(
      'usr_chk_1',
      expect.objectContaining({
        app_metadata: expect.objectContaining({last_razorpay_amount_paise: 100, last_razorpay_payment_id: 'pay_strok1'}),
      })
    )
  })

  it('enforces server-only app_metadata + durable RPC payment ledger and rolls back claim on activation error', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'main')
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_example')

    const {createWebsiteSignupAdmin} = await import('@/lib/supabase/server')
    const claimedPayments = new Set<string>()
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === 'claim_website_razorpay_payment') {
        const pid = String(args.p_payment_id || '')
        if (claimedPayments.has(pid)) return {data: 'already_processed', error: null}
        claimedPayments.add(pid)
        return {data: 'claimed', error: null}
      }
      if (fn === 'release_website_razorpay_payment') {
        claimedPayments.delete(String(args.p_payment_id || ''))
        return {data: null, error: null}
      }
      return {data: null, error: null}
    })
    const updateUserById = vi.fn(async () => ({error: null}))
    const getUserById = vi.fn(async () => ({
      data: {
        user: {
          id: 'usr_ledger_1',
          app_metadata: {
            myco_contact_email: 'ledger@acme.com',
            last_razorpay_payment_id: 'pay_oldapp1',
          },
          // Attacker wiped user_metadata; app_metadata + RPC ledger still block replay
          user_metadata: {},
        },
      },
      error: null,
    }))
    const customerUpdateEq = vi.fn()
      .mockResolvedValueOnce({error: {message: 'temporary outage'}})
      .mockResolvedValueOnce({error: null})
    const customerUpdate = vi.fn(() => ({eq: customerUpdateEq}))
    const maybeSingle = vi.fn(async () => ({data: {id: 'cust_ledger_1', organization_id: 'org_ledger_1', purchased_seats: 1}}))
    const upsert = vi.fn(async () => ({error: null}))
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      rpc,
      auth: {admin: {updateUserById, getUserById}},
      from: (table: string) =>
        table === 'customers'
          ? {select: () => ({ilike: () => ({neq: () => ({limit: () => ({maybeSingle})})})}), update: customerUpdate}
          : {upsert},
    } as never)

    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: {id: 'usr_ledger_1', email: 'ledger@acme.com', app_metadata: {}, user_metadata: {}},
      supabase: {} as never,
      accessToken: 'tok_ledger',
    })

    // 1. Replay blocked via app_metadata even when user_metadata was wiped
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const replayAppRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: signPaymentValue('example-secret', 'myco-order|usr_ledger_1|order_123'),
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_oldapp1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_oldapp1'),
      period: 'monthly',
    }, '203.0.113.230'))
    expect(replayAppRes.status).toBe(200)
    expect(rpc).not.toHaveBeenCalled()
    expect(customerUpdateEq).not.toHaveBeenCalled()

    // 2. DB failure after ledger claim releases claim so retry succeeds
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const errRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: signPaymentValue('example-secret', 'myco-order|usr_ledger_1|order_123'),
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_newledger1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_newledger1'),
      period: 'monthly',
    }, '203.0.113.230'))
    expect(errRes.status).toBe(500)
    expect(claimedPayments.has('pay_newledger1')).toBe(false)

    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const retryRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: signPaymentValue('example-secret', 'myco-order|usr_ledger_1|order_123'),
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_newledger1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_newledger1'),
      period: 'monthly',
    }, '203.0.113.230'))
    expect(retryRes.status).toBe(200)
    expect(claimedPayments.has('pay_newledger1')).toBe(true)

    // 3. Second call blocked by durable ledger RPC even before metadata update reads back
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const ledgerReplayRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: signPaymentValue('example-secret', 'myco-order|usr_ledger_1|order_123'),
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_newledger1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_newledger1'),
      period: 'monthly',
    }, '203.0.113.230'))
    expect(ledgerReplayRes.status).toBe(200)
    expect(updateUserById).toHaveBeenCalledTimes(1)
  })

  it('returns 400 instead of 500 for malformed UTF-8 bytes on create-order and verify-payment', async () => {
    const badOrderReq = new NextRequest('https://example.test/api/create-order', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.225'},
      body: new Uint8Array([0xff, 0xfe, 0xfd]),
    })
    const orderRes = await createOrder(badOrderReq)
    expect(orderRes.status).toBe(400)
    expect(await orderRes.json()).toEqual({message: 'Invalid checkout request.'})

    const badVerifyReq = new NextRequest('https://example.test/api/verify-payment', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.225'},
      body: new Uint8Array([0xff, 0xfe, 0xfd]),
    })
    const verifyRes = await verifyPayment(badVerifyReq)
    expect(verifyRes.status).toBe(400)
    expect(await verifyRes.json()).toEqual({message: 'Invalid payment details.'})
  })

  it('logs diagnostic details cleanly when payment verification throws an upstream error', async () => {
    const orderRes = await createOrder(post('create-order', {period: 'monthly'}, '203.0.113.226'))
    const order = await orderRes.json()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const upstreamError = Object.assign(new Error('razorpay gateway timeout'), {statusCode: 502})
      fetchPayment.mockRejectedValueOnce(upstreamError)

      const res = await verifyPayment(post('verify-payment', {
        order_id: order.order_id,
        order_proof: order.order_proof,
        razorpay_order_id: order.order_id,
        razorpay_payment_id: 'pay_errlog1',
        razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_errlog1'),
      }, '203.0.113.226'))

      expect(res.status).toBe(500)
      expect(await res.json()).toEqual({
        message: 'We could not confirm your payment. Check Razorpay before paying again.',
      })
      expect(errorSpy).toHaveBeenCalledWith('Payment verification failed', {
        upstreamStatus: 502,
        message: 'razorpay gateway timeout',
      })
    } finally {
      errorSpy.mockRestore()
    }
  })

  it.each(['subscription error', 'metadata error', 'subscription exception', 'metadata exception'])('retries incomplete activation after %s and rejects missing currency', async (failure) => {
    const testIp = `203.0.113.${240 + ['subscription error', 'metadata error', 'subscription exception', 'metadata exception'].indexOf(failure)}`
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'main')
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_example')

    const {createWebsiteSignupAdmin} = await import('@/lib/supabase/server')
    const claimedPayments = new Set<string>()
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === 'claim_website_razorpay_payment') {
        const pid = String(args.p_payment_id || '')
        if (claimedPayments.has(pid)) return {data: 'already_processed', error: null}
        claimedPayments.add(pid)
        return {data: 'claimed', error: null}
      }
      if (fn === 'release_website_razorpay_payment') {
        claimedPayments.delete(String(args.p_payment_id || ''))
        return {data: null, error: null}
      }
      return {data: null, error: null}
    })
    const customerUpdateEq = vi.fn(async () => ({error: null}))
    const customerUpdate = vi.fn(() => ({eq: customerUpdateEq}))
    const maybeSingle = vi.fn(async () => ({data: {id: 'cust_keep_1', organization_id: 'org_keep_1', purchased_seats: 1}}))
    const upsert = vi.fn(async () => ({error: null}))
    const updateUserById = vi.fn(async () => ({error: null}))
    const failedWrite = failure.startsWith('subscription') ? upsert : updateUserById
    if (failure.endsWith('exception')) {
      failedWrite.mockRejectedValueOnce(new Error('temporary write failure'))
    } else {
      failedWrite.mockResolvedValueOnce({error: {message: 'temporary write failure'}} as never)
    }
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      rpc,
      auth: {admin: {updateUserById, getUserById: vi.fn(async () => ({data: {user: {id: 'usr_keep_1', app_metadata: {}, user_metadata: {}}}, error: null}))}},
      from: (table: string) =>
        table === 'customers'
          ? {select: () => ({ilike: () => ({neq: () => ({limit: () => ({maybeSingle})})})}), update: customerUpdate}
          : {upsert},
    } as never)

    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: {id: 'usr_keep_1', email: 'keep@acme.com', app_metadata: {}, user_metadata: {}},
      supabase: {} as never,
      accessToken: 'tok_keep',
    })

    // Missing/non-INR currency must be rejected cleanly with 400
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100})
    const missingCurrencyRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: signPaymentValue('example-secret', 'myco-order|usr_keep_1|order_123'),
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_nocurrency1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_nocurrency1'),
      period: 'monthly',
    }, testIp))
    expect(missingCurrencyRes.status).toBe(400)

    // Every partial activation failure must release the claim so the same payment can retry.
    fetchPayment.mockResolvedValueOnce({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const partialFailRes = await verifyPayment(post('verify-payment', {
      order_id: 'order_123',
      order_proof: signPaymentValue('example-secret', 'myco-order|usr_keep_1|order_123'),
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_partialkeep1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_partialkeep1'),
      period: 'monthly',
    }, testIp))
    expect(partialFailRes.status).toBe(500)
    expect(customerUpdateEq).toHaveBeenCalledTimes(1)
    expect(claimedPayments.has('pay_partialkeep1')).toBe(false)
    expect(rpc).toHaveBeenCalledWith('release_website_razorpay_payment', {p_payment_id: 'pay_partialkeep1'})

    const retryPayload = {
      order_id: 'order_123',
      order_proof: signPaymentValue('example-secret', 'myco-order|usr_keep_1|order_123'),
      razorpay_order_id: 'order_123',
      razorpay_payment_id: 'pay_partialkeep1',
      razorpay_signature: signPaymentValue('example-secret', 'order_123|pay_partialkeep1'),
      period: 'monthly',
    }
    fetchPayment.mockResolvedValue({order_id: 'order_123', status: 'captured', amount: 100, currency: 'INR'})
    const retryRes = await verifyPayment(post('verify-payment', retryPayload, testIp))
    expect(retryRes.status).toBe(200)
    expect(claimedPayments.has('pay_partialkeep1')).toBe(true)
    expect(upsert).toHaveBeenCalledTimes(2)
    expect(updateUserById).toHaveBeenLastCalledWith('usr_keep_1', expect.objectContaining({
      app_metadata: expect.objectContaining({last_razorpay_payment_id: 'pay_partialkeep1'}),
    }))
    const customerWrites = customerUpdateEq.mock.calls.length
    const subscriptionWrites = upsert.mock.calls.length
    const metadataWrites = updateUserById.mock.calls.length
    const replayRes = await verifyPayment(post('verify-payment', retryPayload, testIp))
    expect(replayRes.status).toBe(200)
    expect(customerUpdateEq).toHaveBeenCalledTimes(customerWrites)
    expect(upsert).toHaveBeenCalledTimes(subscriptionWrites)
    expect(updateUserById).toHaveBeenCalledTimes(metadataWrites)
    expect(rpc.mock.calls.filter(([fn]) => fn === 'release_website_razorpay_payment')).toHaveLength(1)
  })
})
