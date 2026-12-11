'use client'

import {useEffect} from 'react'
import {COOKIE_CONSENT_EVENT, COOKIE_CONSENT_KEY, readCookiePreference, type CookiePreference} from '@/lib/cookie-consent'
import {updateMarketingAnalytics} from '@/lib/marketing-analytics'

export function PostHogAnalytics() {
  useEffect(() => {
    void updateMarketingAnalytics(readCookiePreference())
    const onPreference = (event: Event) => {
      void updateMarketingAnalytics((event as CustomEvent<CookiePreference>).detail)
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === COOKIE_CONSENT_KEY || event.key === null) {
        void updateMarketingAnalytics(readCookiePreference())
      }
    }
    window.addEventListener(COOKIE_CONSENT_EVENT, onPreference)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(COOKIE_CONSENT_EVENT, onPreference)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  return null
}
