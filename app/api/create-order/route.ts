import {randomUUID} from 'node:crypto'
import {NextRequest, NextResponse} from 'next/server'
import {z} from 'zod'
import {getWebsiteCustomerSession} from '@/lib/supabase/server'
import {allowRequest, extractRequestIp} from '@/lib/request-security'
import {CheckoutConfigurationError, allowsGuestTestCheckout, checkoutAmount, orderProof, paymentGateway, readCheckoutJson} from '@/lib/razorpay-checkout'
import {findCustomerWorkspaceForPayment} from '@/lib/razorpay-fulfillment'
import {dashboardOnboardingUrl} from '@/lib/account-paths'

const schema = z.object({period: z.enum(['monthly', 'annual'])}).strict()

export async function POST(request: NextRequest) {
  const clientIp = extractRequestIp(request)
  try {
    const isGuestPreview = allowsGuestTestCheckout()
    const hasAuthCookie = request.cookies.getAll().some((c) => c.name.startsWith('sb-'))
    const session = !isGuestPreview || hasAuthCookie ? await getWebsiteCustomerSession() : null
    const owner = session?.user.id || (isGuestPreview ? 'preview-guest' : undefined)
    if (!owner) {
      if (!allowRequest('create-order-anon', 20, clientIp)) {
        return NextResponse.json({message: 'Too many requests. Try again shortly.'}, {status: 429})
      }
      return NextResponse.json({message: 'Sign in before starting checkout.'}, {status: 401})
    }
    const rateKey = owner === 'preview-guest' ? clientIp : owner
    if (!allowRequest('create-order', 10, rateKey)) {
      return NextResponse.json({message: 'Too many requests. Try again shortly.'}, {status: 429})
    }
    const bodyResult = await readCheckoutJson(request, 2048, 'Invalid checkout request.')
    if (!bodyResult.ok) return NextResponse.json({message: bodyResult.message}, {status: bodyResult.status})
    const input = schema.safeParse(bodyResult.body)
    if (!input.success) return NextResponse.json({message: 'Choose a valid billing period.'}, {status: 400})
    if (session?.user.id) {
      const workspace = await findCustomerWorkspaceForPayment({
        userId: session.user.id,
        contactEmail: session.user.email,
        appMetadata: session.user.app_metadata,
        userMetadata: session.user.user_metadata,
      })
      if (!workspace.ok) {
        if (workspace.code === 'WORKSPACE_NOT_FOUND') {
          return NextResponse.json({
            message: workspace.error,
            requiresOnboarding: true,
            onboardingUrl: dashboardOnboardingUrl || '/api/dashboard-handoff',
          }, {status: 409})
        }
        return NextResponse.json({message: 'Checkout is unavailable. Please try again.'}, {status: 503})
      }
    }
    const {client, keyId, secret} = paymentGateway()
    const amount = checkoutAmount(input.data.period)
    const order = await client.orders.create({amount, currency: 'INR', receipt: randomUUID()})
    return NextResponse.json({
      order_id: order.id, amount, currency: order.currency, key_id: keyId,
      order_proof: orderProof(secret, owner, order.id),
    })
  } catch (error) {
    if (error instanceof CheckoutConfigurationError) {
      console.error('Checkout configuration error:', error.message)
    } else {
      const status = error && typeof error === 'object' && 'statusCode' in error && typeof error.statusCode === 'number'
        ? error.statusCode : undefined
      console.error('Checkout order creation failed', {upstreamStatus: status})
    }
    return NextResponse.json({message: 'Checkout is unavailable. Please try again.'}, {status: 500})
  }
}
