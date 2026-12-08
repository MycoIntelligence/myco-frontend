import type {PostHog} from 'posthog-js'
import type {CookiePreference} from './cookie-consent'

let preference: CookiePreference | null = null
let client: PostHog | undefined
let initialization: Promise<void> | undefined

type MarketingIdentity = {id: string, properties?: Record<string, string>}
// undefined: signed-in state not known yet, null: signed out.
let identity: MarketingIdentity | null | undefined

// Applies the latest known sign-in state to the client once it exists and is consented.
function syncIdentity() {
  if (!client || preference !== 'accepted' || identity === undefined || client.has_opted_out_capturing()) return
  const identified = client.get_property('$user_state') === 'identified'
  if (identity === null) {
    if (identified) client.reset()
    return
  }
  if (identified && client.get_distinct_id() === identity.id) return
  if (identified) client.reset()
  client.identify(identity.id, identity.properties)
}

// Call when the app learns who the signed-in user is. `id` must be the stable user id.
export function identifyMarketingUser(id: string, properties?: Record<string, string>) {
  identity = {id, properties}
  syncIdentity()
}

// Call when the user is known to be signed out, so the next visitor starts clean.
export function resetMarketingUser() {
  identity = null
  syncIdentity()
}

// Captures a custom event. No-ops until the client exists and the visitor has accepted analytics cookies.
// Properties must never contain PII (emails, names); those belong on the person via identify.
export function captureMarketingEvent(event: string, properties?: Record<string, string | number | boolean | null>) {
  if (!client || preference !== 'accepted' || client.has_opted_out_capturing()) return
  try {
    client.capture(event, properties)
  } catch {
    // Analytics must never interfere with the app's own work.
  }
}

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
    syncIdentity()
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
      disable_surveys: true,
      advanced_disable_flags: true,
      capture_performance: false,
      // Uncaught errors and unhandled rejections; still gated by cookie consent.
      capture_exceptions: true,
      // Profiles are created only for signed-in users (identify); anonymous visits stay anonymous.
      person_profiles: 'identified_only',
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
    syncIdentity()
  }).catch(() => {
    // Analytics must not interfere with navigation or onboarding.
    console.warn('[Myco analytics] PostHog initialization failed.')
  }).finally(() => {
    initialization = undefined
  })
  return initialization
}
