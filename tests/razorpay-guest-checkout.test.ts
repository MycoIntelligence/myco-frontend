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
})
