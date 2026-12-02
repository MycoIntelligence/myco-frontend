export const WEBSITE_EXTRA_AUTH_COOKIE_NAMES = [
  "myco_login_otp",
  "myco_email_otp",
  "myco_reset_otp",
] as const;

export interface CookieStoreLike {
  getAll(): Array<{ name: string }>;
  delete(name: string): unknown;
}

/**
 * Removes Supabase session cookies and any pending Myco website OTP challenge cookies.
 */
export function deleteWebsiteSessionCookiesFromStore(cookieStore: CookieStoreLike): void {
  for (const cookie of cookieStore.getAll()) {
    if (
      cookie.name.startsWith("sb-") ||
      (WEBSITE_EXTRA_AUTH_COOKIE_NAMES as readonly string[]).includes(cookie.name)
    ) {
      cookieStore.delete(cookie.name);
    }
  }
}
