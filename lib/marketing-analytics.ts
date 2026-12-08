import type {PostHog} from 'posthog-js'
import type {CookiePreference} from './cookie-consent'

let preference: CookiePreference | null = null
let client: PostHog | undefined
let initialization: Promise<void> | undefined
// Latest signed-in user reported by the website session; null once signed out.
let knownUser: MarketingUser | null = null

export type MarketingUser = {id: string; name?: string}

// Identify (or reset) once the SDK is ready and the visitor has consented.
// Until then the identity is kept and applied right after init / opt-in.
function applyIdentity() {
  if (!client || client.has_opted_out_capturing()) return
  if (knownUser) {
    if (client.get_distinct_id() !== knownUser.id) {
      client.identify(knownUser.id, knownUser.name ? {name: knownUser.name} : undefined)
    }
  } else if (client.get_property('$user_state') === 'identified') {
    client.reset()
  }
}

export function setMarketingAnalyticsUser(user: MarketingUser | null) {
  knownUser = user
  applyIdentity()
}

// Capture a custom event once the SDK is initialised and the visitor has consented.
// Before that (or after opt-out) the event is dropped, matching the cookie-consent design.
export function captureMarketingEvent(event: string, properties?: Record<string, unknown>) {
  if (!client || client.has_opted_out_capturing()) return
  try {
    client.capture(event, properties)
  } catch {
    // Analytics must never interfere with the user's action.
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
    applyIdentity()
    return Promise.resolve()
  }

  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST
  if (!token || !host) {
    if (process.env.NODE_ENV === 'development') {
      for (const [name, value] of [['NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', token], ['NEXT_PUBLIC_POSTHOG_HOST', host]]) {
        if (!value) console.error(`${name} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${name} is configured`)
      }
    }
    return Promise.resolve()
  }

  // Share initialization across Strict Mode effects and repeated preference events.
  initialization ??= import('posthog-js').then(({default: posthog}) => {
    if (preference !== 'accepted') return
    posthog.init(token, {
      api_host: host,
      capture_pageview: 'history_change',
      capture_pageleave: false,
      autocapture: false,
      disable_surveys: true,
      // Keep remote replay configuration available without evaluating feature flags.
      advanced_disable_feature_flags: true,
      capture_performance: false,
      // Uncaught errors and unhandled promise rejections.
      capture_exceptions: true,
      // Profiles are created only for signed-in users, once identify() runs.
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
    applyIdentity()
  }).catch(() => {
    // Analytics must not interfere with navigation or onboarding.
    console.warn('[Myco analytics] PostHog initialization failed.')
  }).finally(() => {
    initialization = undefined
  })
  return initialization
}
