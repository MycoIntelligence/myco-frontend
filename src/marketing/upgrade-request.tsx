'use client'

import {useRef, useState, type FormEvent, type ReactNode} from 'react'
import {upgradeFormSchema} from '@/lib/schema'
import {captureMarketingEvent} from '@/lib/marketing-analytics'
import './trial-request.css'

/** Native dialog form styled for Team Pro upgrade inquiries when Razorpay is paused. */
export function UpgradeRequestButton({
  annual,
  children,
}: {
  annual: boolean
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const pending = useRef(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})

  const billingPeriod = annual ? 'annual' : 'monthly'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const payload = {
      ...Object.fromEntries(new FormData(event.currentTarget)),
      kind: 'upgrade' as const,
      billingPeriod,
    }
    const result = upgradeFormSchema.safeParse(payload)
    if (!result.success) {
      const nextErrors: Record<string, string> = {}
      for (const issue of result.error.issues) {
        const key = String(issue.path[0])
        if (!nextErrors[key]) nextErrors[key] = issue.message
      }
      setErrors(nextErrors)
      return
    }
    setErrors({})
    pending.current = true
    setSending(true)
    try {
      const response = await fetch('/api/demo', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      })
      const data = await response.json()
      if (response.ok && data.ok) {
        captureMarketingEvent('upgrade_request_submitted', {billing_period: billingPeriod})
        setSent(true)
        closeButton.current?.focus()
      } else {
        setErrors(data.errors ?? {form: data.message || 'We couldn’t send your request. Try again.'})
      }
    } catch {
      setErrors({form: 'We couldn’t send your request. Try again.'})
    } finally {
      pending.current = false
      setSending(false)
    }
  }

  function feedback(field: string) {
    return (
      errors[field] && (
        <p id={`upgrade-error-${field}`} className="trial-dialog-field-error" role="alert">
          {errors[field]}
        </p>
      )
    )
  }

  function fieldProps(field: string, required = true) {
    return {
      id: `upgrade-${field}`,
      name: field,
      required,
      readOnly: sending,
      'aria-invalid': errors[field] ? true : undefined,
      'aria-describedby': errors[field] ? `upgrade-error-${field}` : undefined,
      onChange: () => {
        if (errors[field]) setErrors((prev) => ({...prev, [field]: undefined}))
      },
    }
  }

  return (
    <>
      <button
        type="button"
        className="plan-button plan-primary"
        aria-haspopup="dialog"
        aria-controls="pro-upgrade-request"
        onClick={() => {
          setErrors({})
          if (!dialog.current?.open) dialog.current?.showModal()
        }}
      >
        {children}
      </button>
      <dialog
        ref={dialog}
        id="pro-upgrade-request"
        className="trial-dialog"
        aria-labelledby="upgrade-title"
        aria-describedby="upgrade-intro"
        onClose={() => {
          if (sent) setSent(false)
          setErrors({})
        }}
      >
        <button
          ref={closeButton}
          type="button"
          className="trial-dialog-close"
          aria-label="Close upgrade form"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        <p className="trial-dialog-badge">MYCO PRO</p>
        <h2 id="upgrade-title">{sent ? 'Request received' : 'Upgrade your team to Pro.'}</h2>
        <p id="upgrade-intro" className="trial-dialog-intro" role={sent ? 'status' : undefined}>
          {sent
            ? 'Thanks for reaching out. We’ve received your upgrade request and will follow up at your email shortly.'
            : 'Share your details and our team will help you upgrade.'}
        </p>
        {!sent && (
          <form onSubmit={submit} method="post" noValidate>
            <div className="trial-dialog-name-fields">
              <div>
                <label htmlFor="upgrade-firstName">
                  First name <span className="trial-dialog-required" aria-hidden="true">*</span>
                </label>
                <input {...fieldProps('firstName')} autoComplete="given-name" placeholder="First name" maxLength={60} />
                {feedback('firstName')}
              </div>
              <div>
                <label htmlFor="upgrade-lastName">
                  Last name <span className="trial-dialog-required" aria-hidden="true">*</span>
                </label>
                <input {...fieldProps('lastName')} autoComplete="family-name" placeholder="Last name" maxLength={60} />
                {feedback('lastName')}
              </div>
            </div>

            <label htmlFor="upgrade-workEmail">
              Work email <span className="trial-dialog-required" aria-hidden="true">*</span>
            </label>
            <input {...fieldProps('workEmail')} type="email" autoComplete="email" placeholder="you@company.com" maxLength={254} />
            {feedback('workEmail')}

            <label htmlFor="upgrade-githubUsername">
              GitHub username <span className="trial-dialog-required" aria-hidden="true">*</span>
            </label>
            <input
              {...fieldProps('githubUsername')}
              autoCapitalize="off"
              spellCheck={false}
              placeholder="Your GitHub username"
              maxLength={256}
            />
            {feedback('githubUsername')}

            <label htmlFor="upgrade-developerCount">
              Number of developers <span className="trial-dialog-optional">(optional)</span>
            </label>
            <input {...fieldProps('developerCount', false)} inputMode="numeric" placeholder="e.g. 5" maxLength={9} />
            {feedback('developerCount')}

            <div className="trial-dialog-trap" aria-hidden="true">
              <label htmlFor="upgrade-website">Website</label>
              <input id="upgrade-website" name="website" tabIndex={-1} autoComplete="off" />
            </div>

            <button className="trial-dialog-submit" type="submit" disabled={sending}>
              {sending ? 'Sending…' : 'Request Pro upgrade'} <span aria-hidden="true">→</span>
            </button>
            <p className="trial-dialog-note">No payment is collected through this form.</p>
            {errors.form && (
              <p className="trial-dialog-error" role="alert">
                {errors.form}
              </p>
            )}
          </form>
        )}
      </dialog>
    </>
  )
}
