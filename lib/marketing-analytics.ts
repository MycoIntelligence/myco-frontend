import type {PostHog} from 'posthog-js'
import type {CookiePreference} from './cookie-consent'

let preference: CookiePreference | null = null
let client: PostHog | undefined
let initialization: Promise<void> | undefined

export function updateMarketingAnalytics(choice: CookiePreference | null): Promise<void> {
  preference = choice
  if (choice !== 'accepted') {
    client?.opt_out_capturing()
    return Promise.resolve()
  }
  if (client) {
    if (client.has_opted_out_capturing()) {
      client.opt_in_capturing()
      client.capture('$pageview')
    }
    return Promise.resolve()
  }

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST
  if (!token || !host) return Promise.resolve()

  // Share initialization across Strict Mode effects and repeated preference events.
  initialization ??= import('posthog-js').then(({default: posthog}) => {
    if (preference !== 'accepted') return
    posthog.init(token, {
      api_host: host,
      capture_pageview: 'history_change',
      capture_pageleave: false,
      autocapture: false,
      disable_session_recording: true,
      disable_surveys: true,
      advanced_disable_flags: true,
      capture_performance: false,
      capture_exceptions: false,
      person_profiles: 'never',
      // Do not include authentication codes or handoff tokens in page URLs.
      sanitize_properties(properties) {
        for (const key of ['$current_url', '$referrer']) {
          if (typeof properties[key] !== 'string') continue
          try {
            const url = new URL(properties[key])
            properties[key] = url.origin + url.pathname
          } catch {
            delete properties[key]
          }
        }
        return properties
      },
    })
    client = posthog
    // A persisted SDK opt-out can outlive a tab (for example, after a
    // preference change in another tab). Explicit new consent enables it again.
    if (client.has_opted_out_capturing()) {
      client.opt_in_capturing()
      client.capture('$pageview')
    }
  }).catch(() => {
    // Analytics must not interfere with navigation or onboarding.
    console.warn('[Myco analytics] PostHog initialization failed.')
  }).finally(() => {
    initialization = undefined
  })
  return initialization
}
