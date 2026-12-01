import {createHmac, timingSafeEqual} from 'node:crypto'
import Razorpay from 'razorpay'
import {readJsonLimited, RequestTooLarge} from './request-security'

export class CheckoutConfigurationError extends Error {}

/** Parses a bounded checkout/payment JSON body, mapping malformed JSON and invalid UTF-8 (`TypeError`) to HTTP 400. */
export async function readCheckoutJson(
  request: Request,
  maxBytes: number,
  invalidMessage: string
): Promise<{ok: true; body: unknown} | {ok: false; status: 400 | 413; message: string}> {
  try {
    return {ok: true, body: await readJsonLimited(request, maxBytes)}
  } catch (error) {
    if (error instanceof RequestTooLarge) {
      return {ok: false, status: 413, message: 'Request is too large.'}
    }
    if (error instanceof SyntaxError || error instanceof TypeError) {
      return {ok: false, status: 400, message: invalidMessage}
    }
    throw error
  }
}

export function allowsGuestTestCheckout() {
  return process.env.VERCEL_ENV === 'preview' &&
    process.env.VERCEL_GIT_COMMIT_REF === 'grege-dev' &&
    process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_') === true
}

export function paymentGateway() {
  const keyId = process.env.RAZORPAY_KEY_ID
  const secret = process.env.RAZORPAY_KEY_SECRET
  if (!keyId || !secret) throw new CheckoutConfigurationError('Missing Razorpay credentials')
  const isTestKey = keyId.startsWith('rzp_test_')
  const isLiveKey = keyId.startsWith('rzp_live_')
  if (!isTestKey && !isLiveKey) throw new CheckoutConfigurationError('Invalid Razorpay key ID')
  if (isLiveKey && process.env.VERCEL_ENV !== 'production') {
    throw new CheckoutConfigurationError('Live Razorpay credentials require a Vercel Production deployment')
  }
  if (isTestKey && process.env.VERCEL_ENV === 'production') {
    throw new CheckoutConfigurationError('Test Razorpay credentials cannot be used in a Vercel Production deployment')
  }
  return {client: new Razorpay({key_id: keyId, key_secret: secret}), keyId, secret}
}

export function checkoutAmount(period: 'monthly' | 'annual') {
  const amount = Number(period === 'annual'
    ? process.env.RAZORPAY_ANNUAL_AMOUNT_PAISE
    : process.env.RAZORPAY_MONTHLY_AMOUNT_PAISE)
  if (!Number.isSafeInteger(amount) || amount < 100) throw new CheckoutConfigurationError(`Invalid Razorpay ${period} amount`)
  return amount
}

export function signPaymentValue(secret: string, value: string) {
  return createHmac('sha256', secret).update(value).digest('hex')
}

export function signaturesMatch(expected: string, actual: string) {
  return /^[a-f0-9]{64}$/i.test(actual) &&
    timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex'))
}

export function orderProof(secret: string, owner: string, orderId: string) {
  return signPaymentValue(secret, `myco-order|${owner}|${orderId}`)
}
