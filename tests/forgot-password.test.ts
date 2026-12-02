import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as sendResetOtpPost } from "@/app/api/auth/forgot-password/send-otp/route";
import { POST as resetPasswordPost } from "@/app/api/auth/forgot-password/reset/route";
import { findWebsiteAccountByEmail, PASSWORD_RESET_OTP_COOKIE_NAME } from "@/lib/forgot-password";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({
  createWebsiteSignupAdmin: vi.fn(),
  createSupabaseServerClient: vi.fn(),
  getWebsiteCustomerSession: vi.fn(),
}));

const mockCookies = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => (mockCookies.has(name) ? { name, value: mockCookies.get(name)! } : undefined),
    getAll: () => Array.from(mockCookies.entries()).map(([name, value]) => ({ name, value })),
  })),
}));

function buildMockAdmin(options: {
  profile: { user_id: string; email: string } | null;
  authUser?: { id: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> } | null;
}) {
  const otpRows = new Map<string, { attempts: number; consumed: boolean; expiresAtMs: number }>();
  const updateUserById = vi.fn(async () => ({ data: { user: options.authUser }, error: null }));

  const admin = {
    from: vi.fn(() => {
      const chain: any = {
        select: () => chain,
        ilike: () => chain,
        maybeSingle: async () => ({ data: options.profile, error: null }),
      };
      return chain;
    }),
    rpc: vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "register_website_email_otp_challenge") {
        const id = String(args.challenge_id || "");
        otpRows.set(id, { attempts: 0, consumed: false, expiresAtMs: Date.parse(String(args.expires_at_ts || "")) });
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
      return { data: null, error: null };
    }),
    auth: {
      admin: {
        getUserById: vi.fn(async () => ({
          data: options.authUser ? { user: options.authUser } : { user: null },
          error: options.authUser ? null : { message: "Not found" },
        })),
        updateUserById,
      },
    },
  };

  return { admin, updateUserById };
}

describe("Website Forgot / Reset Password OTP flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCookies.clear();
    process.env.WEBSITE_OTP_SECRET = "test-reset-otp-secret";
  });

  it("never exposes account existence or social provider on forgot-password send-otp/reset while skipping OTP for social-only accounts ([P2-2])", async () => {
    const { admin } = buildMockAdmin({
      profile: { user_id: "usr_google_1", email: "alex@acme.dev" },
      authUser: {
        id: "usr_google_1",
        user_metadata: { firebase_uid: "fb_uid_1", firebase_provider: "google.com" },
        app_metadata: {},
      },
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as any);

    const res = await sendResetOtpPost(
      new Request("http://localhost:3000/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.11" },
        body: JSON.stringify({ email: "alex@acme.dev" }),
      })
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.code).toBeUndefined();
    expect(data.providerLabel).toBeUndefined();
    expect(data.challengeToken).toBeUndefined();
    expect(data.devPreviewCode).toBeUndefined();
    expect(admin.rpc).not.toHaveBeenCalledWith("register_website_email_otp_challenge", expect.anything());

    // Fast-path: when find_website_auth_user_for_reset SQL RPC resolves the user, listUsers scan is skipped
    const { admin: rpcFastAdmin } = buildMockAdmin({ profile: null, authUser: null });
    const rpcFastListSpy = vi.fn(async () => ({ data: { users: [] }, error: null }));
    (rpcFastAdmin.auth.admin as any).listUsers = rpcFastListSpy;
    (rpcFastAdmin as any).rpc = vi.fn(async (fnName: string) =>
      fnName === "find_website_auth_user_for_reset"
        ? {
            data: [
              {
                user_id: "usr_rpc_fast",
                auth_email: "hash@myco-website.invalid",
                user_metadata: { myco_contact_email: "fast@acme.dev", firebase_uid: "fb_fast", firebase_provider: "google.com" },
                app_metadata: { myco_website_password_account: true, myco_contact_email: "fast@acme.dev" },
              },
            ],
            error: null,
          }
        : { data: [], error: null }
    );
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(rpcFastAdmin as any);
    const rpcFastLookup = await findWebsiteAccountByEmail(rpcFastAdmin as any, "fast@acme.dev");
    expect(rpcFastLookup).toMatchObject({ found: true, socialOnly: true, providerLabel: "Google" });
    expect(rpcFastListSpy).not.toHaveBeenCalled();

    const rpcFastRes = await sendResetOtpPost(
      new Request("http://localhost:3000/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.18" },
        body: JSON.stringify({ email: "fast@acme.dev" }),
      })
    );
    const rpcFastData = await rpcFastRes.json();
    expect(rpcFastRes.status).toBe(200);
    expect(rpcFastData).toEqual(data);
    expect(rpcFastListSpy).not.toHaveBeenCalled();

    // When website_customer_data row is absent, fallback Auth lookup still identifies Google OAuth users
    const { admin: fallbackAdmin } = buildMockAdmin({ profile: null, authUser: null });
    (fallbackAdmin.auth.admin as any).listUsers = vi.fn(async () => ({
      data: {
        users: [
          {
            id: "usr_google_fallback",
            email: "hash@myco-website.invalid",
            user_metadata: { myco_contact_email: "maria@acme.dev", firebase_uid: "fb_2", firebase_provider: "google.com" },
            app_metadata: { myco_website_password_account: true, myco_contact_email: "maria@acme.dev" },
          },
        ],
      },
      error: null,
    }));
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(fallbackAdmin as any);
    const fallbackLookup = await findWebsiteAccountByEmail(fallbackAdmin as any, "maria@acme.dev");
    expect(fallbackLookup).toMatchObject({ found: true, socialOnly: true, providerLabel: "Google" });

    const fallbackRes = await sendResetOtpPost(
      new Request("http://localhost:3000/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.19" },
        body: JSON.stringify({ email: "maria@acme.dev" }),
      })
    );
    const fallbackData = await fallbackRes.json();
    expect(fallbackRes.status).toBe(200);
    expect(fallbackData).toEqual(data);

    // Truly unknown email returns the exact same generic 200 payload and decoy cookie without enumeration
    const { admin: missingAdmin } = buildMockAdmin({ profile: null, authUser: null });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(missingAdmin as any);
    const missingRes = await sendResetOtpPost(
      new Request("http://localhost:3000/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.20" },
        body: JSON.stringify({ email: "unknown@acme.dev" }),
      })
    );
    const missingData = await missingRes.json();
    expect(missingRes.status).toBe(200);
    expect(missingData).toEqual(data);
    expect(missingAdmin.rpc).not.toHaveBeenCalledWith("register_website_email_otp_challenge", expect.anything());

    // forgot-password reset endpoint must also reject unknown/social accounts uniformly without 404/provider leak
    const resetMissingRes = await resetPasswordPost(
      new Request("http://localhost:3000/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.21" },
        body: JSON.stringify({
          email: "unknown@acme.dev",
          otpCode: "000000",
          newPassword: "NewStrongPassword#2026",
        }),
      })
    );
    const resetMissingJson = await resetMissingRes.json();
    expect(resetMissingRes.status).toBe(400);
    expect(resetMissingJson.code).toBeUndefined();
  });

  it("issues 6-digit OTP and resets password once OTP is verified", async () => {
    const { admin, updateUserById } = buildMockAdmin({
      profile: { user_id: "usr_pwd_1", email: "riya@acme.dev" },
      authUser: {
        id: "usr_pwd_1",
        user_metadata: { full_name: "Riya" },
        app_metadata: { myco_website_password_account: true, myco_contact_email: "riya@acme.dev" },
      },
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as any);

    const sendRes = await sendResetOtpPost(
      new Request("http://localhost:3000/api/auth/forgot-password/send-otp", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.12" },
        body: JSON.stringify({ email: "riya@acme.dev" }),
      })
    );
    const sendData = await sendRes.json();
    expect(sendRes.status).toBe(200);
    expect(sendData.ok).toBe(true);
    expect(sendData.devPreviewCode).toMatch(/^\d{6}$/);
    expect(sendData.challengeToken).toBeTruthy();

    // Simulate cookie stored from send-otp response
    mockCookies.set(PASSWORD_RESET_OTP_COOKIE_NAME, sendData.challengeToken);

    // Wrong OTP is rejected before touching password
    const badOtpRes = await resetPasswordPost(
      new Request("http://localhost:3000/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.12" },
        body: JSON.stringify({
          email: "riya@acme.dev",
          otpCode: "000000",
          newPassword: "NewStrongPassword#2026",
        }),
      })
    );
    expect(badOtpRes.status).toBe(400);
    expect(updateUserById).not.toHaveBeenCalled();

    // Valid OTP updates password via admin API
    const resetRes = await resetPasswordPost(
      new Request("http://localhost:3000/api/auth/forgot-password/reset", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.12" },
        body: JSON.stringify({
          email: "riya@acme.dev",
          otpCode: sendData.devPreviewCode,
          newPassword: "NewStrongPassword#2026",
        }),
      })
    );
    const resetData = await resetRes.json();
    expect(resetRes.status).toBe(200);
    expect(resetData.ok).toBe(true);
    expect(updateUserById).toHaveBeenCalledWith("usr_pwd_1", { password: "NewStrongPassword#2026" });
  });

  it("ignores client-writable user_metadata.myco_contact_email in account lookup while trusting app_metadata & HMAC legacy", async () => {
    const attackerUser = {
      id: "usr_attacker_1",
      email: "attacker@evil.test",
      user_metadata: {
        myco_contact_email: "victim@acme.dev",
        canonical_email: "victim@acme.dev",
      },
      app_metadata: { myco_contact_email: "attacker@evil.test" },
    };
    const emptyTableChain: any = {
      select: () => emptyTableChain,
      ilike: () => emptyTableChain,
      maybeSingle: async () => ({ data: null, error: null }),
    };
    const admin = {
      from: vi.fn(() => emptyTableChain),
      rpc: vi.fn(async () => ({ data: null, error: null })),
      auth: {
        admin: {
          listUsers: vi.fn(async () => ({ data: { users: [attackerUser] }, error: null })),
          getUserById: vi.fn(async () => ({ data: { user: null }, error: null })),
        },
      },
    };

    const spoofAttempt = await findWebsiteAccountByEmail(admin as never, "victim@acme.dev");
    expect(spoofAttempt).toEqual({ found: false });

    const trustedUser = {
      id: "usr_canon_1",
      email: "deadbeef@myco-website.invalid",
      user_metadata: {},
      app_metadata: { myco_website_password_account: true, myco_contact_email: "alice@gmail.com" },
    };
    admin.auth.admin.listUsers.mockResolvedValueOnce({ data: { users: [trustedUser] }, error: null } as never);
    const canonicalMatch = await findWebsiteAccountByEmail(admin as never, "a.lice+tag@gmail.com");
    expect(canonicalMatch).toEqual({
      found: true,
      socialOnly: false,
      userId: "usr_canon_1",
      contactEmail: "alice@gmail.com",
    });
  });
});
