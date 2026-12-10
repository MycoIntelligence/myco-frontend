import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { POST as sendLoginOtpPost } from "@/app/api/auth/login-otp/route";
import { signOut, submitCredentials } from "@/app/(marketing)/auth/actions";
import { resolveResendCredentials } from "@/lib/email-otp";
import {
  createSupabaseServerClient,
  createSupabaseStatelessClient,
  createWebsiteSignupAdmin,
} from "@/lib/supabase/server";
import { redirect } from "next/navigation";

const mockCookieJar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      mockCookieJar.has(name) ? { name, value: mockCookieJar.get(name)! } : undefined,
    getAll: () => Array.from(mockCookieJar.entries()).map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => {
      mockCookieJar.set(name, value);
    },
    delete: (name: string) => {
      mockCookieJar.delete(name);
    },
  })),
  headers: vi.fn(async () => new Headers({ "x-forwarded-for": "198.51.100.155" })),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseStatelessClient: vi.fn(),
  createWebsiteSignupAdmin: vi.fn(),
}));

function buildMockLoginAdmin(options: {
  profile: { user_id: string; email: string } | null;
  authUser?: { id: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> } | null;
}) {
  const otpRows = new Map<string, { attempts: number; consumed: boolean; expiresAtMs: number }>();

  return {
    from: vi.fn(() => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        ilike: () => chain,
        maybeSingle: async () => ({ data: options.profile, error: null }),
      };
      return chain;
    }),
    rpc: vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "register_website_email_otp_challenge") {
        const id = String(args.challenge_id || "");
        otpRows.set(id, {
          attempts: 0,
          consumed: false,
          expiresAtMs: Date.parse(String(args.expires_at_ts || "")),
        });
        return { data: null, error: null };
      }
      if (fn === "consume_website_email_otp_attempt") {
        const row = otpRows.get(String(args.challenge_id || ""));
        if (!row) return { data: "missing", error: null };
        if (row.expiresAtMs <= Date.now()) return { data: "expired", error: null };
        if (row.consumed) return { data: "consumed", error: null };
        if (row.attempts >= Number(args.max_attempts ?? 5)) return { data: "locked", error: null };
        if (Boolean(args.is_match)) {
          row.consumed = true;
          return { data: "verified", error: null };
        }
        row.attempts += 1;
        return { data: "invalid", error: null };
      }
      return { data: null, error: { message: `Unexpected RPC: ${fn}` } };
    }),
    auth: {
      admin: {
        getUserById: vi.fn(async () => ({
          data: options.authUser ? { user: options.authUser } : { user: null },
          error: options.authUser ? null : { message: "Not found" },
        })),
        updateUserById: vi.fn(async () => ({ error: null })),
      },
    },
  };
}

describe("Website password sign-in OTP and account verification", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieJar.clear();
    process.env.WEBSITE_LOGIN_NAMESPACE_KEY = "test-login-otp-namespace";
    process.env.WEBSITE_OTP_SECRET = "test-login-otp-secret";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("returns uniform 401 without account or provider enumeration on POST /api/auth/login-otp ([P2-1])", async () => {
    const admin = buildMockLoginAdmin({ profile: null });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as never);
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "invalid_credentials" },
    });
    vi.mocked(createSupabaseStatelessClient).mockReturnValue({
      auth: { signInWithPassword },
    } as never);

    const missingRes = await sendLoginOtpPost(
      new Request("http://localhost:3000/api/auth/login-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.160" },
        body: JSON.stringify({ email: "nonexistent@acme.com", password: "Password1!" }),
      })
    );
    const missingJson = await missingRes.json();

    expect(missingRes.status).toBe(401);
    expect(missingJson.ok).toBe(false);
    expect(missingJson.code).toBeUndefined();
    expect(missingJson.error).toBe("Your email or password is incorrect.");
    expect(signInWithPassword).toHaveBeenCalled();

    const socialAdmin = buildMockLoginAdmin({
      profile: { user_id: "usr_google", email: "oauth@acme.com" },
      authUser: {
        id: "usr_google",
        user_metadata: { firebase_uid: "fb_1", firebase_provider: "google.com" },
        app_metadata: {},
      },
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(socialAdmin as never);

    const socialRes = await sendLoginOtpPost(
      new Request("http://localhost:3000/api/auth/login-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.161" },
        body: JSON.stringify({ email: "oauth@acme.com", password: "Password1!" }),
      })
    );
    const socialJson = await socialRes.json();

    expect(socialRes.status).toBe(401);
    expect(socialJson.ok).toBe(false);
    expect(socialJson.code).toBeUndefined();
    expect(socialJson.providerLabel).toBeUndefined();
    expect(socialJson.error).toBe("Your email or password is incorrect.");
  });

  it("issues login OTP only after verifying password and enforces OTP inside submitCredentials login", async () => {
    const admin = buildMockLoginAdmin({
      profile: { user_id: "usr_pw_1", email: "member@acme.com" },
      authUser: {
        id: "usr_pw_1",
        app_metadata: { myco_has_password: true, myco_contact_email: "member@acme.com" },
        user_metadata: { full_name: "Member User" },
      },
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as never);

    const statelessSignIn = vi.fn().mockResolvedValue({
      data: { user: { id: "usr_pw_1" }, session: { access_token: "stateless" } },
      error: null,
    });
    vi.mocked(createSupabaseStatelessClient).mockReturnValue({
      auth: { signInWithPassword: statelessSignIn },
    } as never);

    const otpRes = await sendLoginOtpPost(
      new Request("http://localhost:3000/api/auth/login-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.162" },
        body: JSON.stringify({ email: "member@acme.com", password: "ValidPassword1!" }),
      })
    );
    const otpJson = await otpRes.json();

    expect(otpRes.status).toBe(200);
    expect(otpJson.ok).toBe(true);
    expect(otpJson.challengeToken).toBeTruthy();
    expect(otpJson.devPreviewCode).toMatch(/^\d{6}$/);

    const signOut = vi.fn().mockResolvedValue({ error: null });
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: {
        user: {
          id: "usr_pw_1",
          email: "hashed@myco-website.invalid",
          app_metadata: { myco_has_password: true, myco_contact_email: "member@acme.com" },
        },
        session: { access_token: "sb_cookie_session" },
      },
      error: null,
    });
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { signInWithPassword, signOut, refreshSession: vi.fn() },
    } as never);

    // Missing OTP must never invoke signInWithPassword, and still clears any stale sb-* cookies
    mockCookieJar.set("sb-auth-token", "temp");
    const missingOtpFd = new FormData();
    missingOtpFd.set("email", "member@acme.com");
    missingOtpFd.set("password", "ValidPassword1!");
    const missingRes = await submitCredentials("login", {}, missingOtpFd);
    expect(missingRes.error).toBe("Enter the 6-digit verification code sent to your email.");
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalled();
    expect(mockCookieJar.has("sb-auth-token")).toBe(false);

    // Valid OTP completes login and redirects
    const validFd = new FormData();
    validFd.set("email", "member@acme.com");
    validFd.set("password", "ValidPassword1!");
    validFd.set("otpCode", otpJson.devPreviewCode);
    validFd.set("otpChallengeToken", otpJson.challengeToken);
    validFd.set("intent", "trial");

    await expect(submitCredentials("login", {}, validFd)).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/api/dashboard-handoff");
  });

  it("supports canonical Gmail dot aliases on password login OTP & session creation", async () => {
    const storedEmail = "alice.smith@gmail.com";
    const enteredAlias = "alicesmith@gmail.com";
    const expectedHashEmail = `${createHmac("sha256", "test-login-otp-namespace")
      .update(storedEmail)
      .digest("hex")}@myco-website.invalid`;

    const admin = buildMockLoginAdmin({
      profile: { user_id: "usr_gmail_1", email: storedEmail },
      authUser: {
        id: "usr_gmail_1",
        app_metadata: { myco_has_password: true, myco_contact_email: storedEmail },
        user_metadata: { full_name: "Alice Smith" },
      },
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as never);

    const statelessSignIn = vi.fn(async ({ email }: { email: string }) =>
      email === expectedHashEmail
        ? { data: { user: { id: "usr_gmail_1" }, session: { access_token: "stateless" } }, error: null }
        : { data: { user: null, session: null }, error: { code: "invalid_credentials" } }
    );
    vi.mocked(createSupabaseStatelessClient).mockReturnValue({
      auth: { signInWithPassword: statelessSignIn },
    } as never);

    const otpRes = await sendLoginOtpPost(
      new Request("http://localhost:3000/api/auth/login-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.163" },
        body: JSON.stringify({ email: enteredAlias, password: "ValidPassword1!" }),
      })
    );
    const otpJson = await otpRes.json();
    expect(otpRes.status).toBe(200);
    expect(otpJson.ok).toBe(true);
    expect(otpJson.devPreviewCode).toMatch(/^\d{6}$/);

    const signInWithPassword = vi.fn(async ({ email }: { email: string }) =>
      email === expectedHashEmail
        ? {
            data: {
              user: {
                id: "usr_gmail_1",
                email: expectedHashEmail,
                app_metadata: { myco_has_password: true, myco_contact_email: storedEmail },
              },
              session: { access_token: "sb_cookie_session" },
            },
            error: null,
          }
        : { data: { user: null, session: null }, error: { code: "invalid_credentials" } }
    );
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { signInWithPassword, signOut: vi.fn(), refreshSession: vi.fn() },
    } as never);

    const validFd = new FormData();
    validFd.set("email", enteredAlias);
    validFd.set("password", "ValidPassword1!");
    validFd.set("otpCode", otpJson.devPreviewCode);
    validFd.set("otpChallengeToken", otpJson.challengeToken);

    await expect(submitCredentials("login", {}, validFd)).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/");
  });

  it("prioritizes production Resend credentials over testing keys when running in production", () => {
    process.env.VERCEL_ENV = "production";
    process.env.RESEND_API_KEY_TESTING = "re_test_123";
    process.env.RESEND_FROM_EMAIL_TESTING = "test@example.com";
    process.env.RESEND_API_KEY = "re_live_999";
    process.env.RESEND_FROM_EMAIL = "noreply@mycointelligence.com";

    expect(resolveResendCredentials()).toEqual({
      apiKey: "re_live_999",
      from: "noreply@mycointelligence.com",
    });

    process.env.VERCEL_ENV = "preview";
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    expect(resolveResendCredentials()).toEqual({
      apiKey: "re_test_123",
      from: "test@example.com",
    });
  });

  it("throttles canonical Gmail dot/plus aliases together on login-otp requests", async () => {
    const admin = buildMockLoginAdmin({
      profile: { user_id: "usr_canon_rl", email: "canon.rate@gmail.com" },
      authUser: {
        id: "usr_canon_rl",
        app_metadata: { myco_has_password: true, myco_contact_email: "canon.rate@gmail.com" },
        user_metadata: {},
      },
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as never);
    vi.mocked(createSupabaseStatelessClient).mockReturnValue({
      auth: {
        signInWithPassword: vi.fn().mockResolvedValue({
          data: { user: null, session: null },
          error: { code: "invalid_credentials" },
        }),
      },
    } as never);

    for (let i = 0; i < 10; i++) {
      const alias = i % 2 === 0 ? "canon.rate@gmail.com" : `canonrate+tag${i}@gmail.com`;
      const res = await sendLoginOtpPost(
        new Request("http://localhost:3000/api/auth/login-otp", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": `198.51.101.${10 + i}` },
          body: JSON.stringify({ email: alias, password: "WrongPassword1!" }),
        })
      );
      expect(res.status).toBe(401);
    }

    const throttled = await sendLoginOtpPost(
      new Request("http://localhost:3000/api/auth/login-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.101.200" },
        body: JSON.stringify({ email: "canonrate@gmail.com", password: "WrongPassword1!" }),
      })
    );
    expect(throttled.status).toBe(429);
  });

  it("clears both Supabase and pending OTP cookies inside signOut server action ([P2-3])", async () => {
    const signOutFn = vi.fn().mockResolvedValue({ error: null });
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { signOut: signOutFn },
    } as never);

    mockCookieJar.set("sb-session-token", "jwt_val");
    mockCookieJar.set("myco_login_otp", "login_otp_tok");
    mockCookieJar.set("myco_email_otp", "signup_otp_tok");
    mockCookieJar.set("myco_reset_otp", "reset_otp_tok");
    mockCookieJar.set("unrelated_pref", "keep_me");

    await expect(signOut()).rejects.toThrow("NEXT_REDIRECT");
    expect(signOutFn).toHaveBeenCalledWith({ scope: "local" });
    expect(redirect).toHaveBeenCalledWith("/?signed_out=1");
    expect(mockCookieJar.has("sb-session-token")).toBe(false);
    expect(mockCookieJar.has("myco_login_otp")).toBe(false);
    expect(mockCookieJar.has("myco_email_otp")).toBe(false);
    expect(mockCookieJar.has("myco_reset_otp")).toBe(false);
    expect(mockCookieJar.get("unrelated_pref")).toBe("keep_me");
  });
});
