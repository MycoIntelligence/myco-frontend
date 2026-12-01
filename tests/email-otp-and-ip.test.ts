import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allowRequest, extractRequestIp } from "@/lib/request-security";
import { canonicalizeEmail, escapeSqlLikePattern, isDisposableEmail } from "@/lib/email-policy";
import { createEmailOtpChallenge, verifyEmailOtpChallenge } from "@/lib/email-otp";
import { POST as sendOtpPost } from "@/app/api/auth/email-otp/route";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({
  createWebsiteSignupAdmin: vi.fn(),
  createSupabaseServerClient: vi.fn(),
  getWebsiteCustomerSession: vi.fn(),
}));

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

  it("issues and verifies signed 6-digit email OTP challenges cleanly", () => {
    const { code, challengeToken } = createEmailOtpChallenge("eng@acme.com", "203.0.113.5");
    expect(code).toMatch(/^\d{6}$/);

    const badCode = verifyEmailOtpChallenge({ challengeToken, email: "eng@acme.com", code: "000000" });
    expect(badCode.valid).toBe(false);

    const wrongEmail = verifyEmailOtpChallenge({ challengeToken, email: "other@acme.com", code });
    expect(wrongEmail.valid).toBe(false);

    const aliasMismatch = verifyEmailOtpChallenge({ challengeToken, email: "eng+alias@acme.com", code });
    expect(aliasMismatch.valid).toBe(false);

    const valid = verifyEmailOtpChallenge({ challengeToken, email: "eng@acme.com", code });
    expect(valid).toEqual({ valid: true, canonicalEmail: "eng@acme.com" });

    // Replaying an already-consumed challenge must be rejected
    const replay = verifyEmailOtpChallenge({ challengeToken, email: "eng@acme.com", code });
    expect(replay.valid).toBe(false);

    // 5 failed attempts permanently lock out the challenge token
    const locked = createEmailOtpChallenge("lock@acme.com", "203.0.113.9");
    for (let i = 0; i < 5; i++) {
      const fail = verifyEmailOtpChallenge({ challengeToken: locked.challengeToken, email: "lock@acme.com", code: "000000" });
      expect(fail.valid).toBe(false);
    }
    const afterLock = verifyEmailOtpChallenge({ challengeToken: locked.challengeToken, email: "lock@acme.com", code: locked.code });
    expect(afterLock.valid).toBe(false);
  });

  it("rejects disposable domains and duplicate canonical emails on POST /api/auth/email-otp", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: "exists", error: null });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({ rpc } as never);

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

    rpc.mockResolvedValue({ data: "ready", error: null });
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

    const gmailReq = new Request("http://localhost:3000/api/auth/email-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.47" },
      body: JSON.stringify({ email: "developer@gmail.com" }),
    });
    const gmailRes = await sendOtpPost(gmailReq);
    expect(gmailRes.status).toBe(200);
    expect(escapeSqlLikePattern("a_b%c\\d@acme.com")).toBe("a\\_b\\%c\\\\d@acme.com");
  });
});
