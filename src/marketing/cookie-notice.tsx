'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'

const STORAGE_KEY = 'myco_cookie_notice_ack_v1'

export function CookieNotice() {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    try {
      if (!window.localStorage.getItem(STORAGE_KEY)) {
        setVisible(true)
      }
    } catch {
      setVisible(true)
    }
  }, [])

  function handlePreference(choice: 'necessary' | 'accepted') {
    try {
      window.localStorage.setItem(STORAGE_KEY, choice)
    } catch {
      // Ignore storage restrictions
    }
    setVisible(false)
  }

  if (!visible) return null

  return (
    <aside className="cookie-notice" role="region" aria-label="Cookies and privacy notice">
      <div className="cookie-notice-copy">
        <span className="cookie-notice-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3 5 6v5c0 4 3 7 7 10 4-3 7-6 7-10V6l-7-3Z" />
            <path d="m9.5 12 1.8 1.8 3.5-3.8" />
          </svg>
        </span>
        <p>
          Myco uses essential cookies and security telemetry to keep your session signed in and protect trial integrity.{' '}
          <Link className="cookie-notice-link" href="/privacy/">
            Privacy Policy
          </Link>
        </p>
      </div>
      <div className="cookie-notice-actions">
        <button
          type="button"
          className="cookie-notice-btn cookie-notice-btn--secondary"
          onClick={() => handlePreference('necessary')}
        >
          Only necessary
        </button>
        <button
          type="button"
          className="cookie-notice-btn"
          onClick={() => handlePreference('accepted')}
        >
          Accept &amp; continue
        </button>
      </div>
    </aside>
  )
}
