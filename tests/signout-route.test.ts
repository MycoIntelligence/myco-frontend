import * as fs from "node:fs";
import * as path from "node:path";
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

    const res = await GET(new Request("http://localhost:3000/api/auth/signout", {headers: {"sec-fetch-site": "same-origin"}}));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/?signed_out=1");
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(false);
    expect(mockCookieJar.has("myco_login_otp")).toBe(false);

    mockCookieJar.set("sb-test-auth-token", "session_jwt");
    const loginRes = await GET(new Request("http://localhost:3000/api/auth/signout?next=login", {headers: {referer: "http://localhost:3000/account"}}));
    expect(loginRes.status).toBe(307);
    expect(loginRes.headers.get("location")).toBe("http://localhost:3000/login?intent=trial");
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(false);
  });

  it.each([
    {"sec-fetch-site": "cross-site", "sec-fetch-dest": "document"},
    {"sec-fetch-site": "cross-site", "sec-fetch-dest": "image"},
    {"sec-fetch-site": "cross-site"},
    {"sec-fetch-site": "cross-site", referer: "https://mycointelligence.com/account"},
    {referer: "https://evil.example/logout"},
    {origin: "null"},
    {"sec-fetch-site": "none"},
    {},
  ])("rejects untrusted GET signout without touching the session: %j", async (headers) => {
    const signOut = vi.fn().mockResolvedValue({error: null});
    vi.mocked(createSupabaseServerClient).mockResolvedValue({auth: {signOut}} as never);
    const res = await GET(new Request("https://mycointelligence.com/api/auth/signout?next=login", {
      headers: headers as Record<string, string>,
    }));
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(mockCookieJar.get("sb-test-auth-token")).toBe("session_jwt");
    expect(mockCookieJar.get("myco_login_otp")).toBe("challenge_tok");
    expect(createSupabaseServerClient).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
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

    // Cross-site subresource & untrusted cross-site document GET must be blocked without clearing cookies
    mockCookieJar.set("sb-test-auth-token", "session_jwt");
    signOut.mockClear();
    const imgCsrfRes = await GET(
      new Request("https://mycointelligence.com/api/auth/signout", {
        headers: { "sec-fetch-site": "cross-site", "sec-fetch-dest": "image" },
      })
    );
    expect(imgCsrfRes.status).toBe(403);
    const evilNavCsrfRes = await GET(
      new Request("https://mycointelligence.com/api/auth/signout", {
        headers: { "sec-fetch-site": "cross-site", "sec-fetch-dest": "document", referer: "https://evil.example/" },
      })
    );
    expect(evilNavCsrfRes.status).toBe(403);
    const noRefCrossSiteNavRes = await GET(
      new Request("https://mycointelligence.com/api/auth/signout", {
        headers: { "sec-fetch-site": "cross-site", "sec-fetch-dest": "document" },
      })
    );
    expect(noRefCrossSiteNavRes.status).toBe(403);
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(true);
    expect(signOut).not.toHaveBeenCalled();

    // Cross-site document GET with foreign or trusted referer is also blocked by 8172fff (use CORS POST instead)
    const crossSiteDocNavRes = await GET(
      new Request("http://localhost:3000/api/auth/signout", {
        headers: { "sec-fetch-site": "cross-site", "sec-fetch-dest": "document", referer: "http://localhost:3456/" },
      })
    );
    expect(crossSiteDocNavRes.status).toBe(403);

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

  it("clears stale sb-* cookies in /api/dashboard-handoff and redirects to Dashboard when configured (or /login?intent=trial otherwise) when auth user was deleted", async () => {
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
    expect(res.headers.get("location")).toBe("https://app.mycointelligence.com/");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(mockCookieJar.has("sb-stale-auth-token")).toBe(false);
  });

  it("requires a validated website session before attempting dashboard handoff", async () => {
    process.env.MYCO_DASHBOARD_URL = "https://app.mycointelligence.com";
    vi.mocked(getWebsiteCustomerSession).mockResolvedValue(null);
    const res = await handoffGet(new Request("https://myco-frontend.vercel.app/api/dashboard-handoff"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://app.mycointelligence.com/");
    expect(createWebsiteSignupAdmin).not.toHaveBeenCalled();
  });

  it.each(["returned error", "thrown error"])("continues dashboard handoff with the validated token on transient lookup failure: %s", async (failure) => {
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
          getUserById: failure === "thrown error"
            ? vi.fn().mockRejectedValue(new Error("upstream timeout"))
            : vi.fn().mockResolvedValue({data: {user: null}, error: {message: "upstream timeout", status: 502}}),
        },
      },
    } as never);

    const errorSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const res = await handoffGet(new Request("https://myco-frontend.vercel.app/api/dashboard-handoff"));
      expect(res.status).toBe(307);
      expect(res.headers.get("location")).toBe("https://app.mycointelligence.com/?source=website#sso_token=valid_jwt");
      expect(errorSpy).toHaveBeenCalledOnce();
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(mockCookieJar.has("sb-valid-auth-token")).toBe(true);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("[P3-1] honors CONTROL_PLANE_URL / MYCO_CONTROL_PLANE_URL and normalizes Origin via parseOrigin in CORS", async () => {
    delete process.env.MYCO_DASHBOARD_URL;
    delete process.env.NEXT_PUBLIC_MYCO_DASHBOARD_URL;
    process.env.CONTROL_PLANE_URL = "https://panel.myco.example/portal";
    process.env.MYCO_CONTROL_PLANE_URL = "https://cp.myco.example:8443/app";

    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { signOut: vi.fn().mockResolvedValue({ error: null }) },
    } as never);

    const optRes = await OPTIONS(
      new Request("https://www.myco.example/api/auth/signout", {
        method: "OPTIONS",
        headers: { origin: "HTTPS://PANEL.MYCO.EXAMPLE:443" },
      })
    );
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get("access-control-allow-origin")).toBe("https://panel.myco.example");

    const postRes = await POST(
      new Request("https://www.myco.example/api/auth/signout", {
        method: "POST",
        headers: { origin: "https://cp.myco.example:8443" },
      })
    );
    expect(postRes.status).toBe(200);
    expect(postRes.headers.get("access-control-allow-origin")).toBe("https://cp.myco.example:8443");

    const evilRes = await POST(
      new Request("https://www.myco.example/api/auth/signout", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      })
    );
    expect(evilRes.status).toBe(403);
    expect(evilRes.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("[P3-2] passes legalPage prop on Privacy/Terms header & footer and validates /api/v1/demo/analyze payloads", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const homeSections = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/home-sections.tsx"), "utf8");
    const privacy = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/privacy.tsx"), "utf8");
    const terms = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/terms.tsx"), "utf8");
    const accountFrame = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/account-frame.tsx"), "utf8");

    expect(homeSections).toContain("legalPage?:boolean");
    expect(homeSections).toContain('aria-current={pricing ? \'page\' : undefined}');
    expect(homeSections).toContain('alt="" />Myco</Link>');
    expect(accountFrame).toContain('alt="" />Myco');
    expect(privacy).toContain("<SiteHeader legalPage/>");
    expect(privacy).toContain('<SiteFooter legalPage="privacy"/>');
    expect(terms).toContain("<SiteHeader legalPage/>");
    expect(terms).toContain('<SiteFooter legalPage="terms"/>');

    const { POST: demoAnalyzePost } = await import("@/app/api/v1/demo/analyze/route");
    const { NextRequest } = await import("next/server");
    const badRes = await demoAnalyzePost(
      new NextRequest("http://localhost:3000/api/v1/demo/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.21" },
        body: "{bad-json",
      })
    );
    expect(badRes.status).toBe(400);

    const arrRes = await demoAnalyzePost(
      new NextRequest("http://localhost:3000/api/v1/demo/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.21" },
        body: "[]",
      })
    );
    expect(arrRes.status).toBe(400);

    const primRes = await demoAnalyzePost(
      new NextRequest("http://localhost:3000/api/v1/demo/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.21" },
        body: JSON.stringify("x"),
      })
    );
    expect(primRes.status).toBe(400);

    const oversizedRes = await demoAnalyzePost(
      new NextRequest("http://localhost:3000/api/v1/demo/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.21" },
        body: JSON.stringify({ code: "a".repeat(70 * 1024) }),
      })
    );
    expect(oversizedRes.status).toBe(413);

    const emptyRes = await demoAnalyzePost(
      new NextRequest("http://localhost:3000/api/v1/demo/analyze", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.21" },
      })
    );
    expect(emptyRes.status).toBe(200);

    const okRes = await demoAnalyzePost(
      new NextRequest("http://localhost:3000/api/v1/demo/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.21" },
        body: JSON.stringify({ code: "const x = 1;" }),
      })
    );
    expect(okRes.status).toBe(200);
  });

  it("[FE-P3-1] deletes extra OTP and derived sb-<ref> cookies even when cookieStore.getAll() is empty on cross-site POST signout", async () => {
    vi.stubEnv("SUPABASE_URL", "https://projrefxyz.supabase.co");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
    const deletedNames: string[] = [];
    const { cookies } = await import("next/headers");
    vi.mocked(cookies).mockResolvedValueOnce({
      getAll: () => [],
      delete: (name: string) => {
        deletedNames.push(name);
      },
    } as never);
    vi.mocked(createSupabaseServerClient).mockResolvedValue(null);

    const res = await POST(
      new Request("https://www.myco.example/api/auth/signout", {
        method: "POST",
        headers: { origin: "https://www.myco.example" },
      })
    );
    expect(res.status).toBe(200);
    expect(deletedNames).toContain("myco_login_otp");
    expect(deletedNames).toContain("myco_email_otp");
    expect(deletedNames).toContain("myco_reset_otp");
    expect(deletedNames).toContain("myco_workspace_active");
    expect(deletedNames).toContain("sb-projrefxyz-auth-token");
    expect(deletedNames).toContain("sb-projrefxyz-auth-token.0");
  });

  it("clears myco_workspace_active cookie and parent-domain Set-Cookie header on signout", async () => {
    mockCookieJar.set("myco_workspace_active", "1");
    vi.mocked(createSupabaseServerClient).mockResolvedValue(null);

    const res = await POST(
      new Request("https://www.mycointelligence.com/api/auth/signout", {
        method: "POST",
        headers: { origin: "https://www.mycointelligence.com" },
      })
    );
    expect(res.status).toBe(200);
    expect(mockCookieJar.has("myco_workspace_active")).toBe(false);
    const setCookieHeader = res.headers.get("set-cookie") || "";
    expect(setCookieHeader).toContain("myco_workspace_active=;");
    expect(setCookieHeader).toContain("Domain=.mycointelligence.com");
  });

  it("[PRIVACY-WEBSITE] website Privacy Policy contains logical website/account disclosures, 18+ minimum age, and required header/footer props", () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/privacy.tsx"), "utf8");
    expect(src).toContain("<SiteHeader legalPage/>");
    expect(src).toContain('<SiteFooter legalPage="privacy"/>');
    expect(src).toContain("SPARKBRIDGE CONSULTANCY LLP");
    expect(src).toContain("grege@mycointelligence.com");
    expect(src).not.toContain("Mumbai, India");
    expect(src).toContain("Data Controller (Website &amp; Accounts)");
    expect(src).toContain("Account &amp; Identity");
    expect(src).toContain("Website &amp; Technical Usage");
    expect(src).toContain("Cookies &amp; Third-Party Service Providers");
    expect(src).toContain("Your Privacy Rights");
    expect(src).toContain("18 years of age (18+)");
    expect(src).toContain("public company name and logo");
    expect(src).not.toContain("Effective Date:");
    expect(src).not.toContain("Last Updated:");
    expect(src).not.toContain("[APPLICABLE MINIMUM AGE]");
    expect(src).not.toContain("Proposed policy, subject to confirmation");

    const termsSrc = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/terms.tsx"), "utf8");
    expect(termsSrc).toContain("Customer Logos &amp; Marketing Reference");
    expect(termsSrc).toContain("public company name, trademark, and logo");
  });

  it("[FIX-MODE] rejects headerless POST signout and clears MYCO_COOKIE_DOMAIN / x-forwarded-host cookies", async () => {
    mockCookieJar.set("sb-test-auth-token", "session_jwt");
    vi.mocked(createSupabaseServerClient).mockResolvedValue(null);

    const noHeadersPost = await POST(
      new Request("https://www.mycointelligence.com/api/auth/signout", {
        method: "POST",
      })
    );
    expect(noHeadersPost.status).toBe(403);
    expect(mockCookieJar.has("sb-test-auth-token")).toBe(true);

    const nonePost = await POST(
      new Request("https://www.mycointelligence.com/api/auth/signout", {
        method: "POST",
        headers: { "sec-fetch-site": "none" },
      })
    );
    expect(nonePost.status).toBe(403);

    process.env.MYCO_COOKIE_DOMAIN = ".custom-myco.example";
    const fwdPost = await POST(
      new Request("https://internal-next.local/api/auth/signout", {
        method: "POST",
        headers: {
          "sec-fetch-site": "same-origin",
          "x-forwarded-host": "www.mycointelligence.com",
        },
      })
    );
    expect(fwdPost.status).toBe(200);
    const sc = fwdPost.headers.get("set-cookie") || "";
    expect(sc).toContain("Domain=.custom-myco.example");
    expect(sc).toContain("Domain=.mycointelligence.com");
  });
});
