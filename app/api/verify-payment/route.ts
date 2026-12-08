import {after, NextRequest, NextResponse} from 'next/server'
import {z} from 'zod'
import {getWebsiteCustomerSession} from '@/lib/supabase/server'
import {allowRequest, extractRequestIp} from '@/lib/request-security'
import {CheckoutConfigurationError, allowsGuestTestCheckout, checkoutAmount, orderProof, paymentGateway, readCheckoutJson, signaturesMatch, signPaymentValue} from '@/lib/razorpay-checkout'
import {recordVerifiedRazorpayPayment} from '@/lib/razorpay-fulfillment'
import {flushPostHogLogs, logPostHogEvent} from '@/lib/posthog-logs'

const schema = z.object({
  order_id: z.string().regex(/^order_[a-z0-9]+$/i).max(64),
  order_proof: z.string().regex(/^[a-f0-9]{64}$/i),
  razorpay_order_id: z.string().max(64),
  razorpay_payment_id: z.string().regex(/^pay_[a-z0-9]+$/i).max(64),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
  period: z.enum(['monthly', 'annual']).optional(),
})

function parsePaymentAmountPaise(paymentAmount: unknown): number | undefined {
  if (typeof paymentAmount === 'number') {
    return Number.isSafeInteger(paymentAmount) ? paymentAmount : undefined
  }
  if (typeof paymentAmount === 'string') {
    const cleaned = paymentAmount.trim()
    if (/^\d+$/.test(cleaned)) {
      const parsed = Number(cleaned)
      return Number.isSafeInteger(parsed) ? parsed : undefined
    }
  }
  return undefined
}

function resolvePeriodAndAmount(
  paymentAmount: unknown,
  explicitPeriod?: 'monthly' | 'annual',
  requireVerifiedAmount = false
): {
  valid: boolean
  period: 'monthly' | 'annual'
  amountPaise?: number
} {
  const normalizedAmount = parsePaymentAmountPaise(paymentAmount)
  if (normalizedAmount === undefined) {
    if (requireVerifiedAmount || paymentAmount !== undefined) {
      return {valid: false, period: explicitPeriod ?? 'monthly'}
    }
    return {valid: true, period: explicitPeriod ?? 'monthly'}
  }
  if (explicitPeriod) {
    try {
      return {
        valid: normalizedAmount === checkoutAmount(explicitPeriod),
        period: explicitPeriod,
        amountPaise: normalizedAmount,
      }
    } catch {
      return {valid: false, period: explicitPeriod}
    }
  }
  let monthlyAmount: number | undefined
  let annualAmount: number | undefined
  try { monthlyAmount = checkoutAmount('monthly') } catch {}
  try { annualAmount = checkoutAmount('annual') } catch {}
  if (annualAmount !== undefined && normalizedAmount === annualAmount) {
    return {valid: true, period: 'annual', amountPaise: normalizedAmount}
  }
  if (monthlyAmount !== undefined && normalizedAmount === monthlyAmount) {
    return {valid: true, period: 'monthly', amountPaise: normalizedAmount}
  }
  return {valid: false, period: 'monthly'}
}

export async function POST(request: NextRequest) {
  const clientIp = extractRequestIp(request)
  try {
    const isGuestPreview = allowsGuestTestCheckout()
    const hasAuthCookie = request.cookies.getAll().some((c) => c.name.startsWith('sb-'))
    const session = !isGuestPreview || hasAuthCookie ? await getWebsiteCustomerSession() : null
    const owner = session?.user.id || (isGuestPreview ? 'preview-guest' : undefined)
    if (!owner) {
      if (!allowRequest('verify-payment-anon', 20, clientIp)) {
        return NextResponse.json({message: 'Too many requests. Try again shortly.'}, {status: 429})
      }
      return NextResponse.json({message: 'Sign in to verify your payment.'}, {status: 401})
    }
    const rateKey = owner === 'preview-guest' ? clientIp : owner
    if (!allowRequest('verify-payment', 20, rateKey)) {
      return NextResponse.json({message: 'Too many requests. Try again shortly.'}, {status: 429})
    }
    const bodyResult = await readCheckoutJson(request, 4096, 'Invalid payment details.')
    if (!bodyResult.ok) return NextResponse.json({message: bodyResult.message}, {status: bodyResult.status})
    const input = schema.safeParse(bodyResult.body)
    if (!input.success) return NextResponse.json({message: 'Payment details are missing or invalid.'}, {status: 400})
    const data = input.data
    const {client, secret} = paymentGateway()
    const signature = signPaymentValue(secret, `${data.order_id}|${data.razorpay_payment_id}`)
    if (data.order_id !== data.razorpay_order_id ||
      !signaturesMatch(orderProof(secret, owner, data.order_id), data.order_proof) ||
      !signaturesMatch(signature, data.razorpay_signature)) {
      logPostHogEvent('warn', 'payment_verification_rejected', {reason: 'signature_mismatch'})
      after(flushPostHogLogs)
      return NextResponse.json({message: 'Payment signature could not be verified.'}, {status: 400})
    }
    const payment = await client.payments.fetch(data.razorpay_payment_id)
    if (payment.order_id !== data.order_id || payment.status !== 'captured') {
      return NextResponse.json({message: 'Payment capture is not confirmed yet. Check Razorpay before paying again.'}, {status: 409})
    }
    const hasVerifiedSession = Boolean(session?.user.id)
    if (
      (hasVerifiedSession && typeof payment.currency !== 'string') ||
      (typeof payment.currency === 'string' && payment.currency.toUpperCase() !== 'INR')
    ) {
      return NextResponse.json({message: 'Payment currency mismatch.'}, {status: 400})
    }
    const amountCheck = resolvePeriodAndAmount(payment.amount, data.period, hasVerifiedSession)
    if (!amountCheck.valid) {
      return NextResponse.json({message: 'Payment amount does not match selected plan.'}, {status: 400})
    }

    if (session?.user.id) {
      const persisted = await recordVerifiedRazorpayPayment({
        userId: session.user.id,
        contactEmail: session.user.email,
        appMetadata: session.user.app_metadata,
        userMetadata: session.user.user_metadata,
        orderId: data.order_id,
        paymentId: data.razorpay_payment_id,
        period: amountCheck.period,
        amountPaise: amountCheck.amountPaise,
        currency: typeof payment.currency === 'string' ? payment.currency : 'INR',
      })
      if (!persisted.ok) {
        console.error('Verified Razorpay payment could not be persisted:', persisted.error)
        logPostHogEvent('error', 'payment_activation_failed', {period: amountCheck.period})
        after(flushPostHogLogs)
        return NextResponse.json({
          message: `Payment captured (${data.razorpay_payment_id}), but plan activation failed. Contact support with this payment ID.`,
        }, {status: 500})
      }
    }

    logPostHogEvent('info', 'payment_verified', {period: amountCheck.period, persisted: Boolean(session?.user.id)})
    after(flushPostHogLogs)
    return NextResponse.json({ok: true})
  } catch (error) {
    if (error instanceof CheckoutConfigurationError) {
      console.error('Checkout configuration error:', error.message)
    } else {
      const status = error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number'
        ? error.statusCode : undefined
      const message = error instanceof Error ? error.message : undefined
      console.error('Payment verification failed', {upstreamStatus: status, message})
    }
    return NextResponse.json({message: 'We could not confirm your payment. Check Razorpay before paying again.'}, {status: 500})
  }
}
