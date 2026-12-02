import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allowRequest, extractRequestIp } from "@/lib/request-security";
import { canonicalizeEmail, escapeSqlLikePattern, isDisposableEmail } from "@/lib/email-policy";
import {
  OtpDeliveryError,
  createEmailOtpChallenge,
  verifyEmailOtpChallenge,
  type SupabaseOtpAdminClient,
} from "@/lib/email-otp";
import { POST as sendOtpPost } from "@/app/api/auth/email-otp/route";
import {
  __resetBrowserDeviceFingerprintCacheForTests,
  getBrowserDeviceFingerprint,
} from "@/lib/device-fingerprint";
import {
  __resetDeviceMemoryForTests,
  checkWebsiteDeviceAllowance,
  recordWebsiteDeviceSignup,
} from "@/lib/device-guard";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({
  createWebsiteSignupAdmin: vi.fn(),
  createSupabaseServerClient: vi.fn(),
  getWebsiteCustomerSession: vi.fn(),
}));

function createMockOtpAdmin(signupStatus: "ready" | "exists" = "ready"): {
  admin: SupabaseOtpAdminClient & { rpc: ReturnType<typeof vi.fn> };
  setSignupStatus: (next: "ready" | "exists") => void;
} {
  let currentSignupStatus = signupStatus;
  const rows = new Map<string, { attempts: number; consumed: boolean; expiresAtMs: number }>();

  const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
    if (fn === "website_direct_signup_status") {
      return { data: currentSignupStatus, error: null };
    }
    if (fn === "register_website_email_otp_challenge") {
      const id = String(args.challenge_id || "");
      const expiresAtMs = Date.parse(String(args.expires_at_ts || ""));
      if (!rows.has(id)) {
        rows.set(id, { attempts: 0, consumed: false, expiresAtMs });
      }
      return { data: null, error: null };
    }
    if (fn === "consume_website_email_otp_attempt") {
      const id = String(args.challenge_id || "");
      const isMatch = Boolean(args.is_match);
      const maxAttempts = Number(args.max_attempts ?? 5);
      const row = rows.get(id);
      if (!row) return { data: "missing", error: null };
      if (row.expiresAtMs <= Date.now()) return { data: "expired", error: null };
      if (row.consumed) return { data: "consumed", error: null };
      if (row.attempts >= maxAttempts) return { data: "locked", error: null };
      if (isMatch) {
        row.consumed = true;
        return { data: "verified", error: null };
      }
      row.attempts += 1;
      return { data: "invalid", error: null };
    }
    return { data: null, error: { message: `Unexpected RPC: ${fn}` } };
  });

  return {
    admin: { rpc },
    setSignupStatus: (next) => {
      currentSignupStatus = next;
    },
  };
}

describe("Website IP protection, email policy & OTP verification", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.WEBSITE_OTP_SECRET = "test-website-otp-secret-123";
  });

  afterEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
  });

  it("extracts client IP from proxy headers and isolates per-IP rate limits", () => {
    const reqA = new Request("https://example.com", {
      headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.1" },
    });
    const reqB = new Request("https://example.com", {
      headers: { "x-real-ip": "198.51.100.2" },
    });
    expect(extractRequestIp(reqA)).toBe("198.51.100.1");
    expect(extractRequestIp(reqB)).toBe("198.51.100.2");

    expect(allowRequest("test-ip-bucket", 2, "198.51.100.1")).toBe(true);
    expect(allowRequest("test-ip-bucket", 2, "198.51.100.1")).toBe(true);
    expect(allowRequest("test-ip-bucket", 2, "198.51.100.1")).toBe(false);
    // Another client IP is unaffected
    expect(allowRequest("test-ip-bucket", 2, "198.51.100.2")).toBe(true);
  });

  it("ignores spoofable proxy headers in production when no trusted proxy is configured", () => {
    vi.stubEnv("NODE_ENV", "production");
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.TRUST_PROXY;

    const spoofReq = new Request("https://example.com", {
      headers: {
        "x-real-ip": "198.51.100.55",
        "x-vercel-forwarded-for": "198.51.100.56",
        "cf-connecting-ip": "198.51.100.57",
        "x-forwarded-for": "198.51.100.58",
      },
    });
    expect(extractRequestIp(spoofReq)).toBe("unknown");

    vi.stubEnv("VERCEL", "1");
    const cfOnlyReq = new Request("https://example.com", {
      headers: {
        "cf-connecting-ip": "198.51.100.99",
        "x-forwarded-for": "198.51.100.88",
      },
    });
    expect(extractRequestIp(cfOnlyReq)).toBe("unknown");

    const vercelEdgeReq = new Request("https://example.com", {
      headers: {
        "cf-connecting-ip": "198.51.100.99",
        "x-vercel-forwarded-for": "203.0.113.10",
      },
    });
    expect(extractRequestIp(vercelEdgeReq)).toBe("203.0.113.10");
    vi.unstubAllEnvs();
  });

  it("canonicalizes +aliases and blocks disposable email domains", () => {
    expect(canonicalizeEmail("Alice+pilot2@Acme.com")).toBe("alice@acme.com");
    expect(canonicalizeEmail("J.Doe+test@gmail.com")).toBe("jdoe@gmail.com");
    expect(isDisposableEmail("tester@mailinator.com")).toBe(true);
    expect(isDisposableEmail("tester@sub.yopmail.com")).toBe(true);
    expect(isDisposableEmail("engineer@stripe.com")).toBe(false);
  });

  it("issues and verifies signed 6-digit email OTP challenges durably across store instances", async () => {
    const { admin } = createMockOtpAdmin();
    const { code, challengeToken } = await createEmailOtpChallenge("eng@acme.com", "203.0.113.5", { admin });
    expect(code).toMatch(/^\d{6}$/);

    const badCode = await verifyEmailOtpChallenge({ challengeToken, email: "eng@acme.com", code: "000000", admin });
    expect(badCode.valid).toBe(false);

    const wrongEmail = await verifyEmailOtpChallenge({ challengeToken, email: "other@acme.com", code, admin });
    expect(wrongEmail.valid).toBe(false);

    const aliasMismatch = await verifyEmailOtpChallenge({ challengeToken, email: "eng+alias@acme.com", code, admin });
    expect(aliasMismatch.valid).toBe(false);

    const valid = await verifyEmailOtpChallenge({ challengeToken, email: "eng@acme.com", code, admin });
    expect(valid).toEqual({ valid: true, canonicalEmail: "eng@acme.com" });

    // Replaying an already-consumed challenge must be rejected across any instance sharing the durable store
    const replay = await verifyEmailOtpChallenge({ challengeToken, email: "eng@acme.com", code, admin });
    expect(replay.valid).toBe(false);

    // 5 failed attempts permanently lock out the challenge token in the durable store
    const locked = await createEmailOtpChallenge("lock@acme.com", "203.0.113.9", { admin });
    for (let i = 0; i < 5; i++) {
      const fail = await verifyEmailOtpChallenge({
        challengeToken: locked.challengeToken,
        email: "lock@acme.com",
        code: "000000",
        admin,
      });
      expect(fail.valid).toBe(false);
    }
    const afterLock = await verifyEmailOtpChallenge({
      challengeToken: locked.challengeToken,
      email: "lock@acme.com",
      code: locked.code,
      admin,
    });
    expect(afterLock.valid).toBe(false);

    // Fails closed if durable store is unavailable or returns an error
    await expect(createEmailOtpChallenge("fail@acme.com", "203.0.113.10", { admin: null })).rejects.toBeInstanceOf(
      OtpDeliveryError
    );
    const missingStoreVerify = await verifyEmailOtpChallenge({
      challengeToken: locked.challengeToken,
      email: "lock@acme.com",
      code: locked.code,
      admin: null,
    });
    expect(missingStoreVerify.valid).toBe(false);

    const brokenAdmin: SupabaseOtpAdminClient = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "db offline" } }),
    };
    const dbErrorVerify = await verifyEmailOtpChallenge({
      challengeToken: locked.challengeToken,
      email: "lock@acme.com",
      code: locked.code,
      admin: brokenAdmin,
    });
    expect(dbErrorVerify.valid).toBe(false);
  });

  it("rejects disposable domains and duplicate canonical emails on POST /api/auth/email-otp", async () => {
    const { admin, setSignupStatus } = createMockOtpAdmin("exists");
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as never);

    const dispReq = new Request("http://localhost:3000/api/auth/email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.44" },
      body: JSON.stringify({ email: "bot@tempmail.com" }),
    });
    const dispRes = await sendOtpPost(dispReq);
    expect(dispRes.status).toBe(400);

    const dupReq = new Request("http://localhost:3000/api/auth/email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.45" },
      body: JSON.stringify({ email: "dev+extra@acme.com" }),
    });
    const dupRes = await sendOtpPost(dupReq);
    expect(dupRes.status).toBe(409);

    setSignupStatus("ready");
    const okReq = new Request("http://localhost:3000/api/auth/email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.46" },
      body: JSON.stringify({ email: "fresh@acme.com" }),
    });
    const okRes = await sendOtpPost(okReq);
    const okJson = await okRes.json();
    expect(okRes.status).toBe(200);
    expect(okJson.ok).toBe(true);
    expect(okJson.challengeToken).toBeTruthy();
    expect(okJson.devPreviewCode).toMatch(/^\d{6}$/);
    expect(admin.rpc).toHaveBeenCalledWith(
      "register_website_email_otp_challenge",
      expect.objectContaining({ contact_email: "fresh@acme.com" })
    );

    const gmailReq = new Request("http://localhost:3000/api/auth/email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.47" },
      body: JSON.stringify({ email: "developer@gmail.com" }),
    });
    const gmailRes = await sendOtpPost(gmailReq);
    expect(gmailRes.status).toBe(200);
    expect(escapeSqlLikePattern("a_b%c\\d@acme.com")).toBe("a\\_b\\%c\\\\d@acme.com");
  });

  it("blocks repeat trial signups from the same device hardware fingerprint while allowing shared office Wi-Fi across laptops", async () => {
    __resetDeviceMemoryForTests();
    const { admin } = createMockOtpAdmin("ready");
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as never);

    const fpAlice = "device_fp_alice_macbook_pro_123456";
    const fpBob = "device_fp_bob_thinkpad_x1_987654";

    await recordWebsiteDeviceSignup({
      admin,
      deviceFingerprint: fpAlice,
      email: "alice@office.io",
    });

    // Teammate Bob on the same office IP with a different device fingerprint must succeed
    const bobOtpReq = new Request("http://localhost:3000/api/auth/email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.99" },
      body: JSON.stringify({ email: "bob@office.io", deviceFingerprint: fpBob }),
    });
    const bobOtpRes = await sendOtpPost(bobOtpReq);
    expect(bobOtpRes.status).toBe(200);

    // Same device trying to spin up a second free account with a burner email gets blocked
    const burnerOtpReq = new Request("http://localhost:3000/api/auth/email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.88" },
      body: JSON.stringify({ email: "burner@gmail.com", deviceFingerprint: fpAlice }),
    });
    const burnerOtpRes = await sendOtpPost(burnerOtpReq);
    const burnerJson = await burnerOtpRes.json();
    expect(burnerOtpRes.status).toBe(409);
    expect(burnerJson.code).toBe("DEVICE_TRIAL_ALREADY_USED");

    // Same canonical email on the registered device remains allowed
    const sameUserCheck = await checkWebsiteDeviceAllowance({
      admin,
      deviceFingerprint: fpAlice,
      email: "alice+alias@office.io",
    });
    expect(sameUserCheck.allowed).toBe(true);

    // Clear fingerprint cache (simulating Incognito / fresh cookie wipe) and verify same hardware signals produce identical digest
    vi.stubGlobal("window", { devicePixelRatio: 2, crypto: globalThis.crypto });
    vi.stubGlobal("document", {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    });
    vi.stubGlobal("navigator", { hardwareConcurrency: 8, deviceMemory: 16, platform: "MacIntel", maxTouchPoints: 0 });
    vi.stubGlobal("screen", { width: 1512, height: 982, colorDepth: 30 });
    __resetBrowserDeviceFingerprintCacheForTests();
    const fpRun1 = await getBrowserDeviceFingerprint();
    __resetBrowserDeviceFingerprintCacheForTests();
    const fpRun2 = await getBrowserDeviceFingerprint();
    expect(fpRun1).toMatch(/^[a-z0-9_-]{16,128}$/);
    expect(fpRun2).toBe(fpRun1);
    vi.unstubAllGlobals();

    __resetDeviceMemoryForTests();
  });
});
