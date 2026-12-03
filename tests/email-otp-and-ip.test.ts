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
      body: JSON.stringify({ email: "fresh@acme.com", deviceFingerprint: "device_fp_valid_acme_123456" }),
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
      body: JSON.stringify({ email: "developer@gmail.com", deviceFingerprint: "device_fp_valid_gmail_123456" }),
    });
    const gmailRes = await sendOtpPost(gmailReq);
    expect(gmailRes.status).toBe(200);
    expect(escapeSqlLikePattern("a_b%c\\d@acme.com")).toBe("a\\_b\\%c\\\\d@acme.com");

    // [P1-1 Regression] Missing or malformed deviceFingerprint must be rejected when device guard is enabled
    const missingFpReq = new Request("http://localhost:3000/api/auth/email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.48" },
      body: JSON.stringify({ email: "nofp@acme.com" }),
    });
    const missingFpRes = await sendOtpPost(missingFpReq);
    const missingFpJson = await missingFpRes.json();
    expect(missingFpRes.status).toBe(400);
    expect(missingFpJson.code).toBe("DEVICE_FINGERPRINT_REQUIRED");
  });

  it("blocks repeat trial signups from the same device hardware fingerprint while allowing shared office Wi-Fi across laptops", async () => {
    __resetDeviceMemoryForTests();
    const { admin } = createMockOtpAdmin("ready");
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as never);

    const fpAlice = "device_fp_alice_macbook_pro_123456";
    const fpBob = "device_fp_bob_thinkpad_x1_987654";

    const recRes = await recordWebsiteDeviceSignup({
      deviceFingerprint: fpAlice,
      email: "alice@office.io",
    });
    expect(recRes.recorded).toBe(true);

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

  it("reports paid upgrade email Resend HTTP and network failures accurately ([P2-1])", async () => {
    const { sendWebsitePaidUpgradeEmail } = await import("@/lib/customer-lifecycle-email");
    process.env.MYCO_ENABLE_PAID_EMAIL_IN_TEST = "true";
    process.env.RESEND_API_KEY = "re_test_key_123";
    process.env.RESEND_FROM_EMAIL = "Myco <billing@mycointelligence.com>";

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Invalid recipient" }), {
          status: 422,
          headers: { "content-type": "application/json" },
        })
      )
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "email_ok_1" }), { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);
    try {
      const httpFail = await sendWebsitePaidUpgradeEmail({
        recipientEmail: "buyer@acme.io",
        workspaceName: "Acme",
        period: "monthly",
        seats: 5,
        startedAt: "2026-12-01T00:00:00.000Z",
        expiresAt: "2026-12-31T00:00:00.000Z",
      });
      expect(httpFail.delivered).toBe("failed");
      expect(httpFail.error).toContain("Resend HTTP 422");

      const netFail = await sendWebsitePaidUpgradeEmail({
        recipientEmail: "buyer@acme.io",
        workspaceName: "Acme",
        period: "annual",
        seats: 10,
        startedAt: "2026-12-01T00:00:00.000Z",
        expiresAt: "2027-12-01T00:00:00.000Z",
      });
      expect(netFail.delivered).toBe("failed");
      expect(netFail.error).toContain("ECONNRESET");

      const okRes = await sendWebsitePaidUpgradeEmail({
        recipientEmail: "buyer@acme.io",
        workspaceName: "Acme",
        period: "annual",
        seats: 10,
        startedAt: "2026-12-01T00:00:00.000Z",
        expiresAt: "2027-12-01T00:00:00.000Z",
      });
      expect(okRes.delivered).toBe("resend");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("binds OTP challenges to their issued purpose and surfaces device-signup RPC write errors", async () => {
    const { admin } = createMockOtpAdmin("ready");
    const signupOtp = await createEmailOtpChallenge("purpose@acme.com", "203.0.113.71", {
      admin,
      purpose: "signup",
    });

    const wrongFlowLogin = await verifyEmailOtpChallenge({
      challengeToken: signupOtp.challengeToken,
      email: "purpose@acme.com",
      code: signupOtp.code,
      admin,
      expectedPurpose: "login",
    });
    expect(wrongFlowLogin.valid).toBe(false);

    const wrongFlowReset = await verifyEmailOtpChallenge({
      challengeToken: signupOtp.challengeToken,
      email: "purpose@acme.com",
      code: signupOtp.code,
      admin,
      expectedPurpose: "password_reset",
    });
    expect(wrongFlowReset.valid).toBe(false);

    // Original signup purpose still verifies cleanly because wrong-purpose rejection didn't burn attempts
    const validSignup = await verifyEmailOtpChallenge({
      challengeToken: signupOtp.challengeToken,
      email: "purpose@acme.com",
      code: signupOtp.code,
      admin,
      expectedPurpose: "signup",
    });
    expect(validSignup).toEqual({ valid: true, canonicalEmail: "purpose@acme.com" });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const brokenDeviceAdmin = {
        rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "write failed" } }),
      };
      const recordResult = await recordWebsiteDeviceSignup({
        admin: brokenDeviceAdmin as never,
        deviceFingerprint: "device_fp_rpc_err_123456",
        email: "purpose@acme.com",
      });
      expect(recordResult.recorded).toBe(false);
      expect(recordResult.error).toContain("write failed");
      expect(errorSpy).toHaveBeenCalled();

      // Failed RPC must not pollute in-memory device guard store
      const nextCheck = await checkWebsiteDeviceAllowance({
        deviceFingerprint: "device_fp_rpc_err_123456",
        email: "another@acme.com",
      });
      expect(nextCheck.allowed).toBe(true);
    } finally {
      errorSpy.mockRestore();
    }

    // Disabling MAX_WEBSITE_TRIAL_SIGNUPS_PER_DEVICE=0 allows recordWebsiteDeviceSignup without fingerprint
    const prevDeviceMax = process.env.MAX_WEBSITE_TRIAL_SIGNUPS_PER_DEVICE;
    process.env.MAX_WEBSITE_TRIAL_SIGNUPS_PER_DEVICE = "0";
    try {
      const disabledRecord = await recordWebsiteDeviceSignup({
        deviceFingerprint: "",
        email: "disabled-limit@acme.com",
      });
      expect(disabledRecord).toEqual({ recorded: true });
    } finally {
      if (prevDeviceMax === undefined) delete process.env.MAX_WEBSITE_TRIAL_SIGNUPS_PER_DEVICE;
      else process.env.MAX_WEBSITE_TRIAL_SIGNUPS_PER_DEVICE = prevDeviceMax;
    }
  });

  it("enforces atomic max_accounts limit inside register_website_device_signup and blocks concurrent signups ([P1-1])", async () => {
    __resetDeviceMemoryForTests();
    const seenByHash = new Map<string, Set<string>>();
    const atomicRpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
      const hash = String(args.device_fp_hash || "");
      const canonical = String(args.account_canonical_email || "");
      const maxAccounts = Math.max(Number(args.max_accounts ?? 1), 0);
      if (maxAccounts === 0) return { data: "allowed", error: null };
      if (!hash || !canonical) return { data: "invalid", error: null };
      const existing = seenByHash.get(hash) ?? new Set<string>();
      const otherCount = Array.from(existing).filter((e) => e !== canonical).length;

      if (fn === "website_device_signup_status") {
        return { data: existing.has(canonical) || otherCount < maxAccounts ? "allowed" : "blocked", error: null };
      }
      if (fn === "register_website_device_signup") {
        if (!existing.has(canonical) && otherCount >= maxAccounts) {
          return { data: "blocked", error: null };
        }
        existing.add(canonical);
        seenByHash.set(hash, existing);
        return { data: "allowed", error: null };
      }
      return { data: null, error: null };
    });

    const fpRace = "device_fp_atomic_race_123456";
    // Simulate two concurrent signups that both passed preflight website_device_signup_status simultaneously
    const [preA, preB] = await Promise.all([
      checkWebsiteDeviceAllowance({ admin: { rpc: atomicRpc }, deviceFingerprint: fpRace, email: "race-a@acme.io" }),
      checkWebsiteDeviceAllowance({ admin: { rpc: atomicRpc }, deviceFingerprint: fpRace, email: "race-b@acme.io" }),
    ]);
    expect(preA.allowed).toBe(true);
    expect(preB.allowed).toBe(true);

    const [recA, recB] = await Promise.all([
      recordWebsiteDeviceSignup({ admin: { rpc: atomicRpc }, deviceFingerprint: fpRace, email: "race-a@acme.io" }),
      recordWebsiteDeviceSignup({ admin: { rpc: atomicRpc }, deviceFingerprint: fpRace, email: "race-b@acme.io" }),
    ]);
    expect(recA).toEqual({ recorded: true });
    expect(recB.recorded).toBe(false);
    expect(recB.blocked).toBe(true);
    expect(atomicRpc).toHaveBeenCalledWith(
      "register_website_device_signup",
      expect.objectContaining({ max_accounts: 1 })
    );

    // Also verifies in-memory fallback rejects concurrent second signup when no admin RPC is present
    const fpMemRace = "device_fp_mem_race_123456";
    const [memA, memB] = await Promise.all([
      recordWebsiteDeviceSignup({ deviceFingerprint: fpMemRace, email: "mem-a@acme.io" }),
      recordWebsiteDeviceSignup({ deviceFingerprint: fpMemRace, email: "mem-b@acme.io" }),
    ]);
    expect(memA).toEqual({ recorded: true });
    expect(memB.recorded).toBe(false);
    expect(memB.blocked).toBe(true);
    __resetDeviceMemoryForTests();
  });

  it("fails closed when admin is unavailable and throttles signup OTP by canonicalEmail across rotating IPs", async () => {
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(null as never);
    const unavailableRes = await sendOtpPost(
      new Request("http://localhost:3000/api/auth/email-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.140" },
        body: JSON.stringify({ email: "noadmin@acme.com", deviceFingerprint: "device_fp_noadmin_123456" }),
      })
    );
    expect(unavailableRes.status).toBe(503);

    const { admin } = createMockOtpAdmin("ready");
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue(admin as never);
    for (let i = 0; i < 5; i++) {
      const okRes = await sendOtpPost(
        new Request("http://localhost:3000/api/auth/email-otp", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": `198.51.100.${150 + i}` },
          body: JSON.stringify({
            email: i % 2 === 0 ? "bombed.user@gmail.com" : "bombeduser+alias@gmail.com",
            deviceFingerprint: `device_fp_bomb_${i}_123456`,
          }),
        })
      );
      expect(okRes.status).toBe(200);
    }

    const throttledRes = await sendOtpPost(
      new Request("http://localhost:3000/api/auth/email-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.249" },
        body: JSON.stringify({ email: "bombeduser@gmail.com", deviceFingerprint: "device_fp_bomb_99_123456" }),
      })
    );
    expect(throttledRes.status).toBe(429);
  });

  it("[P2-2] checkWebsiteDeviceAllowance fails closed in production on RPC error, missing migration, unexpected data, or missing admin", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const fp = "device_fp_prod_fail_closed_123";
      const resNoAdmin = await checkWebsiteDeviceAllowance({ deviceFingerprint: fp, email: "p22-a@acme.io" });
      expect(resNoAdmin.allowed).toBe(false);
      expect(!resNoAdmin.allowed && resNoAdmin.unavailable).toBe(true);

      const resMissingMigration = await checkWebsiteDeviceAllowance({
        admin: { rpc: vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202", message: "function does not exist" } }) } as never,
        deviceFingerprint: fp,
        email: "p22-b@acme.io",
      });
      expect(resMissingMigration.allowed).toBe(false);
      expect(!resMissingMigration.allowed && resMissingMigration.unavailable).toBe(true);

      const resUnexpected = await checkWebsiteDeviceAllowance({
        admin: { rpc: vi.fn().mockResolvedValue({ data: null, error: null }) } as never,
        deviceFingerprint: fp,
        email: "p22-c@acme.io",
      });
      expect(resUnexpected.allowed).toBe(false);
      expect(!resUnexpected.allowed && resUnexpected.unavailable).toBe(true);

      vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
        rpc: vi.fn().mockImplementation(async (fn: string) => {
          if (fn === "website_direct_signup_status") return { data: "ready", error: null };
          if (fn === "website_device_signup_status") return { data: null, error: { message: "db outage" } };
          return { data: null, error: null };
        }),
      } as never);
      const otpOutageRes = await sendOtpPost(
        new Request("http://localhost:3000/api/auth/email-otp", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.250" },
          body: JSON.stringify({ email: "outage-check@acme.io", deviceFingerprint: fp }),
        })
      );
      const otpOutageJson = await otpOutageRes.json();
      expect(otpOutageRes.status).toBe(503);
      expect(otpOutageJson.code).toBe("DEVICE_CHECK_UNAVAILABLE");

      const resAllowed = await checkWebsiteDeviceAllowance({
        admin: { rpc: vi.fn().mockResolvedValue({ data: "allowed", error: null }) } as never,
        deviceFingerprint: fp,
        email: "p22-d@acme.io",
      });
      expect(resAllowed.allowed).toBe(true);

      // [FE-P3-2] recordWebsiteDeviceSignup must fail closed in production/Vercel when admin is null
      const recNoAdmin = await recordWebsiteDeviceSignup({ deviceFingerprint: fp, email: "p32@acme.io" });
      expect(recNoAdmin.recorded).toBe(false);

      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("VERCEL_ENV", "production");
      const recVercelNoAdmin = await recordWebsiteDeviceSignup({ deviceFingerprint: fp, email: "p32-v@acme.io" });
      expect(recVercelNoAdmin.recorded).toBe(false);

      // [FE-P4-3] email-otp returns structured 503 if admin.rpc throws instead of unhandled 500
      vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
        rpc: vi.fn().mockRejectedValue(new Error("ECONNRESET")),
      } as never);
      const thrownRes = await sendOtpPost(
        new Request("http://localhost:3000/api/auth/email-otp", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.251" },
          body: JSON.stringify({ email: "rpc-throw@acme.io", deviceFingerprint: fp }),
        })
      );
      expect(thrownRes.status).toBe(503);
    } finally {
      errSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});
