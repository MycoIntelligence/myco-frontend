import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyFirebaseIdToken } from "@/lib/firebase/server";
import { POST } from "@/app/api/auth/firebase/route";
import { GET as handoffGet } from "@/app/api/dashboard-handoff/route";
import { createSupabaseServerClient, createWebsiteSignupAdmin, getWebsiteCustomerSession } from "@/lib/supabase/server";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createWebsiteSignupAdmin: vi.fn(),
  createSupabaseServerClient: vi.fn(),
  getWebsiteCustomerSession: vi.fn(),
}));

function base64Url(input: Buffer | string) {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function signJwt(payload: Record<string, unknown>, privateKey: string, kid = "kid-test-1") {
  const { createSign } = await import("node:crypto");
  const header = base64Url(JSON.stringify({ alg: "RS256", kid }));
  const body = base64Url(JSON.stringify(payload));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${body}`);
  signer.end();
  return `${header}.${body}.${base64Url(signer.sign(privateKey))}`;
}

function createStatefulOtpRpc() {
  const rows = new Map<string, { attempts: number; consumed: boolean }>();
  return vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
    if (fn === "register_website_email_otp_challenge") {
      rows.set(String(args.challenge_id || ""), { attempts: 0, consumed: false });
      return { data: null, error: null };
    }
    if (fn === "consume_website_email_otp_attempt") {
      const id = String(args.challenge_id || "");
      const row = rows.get(id);
      if (!row) return { data: "missing", error: null };
      if (row.consumed) return { data: "consumed", error: null };
      if (row.attempts >= Number(args.max_attempts ?? 5)) return { data: "locked", error: null };
      if (args.is_match) {
        row.consumed = true;
        return { data: "verified", error: null };
      }
      row.attempts += 1;
      return { data: "invalid", error: null };
    }
    return { data: null, error: null };
  });
}

describe("Website Firebase Authentication", () => {
  const originalEnv = { ...process.env };
  const keys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  beforeEach(() => {
    process.env.FIREBASE_PROJECT_ID = "myco-test-proj";
    process.env.WEBSITE_LOGIN_NAMESPACE_KEY = "test-namespace-secret";

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ "kid-test-1": keys.publicKey }), {
          status: 200,
          headers: { "content-type": "application/json", "cache-control": "max-age=3600" },
        })
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
    process.env = { ...originalEnv };
  });

  it("verifies valid Google Firebase ID tokens and rejects tampered ones", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_1",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "Jane.Doe@acme.com",
        email_verified: true,
        name: "Jane Doe",
        picture: "https://lh3.googleusercontent.com/avatar.png",
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const verified = await verifyFirebaseIdToken(token);
    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.user.email).toBe("jane.doe@acme.com");
      expect(verified.user.fullName).toBe("Jane Doe");
      expect(verified.user.provider).toBe("google.com");
    }

    const tampered = await verifyFirebaseIdToken(`${token.slice(0, -4)}zzzz`);
    expect(tampered.valid).toBe(false);
  });

  it("stores new GitHub/Google signups into existing website_customer_data and redirects to dashboard-handoff for trials", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_github",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "dev@acme.com",
        email_verified: true,
        name: "Dev User",
        firebase: { sign_in_provider: "github.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const createUser = vi.fn().mockResolvedValue({ error: null });
    const generateLink = vi.fn().mockResolvedValue({
      data: { properties: { hashed_token: "hash_otp_123" } },
      error: null,
    });
    const verifyOtp = vi.fn().mockResolvedValue({
      data: { session: { access_token: "sb_access_123" } },
      error: null,
    });

    const otpRpc = createStatefulOtpRpc();
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc: otpRpc,
      auth: { admin: { createUser, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp },
    } as never);

    const req = new Request("http://localhost:3000/api/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.77" },
      body: JSON.stringify({ idToken: token, mode: "signup", intent: "trial", deviceFingerprint: "device_fp_fb_signup_123456" }),
    });
    const res1 = await POST(req);
    const json1 = await res1.json();

    expect(res1.status).toBe(200);
    expect(json1.ok).toBe(true);
    expect(json1.requiresOtp).toBe(true);
    expect(json1.email).toBe("dev@acme.com");
    expect(json1.devPreviewCode).toMatch(/^\d{6}$/);
    expect(createUser).not.toHaveBeenCalled();

    const req2 = new Request("http://localhost:3000/api/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.77" },
      body: JSON.stringify({
        idToken: token,
        mode: "signup",
        intent: "trial",
        deviceFingerprint: "device_fp_fb_signup_123456",
        otpCode: json1.devPreviewCode,
        otpChallengeToken: json1.challengeToken,
      }),
    });
    const res = await POST(req2);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({
      ok: true,
      redirectTo: "/api/dashboard-handoff",
      profile: { name: "Dev User", email: "dev@acme.com" },
    });
    expect(from).toHaveBeenCalledWith("website_customer_data");
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "hash_otp_123", type: "magiclink" });
  });

  it("skips redundant updateUserById when returning Firebase user metadata already matches", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_existing",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "returning@acme.com",
        email_verified: true,
        name: "Returning User",
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({
      data: { user_id: "sb_user_1", full_name: "Returning User", email: "returning@acme.com" },
      error: null,
    });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const getUserById = vi.fn().mockResolvedValue({
      data: {
        user: {
          id: "sb_user_1",
          email: "hashed@myco-website.invalid",
          app_metadata: {
            myco_website_password_account: true,
            myco_contact_email: "returning@acme.com",
          },
          user_metadata: {
            full_name: "Returning User",
            myco_contact_email: "returning@acme.com",
            firebase_uid: "fb_uid_existing",
            firebase_provider: "google.com",
          },
        },
      },
      error: null,
    });
    const updateUserById = vi.fn();
    const generateLink = vi.fn().mockResolvedValue({
      data: { properties: { hashed_token: "hash_otp_existing" } },
      error: null,
    });
    const verifyOtp = vi.fn().mockResolvedValue({
      data: { session: { access_token: "sb_access_existing" } },
      error: null,
    });

    const otpRpc = createStatefulOtpRpc();
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc: otpRpc,
      auth: { admin: { getUserById, updateUserById, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp },
    } as never);

    const req1 = new Request("http://localhost:3000/api/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.78" },
      body: JSON.stringify({ idToken: token, mode: "login", intent: "account" }),
    });
    const res1 = await POST(req1);
    const json1 = await res1.json();

    expect(res1.status).toBe(200);
    expect(json1.ok).toBe(true);
    expect(json1.requiresOtp).toBe(true);
    expect(json1.email).toBe("returning@acme.com");

    const req2 = new Request("http://localhost:3000/api/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.78" },
      body: JSON.stringify({
        idToken: token,
        mode: "login",
        intent: "account",
        otpCode: json1.devPreviewCode,
        otpChallengeToken: json1.challengeToken,
      }),
    });
    const res = await POST(req2);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({
      ok: true,
      redirectTo: "/",
      profile: { name: "Returning User", email: "returning@acme.com" },
    });
    expect(getUserById).toHaveBeenCalledWith("sb_user_1");
    expect(updateUserById).not.toHaveBeenCalled();
    expect(generateLink).toHaveBeenCalledTimes(1);
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "hash_otp_existing", type: "magiclink" });
  });

  it("rejects unregistered Google accounts on mode: login with ACCOUNT_NOT_FOUND without creating a user", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_unregistered",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "stranger@acme.com",
        email_verified: true,
        name: "Stranger User",
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const createUser = vi.fn();
    const generateLink = vi.fn();
    const otpRpc = createStatefulOtpRpc();
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc: otpRpc,
      auth: { admin: { createUser, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp: vi.fn() },
    } as never);

    const req = new Request("http://localhost:3000/api/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.79" },
      body: JSON.stringify({ idToken: token, mode: "login", intent: "account" }),
    });
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(404);
    expect(json.ok).toBe(false);
    expect(json.code).toBe("ACCOUNT_NOT_FOUND");
    expect(createUser).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("rejects existing Google accounts on mode: signup with ACCOUNT_EXISTS", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_existing_signup",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "existing@acme.com",
        email_verified: true,
        name: "Existing User",
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({
      data: { user_id: "sb_existing_signup", full_name: "Existing User", email: "existing@acme.com" },
      error: null,
    });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const otpRpc = createStatefulOtpRpc();
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc: otpRpc,
      auth: { admin: { createUser: vi.fn(), generateLink: vi.fn() } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp: vi.fn() },
    } as never);

    const req = new Request("http://localhost:3000/api/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.80" },
      body: JSON.stringify({ idToken: token, mode: "signup", intent: "account" }),
    });
    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.ok).toBe(false);
    expect(json.code).toBe("ACCOUNT_EXISTS");
  });

  it("includes #sso_token in /api/dashboard-handoff redirect when accessToken is present", async () => {
    process.env.MYCO_DASHBOARD_URL = "http://localhost:3456";
    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: { id: "u_1", email: "dev@acme.com" },
      supabase: { auth: {} },
      accessToken: "jwt_website_token_abc",
    } as never);

    const res = await handoffGet(new Request("http://localhost:3000/api/dashboard-handoff"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "http://localhost:3456/?source=website#sso_token=jwt_website_token_abc"
    );
  });

  it("allows GitHub sign-in with email_verified: false by enforcing the 6-digit email OTP challenge", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_github_unverified",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "ghdev@acme.com",
        email_verified: false,
        name: "GH Dev",
        firebase: { sign_in_provider: "github.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const createUser = vi.fn().mockResolvedValue({ error: null });
    const generateLink = vi.fn().mockResolvedValue({
      data: { properties: { hashed_token: "hash_otp_gh" } },
      error: null,
    });
    const verifyOtp = vi.fn().mockResolvedValue({
      data: { session: { access_token: "sb_access_gh" } },
      error: null,
    });

    const otpRpc = createStatefulOtpRpc();
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc: otpRpc,
      auth: { admin: { createUser, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp },
    } as never);

    const req1 = new Request("http://localhost:3000/api/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.88" },
      body: JSON.stringify({ idToken: token, mode: "signup", intent: "account", deviceFingerprint: "device_fp_gh_signup_123456" }),
    });
    const res1 = await POST(req1);
    const json1 = await res1.json();
    expect(res1.status).toBe(200);
    expect(json1.ok).toBe(true);
    expect(json1.requiresOtp).toBe(true);
    expect(json1.email).toBe("ghdev@acme.com");

    const req2 = new Request("http://localhost:3000/api/auth/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.88" },
      body: JSON.stringify({
        idToken: token,
        mode: "signup",
        intent: "account",
        deviceFingerprint: "device_fp_gh_signup_123456",
        otpCode: json1.devPreviewCode,
        otpChallengeToken: json1.challengeToken,
      }),
    });
    const res2 = await POST(req2);
    const json2 = await res2.json();
    expect(res2.status).toBe(200);
    expect(json2.ok).toBe(true);
    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: "hash_otp_gh", type: "magiclink" });
  });

  it("escapes SQL ILIKE wildcards in email lookup and syncs existing profile metadata on unverified GitHub OTP login", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_gh_underscore",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "alice_smith@acme.com",
        email_verified: false,
        name: "GitHub Display Name",
        firebase: { sign_in_provider: "github.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({
      data: { user_id: "sb_user_underscore", full_name: "Stored Real Name", email: "alice_smith@acme.com" },
      error: null,
    });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const getUserById = vi.fn().mockResolvedValue({
      data: {
        user: {
          id: "sb_user_underscore",
          email: "hashed@myco-website.invalid",
          app_metadata: { myco_website_password_account: true },
          user_metadata: { full_name: "Stored Real Name" },
        },
      },
      error: null,
    });
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const generateLink = vi.fn().mockResolvedValue({
      data: { properties: { hashed_token: "hash_otp_underscore" } },
      error: null,
    });
    const verifyOtp = vi.fn().mockResolvedValue({
      data: { session: { access_token: "sb_access_underscore" } },
      error: null,
    });

    const otpRpc = createStatefulOtpRpc();
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc: otpRpc,
      auth: { admin: { getUserById, updateUserById, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp },
    } as never);

    const res1 = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.99" },
        body: JSON.stringify({ idToken: token, mode: "login", intent: "account" }),
      })
    );
    const json1 = await res1.json();
    expect(res1.status).toBe(200);
    expect(json1.requiresOtp).toBe(true);
    expect(ilike).toHaveBeenCalledWith("email", "alice\\_smith@acme.com");

    const res2 = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.99" },
        body: JSON.stringify({
          idToken: token,
          mode: "login",
          intent: "account",
          otpCode: json1.devPreviewCode,
          otpChallengeToken: json1.challengeToken,
        }),
      })
    );
    const json2 = await res2.json();
    expect(res2.status).toBe(200);
    expect(json2.profile).toEqual({ name: "Stored Real Name", email: "alice_smith@acme.com" });
    expect(updateUserById).toHaveBeenCalledWith(
      "sb_user_underscore",
      expect.objectContaining({
        app_metadata: expect.objectContaining({ myco_contact_email: "alice_smith@acme.com" }),
      })
    );
  });

  it("refreshes #sso_token via cookie-backed session refreshSession after legacy synthetic email backfill", async () => {
    process.env.MYCO_DASHBOARD_URL = "http://localhost:3456";
    const refreshSession = vi.fn().mockResolvedValue({
      data: { session: { access_token: "jwt_refreshed_with_contact_email" } },
      error: null,
    });
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { email: "legacy.user@acme.com" },
      error: null,
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            limit: () => ({ maybeSingle }),
          }),
        }),
      }),
      auth: { admin: { updateUserById } },
    } as never);
    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: {
        id: "u_legacy",
        email: "hash@myco-website.invalid",
        app_metadata: { myco_website_password_account: true },
      },
      supabase: {} as never,
      accessToken: "jwt_stale_before_backfill",
      refreshSession,
    });

    const res = await handoffGet(new Request("http://localhost:3000/api/dashboard-handoff"));
    expect(res.status).toBe(307);
    expect(getWebsiteCustomerSession).toHaveBeenCalledWith();
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("location")).toBe(
      "http://localhost:3456/?source=website#sso_token=jwt_refreshed_with_contact_email"
    );
  });

  it("returns 409 ACCOUNT_EXISTS when concurrent Firebase signup hits createUser duplicate conflict", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_race_1",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "race.signup@acme.com",
        email_verified: true,
        name: "Race User",
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const createUser = vi.fn().mockResolvedValue({
      data: { user: null },
      error: { code: "23505", message: "duplicate key value violates unique constraint" },
    });
    const generateLink = vi.fn();

    const otpRpc = createStatefulOtpRpc();
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "website_device_signup_status") {
        return { data: "allowed", error: null };
      }
      return otpRpc(fn, args);
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc,
      auth: { admin: { createUser, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp: vi.fn() },
    } as never);

    const step1Res = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.188" },
        body: JSON.stringify({
          idToken: token,
          mode: "signup",
          intent: "account",
          deviceFingerprint: "device_fp_race_signup_123456",
        }),
      })
    );
    const step1Json = await step1Res.json();
    expect(step1Res.status).toBe(200);
    expect(step1Json.requiresOtp).toBe(true);

    const res = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.188" },
        body: JSON.stringify({
          idToken: token,
          mode: "signup",
          intent: "account",
          deviceFingerprint: "device_fp_race_signup_123456",
          otpCode: step1Json.devPreviewCode,
          otpChallengeToken: step1Json.challengeToken,
        }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.code).toBe("ACCOUNT_EXISTS");
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("rejects omitted mode on /api/auth/firebase and rolls back user if device signup RPC fails ([P2-1], [P2-2])", async () => {
    const missingModeRes = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.189" },
        body: JSON.stringify({ idToken: "x".repeat(30), intent: "trial" }),
      })
    );
    expect(missingModeRes.status).toBe(400);

    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_dev_fail_1",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "devfail.signup@acme.com",
        email_verified: true,
        name: "Dev Fail",
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "usr_rollback_1" } }, error: null });
    const deleteUser = vi.fn().mockResolvedValue({ error: null });
    const generateLink = vi.fn();
    const otpRpc = createStatefulOtpRpc();
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "website_device_signup_status") return { data: "allowed", error: null };
      if (fn === "register_website_device_signup") return { data: null, error: { message: "device ledger down" } };
      return otpRpc(fn, args);
    });

    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc,
      auth: { admin: { createUser, deleteUser, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp: vi.fn() },
    } as never);

    const step1Res = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.189" },
        body: JSON.stringify({
          idToken: token,
          mode: "signup",
          intent: "trial",
          deviceFingerprint: "device_fp_rollback_test_123456",
        }),
      })
    );
    const step1Json = await step1Res.json();
    expect(step1Res.status).toBe(200);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const step2Res = await POST(
        new Request("http://localhost:3000/api/auth/firebase", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.189" },
          body: JSON.stringify({
            idToken: token,
            mode: "signup",
            intent: "trial",
            deviceFingerprint: "device_fp_rollback_test_123456",
            otpCode: step1Json.devPreviewCode,
            otpChallengeToken: step1Json.challengeToken,
          }),
        })
      );
      expect(step2Res.status).toBe(503);
      expect(deleteUser).toHaveBeenCalledWith("usr_rollback_1");
      expect(generateLink).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("blocks concurrent Firebase signup with 409 DEVICE_TRIAL_ALREADY_USED and deletes auth user when register RPC returns blocked ([P1-1])", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_dev_blocked_race",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "raceblocked.signup@acme.com",
        email_verified: true,
        name: "Race Blocked",
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const createUser = vi.fn().mockResolvedValue({ data: { user: { id: "usr_race_blocked_1" } }, error: null });
    const deleteUser = vi.fn().mockResolvedValue({ error: null });
    const generateLink = vi.fn();
    const otpRpc = createStatefulOtpRpc();
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "website_device_signup_status") return { data: "allowed", error: null };
      if (fn === "register_website_device_signup") return { data: "blocked", error: null };
      return otpRpc(fn, args);
    });

    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc,
      auth: { admin: { createUser, deleteUser, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { verifyOtp: vi.fn() },
    } as never);

    const step1Res = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.190" },
        body: JSON.stringify({
          idToken: token,
          mode: "signup",
          intent: "trial",
          deviceFingerprint: "device_fp_race_blocked_123456",
        }),
      })
    );
    const step1Json = await step1Res.json();
    expect(step1Res.status).toBe(200);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const step2Res = await POST(
        new Request("http://localhost:3000/api/auth/firebase", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.190" },
          body: JSON.stringify({
            idToken: token,
            mode: "signup",
            intent: "trial",
            deviceFingerprint: "device_fp_race_blocked_123456",
            otpCode: step1Json.devPreviewCode,
            otpChallengeToken: step1Json.challengeToken,
          }),
        })
      );
      const step2Json = await step2Res.json();
      expect(step2Res.status).toBe(409);
      expect(step2Json.code).toBe("DEVICE_TRIAL_ALREADY_USED");
      expect(deleteUser).toHaveBeenCalledWith("usr_race_blocked_1");
      expect(generateLink).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("[P1-1] preserves existing canonical-equivalent myco_contact_email when signing in via Firebase alias", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_alice_canonical",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "alice@gmail.com",
        email_verified: true,
        name: "Alice Work",
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const existingRow = { user_id: "usr_alice_plus", full_name: "Alice Work", email: "alice+work@gmail.com" };
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
    const ilike = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ ilike }));
    const from = vi.fn(() => ({ select }));
    const otpRpc = createStatefulOtpRpc();
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "find_website_customer_by_canonical_email") {
        return { data: [existingRow], error: null };
      }
      return otpRpc(fn, args);
    });

    const getUserById = vi.fn().mockResolvedValue({
      data: {
        user: {
          id: "usr_alice_plus",
          email: "abc@myco-website.invalid",
          app_metadata: {
            myco_has_password: true,
            myco_website_password_account: true,
            myco_contact_email: "alice+work@gmail.com",
          },
          user_metadata: {
            full_name: "Alice Work",
            myco_contact_email: "alice+work@gmail.com",
          },
        },
      },
      error: null,
    });
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const generateLink = vi.fn().mockResolvedValue({
      data: {
        properties: { hashed_token: "hash_alice_123" },
        user: {
          id: "usr_alice_plus",
          email: "abc@myco-website.invalid",
          app_metadata: {
            myco_has_password: true,
            myco_website_password_account: true,
            myco_contact_email: "alice+work@gmail.com",
          },
        },
      },
      error: null,
    });

    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      from,
      rpc,
      auth: { admin: { getUserById, updateUserById, generateLink } },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: {
        verifyOtp: vi.fn().mockResolvedValue({
          data: { session: { access_token: "at", refresh_token: "rt" } },
          error: null,
        }),
      },
    } as never);

    const step1 = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.195" },
        body: JSON.stringify({
          idToken: token,
          mode: "login",
          intent: "trial",
        }),
      })
    );
    const step1Json = await step1.json();
    expect(step1.status).toBe(200);
    expect(step1Json.requiresOtp).toBe(true);

    const res = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.195" },
        body: JSON.stringify({
          idToken: token,
          mode: "login",
          intent: "trial",
          otpCode: step1Json.devPreviewCode,
          otpChallengeToken: step1Json.challengeToken,
        }),
      })
    );
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.redirectTo).toBeTruthy();
    expect(updateUserById).toHaveBeenCalledTimes(1);
    const [, updatePayload] = updateUserById.mock.calls[0];
    expect(updatePayload.app_metadata.myco_contact_email).toBe("alice+work@gmail.com");
    expect(updatePayload.user_metadata.myco_contact_email).toBe("alice+work@gmail.com");
    expect(updatePayload.user_metadata.firebase_uid).toBe("fb_uid_alice_canonical");
  });

  it("[P3-1] returns 503 DEVICE_CHECK_UNAVAILABLE when device guard fails during a production RPC outage", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const now = Math.floor(Date.now() / 1000);
      const token = await signJwt(
        {
          iss: "https://securetoken.google.com/myco-test-proj",
          aud: "myco-test-proj",
          sub: "fb_uid_outage_503",
          iat: now - 5,
          auth_time: now - 5,
          exp: now + 3600,
          email: "outage-fb@acme.io",
          email_verified: true,
          firebase: { sign_in_provider: "google.com" },
        },
        keys.privateKey
      );
      const otpRpc = createStatefulOtpRpc();
      const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
      const ilike = vi.fn(() => ({ maybeSingle }));
      const select = vi.fn(() => ({ ilike }));
      const from = vi.fn(() => ({ select }));
      const rpc = vi.fn().mockImplementation(async (fn: string, args: Record<string, unknown> = {}) => {
        if (fn === "website_direct_signup_status") return { data: "ready", error: null };
        if (fn === "website_device_signup_status") return { data: null, error: { message: "connection timeout" } };
        if (fn === "find_website_customer_by_canonical_email") return { data: [], error: null };
        return otpRpc(fn, args);
      });
      vi.mocked(createWebsiteSignupAdmin).mockReturnValue({ from, rpc } as never);
      vi.mocked(createSupabaseServerClient).mockResolvedValue({
        auth: { verifyOtp: vi.fn() },
      } as never);

      const res = await POST(
        new Request("http://localhost:3000/api/auth/firebase", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.196" },
          body: JSON.stringify({
            idToken: token,
            mode: "signup",
            intent: "trial",
            deviceFingerprint: "device_fp_outage_503_1234",
          }),
        })
      );
      const json = await res.json();
      expect(res.status).toBe(503);
      expect(json.code).toBe("DEVICE_CHECK_UNAVAILABLE");
    } finally {
      errSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("[FE-P2-1] awaits pendingMetadataUpdate before generateLink so myco_has_password is never overwritten on legacy Google link", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      {
        iss: "https://securetoken.google.com/myco-test-proj",
        aud: "myco-test-proj",
        sub: "fb_uid_p21_race",
        iat: now - 5,
        auth_time: now - 5,
        exp: now + 3600,
        email: "legacy.pw.race@acme.dev",
        email_verified: true,
        firebase: { sign_in_provider: "google.com" },
      },
      keys.privateKey
    );

    const callOrder: string[] = [];
    let currentAppMeta: Record<string, unknown> = {
      myco_website_password_account: true,
    };
    let currentUserMeta: Record<string, unknown> = {
      full_name: "Legacy PW User",
    };

    const getUserById = vi.fn(async () => ({
      data: {
        user: {
          id: "usr_p21_race",
          email: "legacy.pw.race@acme.dev",
          app_metadata: { ...currentAppMeta },
          user_metadata: { ...currentUserMeta },
        },
      },
      error: null,
    }));
    const updateUserById = vi.fn(async (_id: string, attrs: { app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> }) => {
      await new Promise((r) => setTimeout(r, 20));
      callOrder.push("updateUserById");
      if (attrs.app_metadata) currentAppMeta = { ...attrs.app_metadata };
      if (attrs.user_metadata) currentUserMeta = { ...attrs.user_metadata };
      return {
        data: { user: { id: "usr_p21_race", email: "legacy.pw.race@acme.dev", app_metadata: currentAppMeta, user_metadata: currentUserMeta } },
        error: null,
      };
    });
    const generateLink = vi.fn(async () => {
      callOrder.push("generateLink");
      return {
        data: {
          properties: { hashed_token: "hash_p21_race" },
          user: {
            id: "usr_p21_race",
            email: "legacy.pw.race@acme.dev",
            app_metadata: { ...currentAppMeta },
            user_metadata: { ...currentUserMeta },
          },
        },
        error: null,
      };
    });
    const otpRpc = createStatefulOtpRpc();
    const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "find_website_customer_by_canonical_email") {
        return { data: [{ user_id: "usr_p21_race", email: "legacy.pw.race@acme.dev", full_name: "Legacy PW User" }], error: null };
      }
      if (fn === "find_website_auth_user_for_reset") {
        return {
          data: [{
            user_id: "usr_p21_race",
            auth_email: "legacy.pw.race@acme.dev",
            user_metadata: currentUserMeta,
            app_metadata: currentAppMeta,
          }],
          error: null,
        };
      }
      return otpRpc(fn, args);
    });
    const adminClient = {
      from: vi.fn(() => {
        const chain: any = {
          select: () => chain,
          ilike: () => chain,
          maybeSingle: async () => ({ data: { user_id: "usr_p21_race", email: "legacy.pw.race@acme.dev", full_name: "Legacy PW User" }, error: null }),
        };
        return chain;
      }),
      rpc,
      auth: { admin: { getUserById, updateUserById, generateLink } },
    };
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(adminClient as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: {
        verifyOtp: vi.fn().mockResolvedValue({
          data: { session: { access_token: "at_p21", refresh_token: "rt_p21" } },
          error: null,
        }),
      },
    } as never);

    const step1 = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.201" },
        body: JSON.stringify({ idToken: token, mode: "login", intent: "trial" }),
      })
    );
    const step1Json = await step1.json();
    expect(step1.status).toBe(200);
    expect(step1Json.requiresOtp).toBe(true);

    const res = await POST(
      new Request("http://localhost:3000/api/auth/firebase", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.201" },
        body: JSON.stringify({
          idToken: token,
          mode: "login",
          intent: "trial",
          otpCode: step1Json.devPreviewCode,
          otpChallengeToken: step1Json.challengeToken,
        }),
      })
    );
    expect(res.status).toBe(200);
    expect(callOrder[0]).toBe("updateUserById");
    expect(callOrder[callOrder.length - 1]).toBe("generateLink");
    expect(currentAppMeta.myco_has_password).toBe(true);
    expect(currentAppMeta.myco_contact_email).toBe("legacy.pw.race@acme.dev");

    const { findWebsiteAccountByEmail } = await import("@/lib/forgot-password");
    const resetCheck = await findWebsiteAccountByEmail(adminClient as never, "legacy.pw.race@acme.dev");
    expect(resetCheck).toEqual({
      found: true,
      socialOnly: false,
      userId: "usr_p21_race",
      contactEmail: "legacy.pw.race@acme.dev",
    });
  });
});
