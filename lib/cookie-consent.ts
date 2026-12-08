// Versioned because the earlier notice covered essential cookies only.
export const COOKIE_CONSENT_KEY = 'myco_cookie_notice_ack_v2'
export const COOKIE_CONSENT_EVENT = 'myco:cookie-preference'
export type CookiePreference = 'necessary' | 'accepted'

export function readCookiePreference(): CookiePreference | null {
  try {
    const value = window.localStorage.getItem(COOKIE_CONSENT_KEY)
    return value === 'accepted' || value === 'necessary' ? value : null
  } catch {
    return null
  }
}

export function saveCookiePreference(choice: CookiePreference) {
  try {
    window.localStorage.setItem(COOKIE_CONSENT_KEY, choice)
  } catch {
    // The current tab can still honor the choice when storage is restricted.
  }
  window.dispatchEvent(new CustomEvent(COOKIE_CONSENT_EVENT, {detail: choice}))
}
