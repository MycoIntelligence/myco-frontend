import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, OPTIONS, POST } from "@/app/api/auth/signout/route";
import { GET as handoffGet } from "@/app/api/dashboard-handoff/route";
import {
  createSupabaseServerClient,
  createWebsiteSignupAdmin,
  getWebsiteCustomerSession,
} from "@/lib/supabase/server";

const mockCookieJar = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    getAll: () => Array.from(mockCookieJar.entries()).map(([name, value]) => ({ name, value })),
    delete: (name: string) => {
      mockCookieJar.delete(name);
    },
  })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createWebsiteSignupAdmin: vi.fn(() => null),
  getWebsiteCustomerSession: vi.fn(),
}));

describe("Website cross-origin signout route", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCookieJar.clear();
    mockCookieJar.set("sb-test-auth-token", "session_jwt");
    mockCookieJar.set("myco_login_otp", "challenge_tok");
    process.env.MYCO_DASHBOARD_URL = "http://localhost:3456";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("clears Supabase and OTP cookies and redirects GET /api/auth/signout to /?signed_out=1", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { signOut },
    } as never);

    const res = await GET(new Request("http://localhost:3000/api/auth/signout"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/?signed_out=1");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(false);
    expect(mockCookieJar.has("myco_login_otp")).toBe(false);

    mockCookieJar.set("sb-test-auth-token", "session_jwt");
    const loginRes = await GET(new Request("http://localhost:3000/api/auth/signout?next=login"));
    expect(loginRes.status).toBe(307);
    expect(loginRes.headers.get("location")).toBe("http://localhost:3000/login?intent=trial");
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(false);
  });

  it("sets strict CORS headers only for configured dashboard origins on POST/OPTIONS", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { signOut },
    } as never);

    const allowedPreflight = await OPTIONS(
      new Request("http://localhost:3000/api/auth/signout", {
        method: "OPTIONS",
        headers: { origin: "http://localhost:3456" },
      })
    );
    expect(allowedPreflight.status).toBe(204);
    expect(allowedPreflight.headers.get("access-control-allow-origin")).toBe("http://localhost:3456");
    expect(allowedPreflight.headers.get("access-control-allow-credentials")).toBe("true");

    const postRes = await POST(
      new Request("http://localhost:3000/api/auth/signout", {
        method: "POST",
        headers: { origin: "http://localhost:3456" },
      })
    );
    expect(postRes.status).toBe(200);
    expect(postRes.headers.get("access-control-allow-origin")).toBe("http://localhost:3456");
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(false);

    const evilRes = await POST(
      new Request("http://localhost:3000/api/auth/signout", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      })
    );
    expect(evilRes.status).toBe(403);
    expect(evilRes.headers.get("access-control-allow-origin")).toBeNull();

    // Disallowed origin / Referer / sandboxed null origin / cross-site POST must NOT clear cookies or call signOut
    mockCookieJar.set("sb-test-auth-token", "session_jwt");
    mockCookieJar.set("myco_login_otp", "challenge_tok");
    signOut.mockClear();

    const blockedOrigins: Record<string, string>[] = [
      { origin: "https://evil.example" },
      { origin: "null" },
      { referer: "https://evil.example/logout.html" },
      { "sec-fetch-site": "cross-site" },
    ];
    for (const headers of blockedOrigins) {
      const blockedRes = await POST(
        new Request("https://mycointelligence.com/api/auth/signout", {
          method: "POST",
          headers,
        })
      );
      expect(blockedRes.status).toBe(403);
      expect(mockCookieJar.has("sb-test-auth-token")).toBe(true);
      expect(mockCookieJar.has("myco_login_otp")).toBe(true);
      expect(signOut).not.toHaveBeenCalled();
    }

    // Cross-site subresource GET (e.g. <img> CSRF) must be blocked without clearing cookies
    mockCookieJar.set("sb-test-auth-token", "session_jwt");
    signOut.mockClear();
    const imgCsrfRes = await GET(
      new Request("https://mycointelligence.com/api/auth/signout", {
        headers: { "sec-fetch-site": "cross-site", "sec-fetch-dest": "image" },
      })
    );
    expect(imgCsrfRes.status).toBe(403);
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(true);
    expect(signOut).not.toHaveBeenCalled();

    // Same-origin POST succeeds cleanly
    const sameOriginRes = await POST(
      new Request("https://mycointelligence.com/api/auth/signout", {
        method: "POST",
        headers: { origin: "https://mycointelligence.com" },
      })
    );
    expect(sameOriginRes.status).toBe(200);
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(false);
    expect(mockCookieJar.has("myco_login_otp")).toBe(false);
  });

  it("clears stale sb-* cookies in /api/dashboard-handoff and returns to /login?intent=trial when auth user was deleted", async () => {
    process.env.MYCO_DASHBOARD_URL = "https://app.mycointelligence.com";
    mockCookieJar.set("sb-stale-auth-token", "deleted_user_jwt");
    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: { id: "deleted_usr_1", email: "gone@acme.com" },
      supabase: {} as never,
      accessToken: "deleted_user_jwt",
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      auth: {
        admin: {
          getUserById: vi.fn().mockResolvedValue({
            data: { user: null },
            error: { message: "User not found" },
          }),
        },
      },
    } as never);

    const res = await handoffGet(new Request("https://myco-frontend.vercel.app/api/dashboard-handoff"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://myco-frontend.vercel.app/login?intent=trial");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mockCookieJar.has("sb-stale-auth-token")).toBe(false);
  });

  it("returns 503 with no-store and preserves sb-* cookies on transient getUserById failure in /api/dashboard-handoff", async () => {
    process.env.MYCO_DASHBOARD_URL = "https://app.mycointelligence.com";
    mockCookieJar.set("sb-valid-auth-token", "valid_jwt");
    vi.mocked(getWebsiteCustomerSession).mockResolvedValue({
      user: { id: "usr_transient_1", email: "ok@acme.com" },
      supabase: {} as never,
      accessToken: "valid_jwt",
    });
    vi.mocked(createWebsiteSignupAdmin).mockReturnValue({
      auth: {
        admin: {
          getUserById: vi.fn().mockResolvedValue({
            data: { user: null },
            error: { message: "upstream timeout", status: 502 },
          }),
        },
      },
    } as never);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await handoffGet(new Request("https://myco-frontend.vercel.app/api/dashboard-handoff"));
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(mockCookieJar.has("sb-valid-auth-token")).toBe(true);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
