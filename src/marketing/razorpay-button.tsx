'use client'

import Script from 'next/script'
import Link from 'next/link'
import {useRef, useState, type ReactNode} from 'react'
import {getDashboardEntryUrl, getMycoDashboardUrl} from '@/lib/account-paths'
import {captureMarketingEvent} from '@/lib/marketing-analytics'
import {useWebsiteWorkspace} from './website-session'

type CheckoutResult = {
  razorpay_payment_id: string
  razorpay_order_id: string
  razorpay_signature: string
}

type CheckoutOptions = {
  key: string
  order_id: string
  amount: number
  currency: string
  name: string
  description: string
  handler: (result: CheckoutResult) => void
  modal: {ondismiss: () => void}
}

export function RazorpayButton({annual, children}: {annual: boolean; children: ReactNode}) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [actionLink, setActionLink] = useState<{href: string; label: string; onboarding?: boolean} | null>(null)
  const {dashboardUrl: sessionDashboardUrl} = useWebsiteWorkspace()
  const resolvedDashboardUrl = getMycoDashboardUrl() || sessionDashboardUrl

  function finish(message: string) {
    pending.current = false
    setBusy(false)
    setNotice(message)
  }

  async function checkout() {
    if (pending.current) return
    const Checkout = (window as Window & {
      Razorpay?: new (options: CheckoutOptions) => {
        open: () => void
        on: (event: 'payment.failed', handler: () => void) => void
      }
    }).Razorpay
    if (!Checkout) {
      setNotice('Checkout is still loading or was blocked. Refresh and try again.')
      return
    }
    pending.current = true
    setBusy(true)
    setNotice('')
    setActionLink(null)
    try {
      const response = await fetch('/api/create-order', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({period: annual ? 'annual' : 'monthly'}),
      })
      const order = await response.json()
      if (!response.ok) {
        if (response.status === 401) {
          if (resolvedDashboardUrl) {
            const dashUpgradeUrl = getDashboardEntryUrl(resolvedDashboardUrl) || '/contact/'
            setActionLink({
              href: dashUpgradeUrl,
              label: 'Open Workspace Billing →',
            })
            finish('Billing upgrades run directly inside your signed-in Myco workspace.')
            return
          }
          setActionLink({
            href: '/login/',
            label: 'Sign in',
          })
        } else if (response.status === 409 && order.requiresOnboarding) {
          setActionLink({href: order.onboardingUrl || '/api/dashboard-handoff', label: 'Complete your onboarding here →', onboarding: true})
          finish('Complete your workspace onboarding before upgrading to Pro.')
          return
        }
        finish(order.message || 'Could not start checkout.')
        return
      }

      captureMarketingEvent('checkout_started', {billing_period: annual ? 'annual' : 'monthly', amount: order.amount, currency: order.currency})
      let verifying = false
      let paymentFailed = false
      const modal = new Checkout({
        key: order.key_id,
        order_id: order.order_id,
        amount: order.amount,
        currency: order.currency,
        name: 'Myco',
        description: annual ? 'Pro · 1 developer · Annual (INR)' : 'Pro · 1 developer · Monthly (INR)',
        modal: {ondismiss: () => {
          if (!verifying) finish(paymentFailed ? 'Payment failed. You can try again.' : 'Checkout cancelled.')
        }},
        handler: async (result) => {
          verifying = true
          setNotice('Verifying your payment…')
          try {
            const verification = await fetch('/api/verify-payment', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({
                ...result,
                order_id: order.order_id,
                order_proof: order.order_proof,
                period: annual ? 'annual' : 'monthly',
              }),
            })
            const status = await verification.json()
            if (verification.ok && status.ok) {
              captureMarketingEvent('payment_completed', {billing_period: annual ? 'annual' : 'monthly', amount: order.amount, currency: order.currency})
            } else {
              captureMarketingEvent('payment_failed', {billing_period: annual ? 'annual' : 'monthly', stage: 'verification'})
            }
            finish(verification.ok && status.ok ? 'Payment verified.' : (status.message || 'Payment could not be verified.'))
          } catch {
            finish('We could not confirm your payment. Check Razorpay before paying again.')
          }
        },
      })
      modal.on('payment.failed', () => {
        paymentFailed = true
        captureMarketingEvent('payment_failed', {billing_period: annual ? 'annual' : 'monthly', stage: 'checkout'})
        setNotice('Payment failed. Try again in checkout or close it.')
      })
      modal.open()
    } catch {
      finish('Checkout is unavailable. Please try again.')
    }
  }

  return <>
    <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="lazyOnload"
      onError={() => setNotice('Razorpay checkout could not load.')} />
    <button className="plan-button plan-primary" type="button" disabled={busy} onClick={checkout}>
      {busy ? 'Checkout in progress…' : children}
    </button>
    {notice && (
      <p className={actionLink?.onboarding ? 'plan-checkout-onboarding' : 'plan-summary'} role="status">
        {notice}{' '}
        {actionLink && (/^(https?:\/\/|\/api\/)/i.test(actionLink.href)
          ? <a href={actionLink.href}>{actionLink.label}</a>
          : <Link href={actionLink.href}>{actionLink.label}</Link>)}
      </p>
    )}
  </>
}
