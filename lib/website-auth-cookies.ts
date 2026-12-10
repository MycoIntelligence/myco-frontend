import { getSupabaseConfig } from "./supabase/config";

export const WEBSITE_EXTRA_AUTH_COOKIE_NAMES = [
  "myco_login_otp",
  "myco_email_otp",
  "myco_reset_otp",
  "myco_workspace_active",
] as const;

export interface CookieStoreLike {
  getAll(): Array<{ name: string }>;
  delete(name: string): unknown;
}

/**
 * Removes Supabase session cookies and any pending Myco website OTP challenge cookies.
 */
export function deleteWebsiteSessionCookiesFromStore(cookieStore: CookieStoreLike): void {
  const namesToDelete = new Set<string>(WEBSITE_EXTRA_AUTH_COOKIE_NAMES);
  for (const cookie of cookieStore.getAll()) {
    if (
      cookie.name.startsWith("sb-") ||
      (WEBSITE_EXTRA_AUTH_COOKIE_NAMES as readonly string[]).includes(cookie.name)
    ) {
      namesToDelete.add(cookie.name);
    }
  }

  const cfg = getSupabaseConfig();
  if (cfg?.url) {
    try {
      const ref = new URL(cfg.url).hostname.split(".")[0]?.trim();
      if (ref && /^[a-z0-9-]+$/i.test(ref)) {
        const base = `sb-${ref}-auth-token`;
        namesToDelete.add(base);
        namesToDelete.add(`${base}-code-verifier`);
        for (let i = 0; i <= 4; i++) {
          namesToDelete.add(`${base}.${i}`);
        }
      }
    } catch {
      // Ignore malformed Supabase URL
    }
  }

  for (const name of namesToDelete) {
    cookieStore.delete(name);
  }
}

export function resolveSharedCookieDomains(hostnames: Array<string | null | undefined> = []): string[] {
  const domains = new Set<string>();
  const configured = (process.env.MYCO_COOKIE_DOMAIN || "").trim().toLowerCase();
  if (configured) {
    domains.add(configured.startsWith(".") ? configured : `.${configured}`);
  }
  for (const raw of hostnames) {
    const host = String(raw || "").split(",")[0]?.trim().split(":")[0]?.toLowerCase() || "";
    if (host === "mycointelligence.com" || host.endsWith(".mycointelligence.com")) {
      domains.add(".mycointelligence.com");
    }
  }
  return Array.from(domains);
}

export function clearWorkspaceCookieInStore(
  cookieStore: CookieStoreLike & {
    set?: (name: string, value: string, options?: Record<string, unknown>) => unknown;
  },
  hostnames: Array<string | null | undefined> = []
): void {
  cookieStore.delete("myco_workspace_active");
  if (typeof cookieStore.set === "function") {
    for (const domain of resolveSharedCookieDomains(hostnames)) {
      cookieStore.set("myco_workspace_active", "", {
        path: "/",
        domain,
        maxAge: 0,
        sameSite: "lax",
        secure: true,
      });
    }
  }
}
