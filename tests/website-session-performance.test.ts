import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const cookiesMock = vi.fn();
const createServerClientMock = vi.fn();
const createContextClientMock = vi.fn();
const createAdminClientMock = vi.fn();

vi.mock("next/headers", () => ({
  cookies: cookiesMock,
}));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn() })),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

vi.mock("@supabase/server/core", () => ({
  createAdminClient: createAdminClientMock,
  createContextClient: createContextClientMock,
}));

describe("website session fast paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
    delete process.env.MYCO_DASHBOARD_URL;
    delete process.env.NEXT_PUBLIC_MYCO_DASHBOARD_URL;
    delete process.env.CONTROL_PLANE_URL;
    delete process.env.MYCO_CONTROL_PLANE_URL;
  });

  it("short-circuits getWebsiteCustomerSession when no sb- auth cookie exists", async () => {
    cookiesMock.mockResolvedValue({ getAll: () => [{ name: "theme", value: "dark" }] });

    const { getWebsiteCustomerSession } = await import("@/lib/supabase/server");
    const result = await getWebsiteCustomerSession({ readOnly: true });

    expect(result).toBeNull();
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("verifies JWT via getClaims without calling getUser and serves /api/website-session without DB query when name is in metadata", async () => {
    cookiesMock.mockResolvedValue({ getAll: () => [{ name: "sb-proj-auth-token", value: "tok" }] });
    const getUserMock = vi.fn();
    createServerClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "jwt-123" } } }),
        getClaims: vi.fn().mockResolvedValue({
          data: {
            claims: {
              sub: "user-123",
              email: "ada@example.com",
              user_metadata: { full_name: "Ada Lovelace" },
              app_metadata: {},
            },
          },
          error: null,
        }),
        getUser: getUserMock,
      },
    });
    const fromMock = vi.fn();
    createContextClientMock.mockReturnValue({ from: fromMock });

    const { GET } = await import("@/app/api/website-session/route");
    const response = await GET();
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      profile: { id: "user-123", name: "Ada Lovelace", onboarded: false },
      workspaceActive: false,
      dashboardUrl: null,
    });
    expect(getUserMock).not.toHaveBeenCalled();
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("reports onboarded: true only when dashboard confirms the user completed onboarding", async () => {
    process.env.MYCO_DASHBOARD_URL = "https://dashboard.example.com";
    cookiesMock.mockResolvedValue({ getAll: () => [{ name: "sb-proj-auth-token", value: "tok" }] });
    createServerClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "jwt-123" } } }),
        getClaims: vi.fn().mockResolvedValue({
          data: {
            claims: {
              sub: "user-123",
              email: "ada@example.com",
              user_metadata: { full_name: "Ada Lovelace" },
              app_metadata: {},
            },
          },
          error: null,
        }),
        getUser: vi.fn(),
      },
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ onboarded: true, customerId: "cust_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const { GET } = await import("@/app/api/website-session/route");
    const response = await GET();
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      profile: { id: "user-123", name: "Ada Lovelace", onboarded: true },
      workspaceActive: false,
      dashboardUrl: "https://dashboard.example.com",
    });

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ onboarded: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const secondRes = await GET();
    expect(await secondRes.json()).toEqual({
      profile: { id: "user-123", name: "Ada Lovelace", onboarded: false },
      workspaceActive: false,
      dashboardUrl: "https://dashboard.example.com",
    });
    fetchSpy.mockRestore();
    delete process.env.MYCO_DASHBOARD_URL;
  });

  it("checks Supabase customers table directly without calling Render when configured", async () => {
    process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
    process.env.MYCO_DASHBOARD_URL = "https://dashboard.example.com";
    cookiesMock.mockResolvedValue({ getAll: () => [{ name: "sb-proj-auth-token", value: "tok" }] });
    createServerClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "jwt-123" } } }),
        getClaims: vi.fn().mockResolvedValue({
          data: {
            claims: {
              sub: "user-123",
              email: "ada@example.com",
              user_metadata: { full_name: "Ada Lovelace" },
              app_metadata: {},
            },
          },
          error: null,
        }),
        getUser: vi.fn(),
      },
    });
    const maybeSingleMock = vi.fn().mockResolvedValue({ data: { id: "cust_fast", status: "trial_active" }, error: null });
    const limitMock = vi.fn(() => ({ maybeSingle: maybeSingleMock }));
    const neqMock = vi.fn(() => ({ limit: limitMock }));
    const ilikeMock = vi.fn(() => ({ neq: neqMock }));
    const selectMock = vi.fn(() => ({ ilike: ilikeMock }));
    createAdminClientMock.mockReturnValue({ from: vi.fn(() => ({ select: selectMock })) });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { GET } = await import("@/app/api/website-session/route");
    const response = await GET();
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      profile: { id: "user-123", name: "Ada Lovelace", onboarded: true },
      workspaceActive: false,
      dashboardUrl: "https://dashboard.example.com",
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
    delete process.env.SUPABASE_SECRET_KEY;
    delete process.env.MYCO_DASHBOARD_URL;
  });

  it("recovers contact email from website_customer_data for legacy synthetic accounts missing app_metadata.myco_contact_email", async () => {
    process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
    cookiesMock.mockResolvedValue({ getAll: () => [{ name: "sb-proj-auth-token", value: "tok" }] });
    createServerClientMock.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: "jwt-legacy" } } }),
        getClaims: vi.fn().mockResolvedValue({
          data: {
            claims: {
              sub: "user-legacy-1",
              email: "hash@myco-website.invalid",
              user_metadata: { full_name: "Shivansh" },
              app_metadata: { myco_website_password_account: true },
            },
          },
          error: null,
        }),
        getUser: vi.fn(),
      },
    });
    const fromMock = vi.fn((table: string) => {
      if (table === "website_customer_data") {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { email: "shivansh@acme.com" }, error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          ilike: () => ({
            neq: () => ({
              limit: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { id: "cust_shivansh", status: "trial_active" }, error: null }),
              }),
            }),
          }),
        }),
      };
    });
    createAdminClientMock.mockReturnValue({ from: fromMock });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { GET } = await import("@/app/api/website-session/route");
    const response = await GET();
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      profile: { id: "user-legacy-1", name: "Shivansh", onboarded: true },
      workspaceActive: false,
      dashboardUrl: null,
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
    delete process.env.SUPABASE_SECRET_KEY;
  });

  it("detects myco_workspace_active=1 cookie and exposes dashboardUrl in /api/website-session without Supabase session", async () => {
    process.env.MYCO_DASHBOARD_URL = "https://app.mycointelligence.com/";
    cookiesMock.mockResolvedValue({
      getAll: () => [{ name: "myco_workspace_active", value: "1" }],
    });

    const { GET } = await import("@/app/api/website-session/route");
    const response = await GET();
    const json = await response.json();

    expect(response.status).toBe(200);
    expect(json).toEqual({
      profile: null,
      workspaceActive: true,
      dashboardUrl: "https://app.mycointelligence.com",
    });
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("redirects /login, /account, and /signup to Dashboard in middleware when configured, and falls back to /login when unconfigured", async () => {
    const { middleware } = await import("@/middleware");
    const unconfiguredResponse = await middleware(new NextRequest("https://example.com/account"));
    expect(unconfiguredResponse.status).toBe(307);
    expect(unconfiguredResponse.headers.get("location")).toBe("https://example.com/login");
    expect(createServerClientMock).not.toHaveBeenCalled();

    process.env.MYCO_DASHBOARD_URL = "https://app.mycointelligence.com/";
    const loginRes = await middleware(new NextRequest("https://example.com/login"));
    expect(loginRes.status).toBe(307);
    expect(loginRes.headers.get("location")).toBe("https://app.mycointelligence.com/");

    const accountRes = await middleware(new NextRequest("https://example.com/account"));
    expect(accountRes.status).toBe(307);
    expect(accountRes.headers.get("location")).toBe("https://app.mycointelligence.com/");

    const signupRes = await middleware(new NextRequest("https://example.com/signup"));
    expect(signupRes.status).toBe(307);
    expect(signupRes.headers.get("location")).toBe("https://app.mycointelligence.com/#/register");
  });

  it("resolves two-layer workspace CTA destinations without auto-logging in", async () => {
    const { resolveTrialCtaDestination } = await import("@/src/marketing/trial-request");

    const fetchCookieActive = vi.fn().mockResolvedValue({
      profile: null,
      workspaceActive: true,
      dashboardUrl: "https://app.mycointelligence.com",
      resolved: true,
    });
    await expect(
      resolveTrialCtaDestination(
        { profile: undefined, workspaceActive: false, dashboardUrl: "", resolved: false },
        fetchCookieActive
      )
    ).resolves.toEqual({
      type: "dashboard",
      href: "https://app.mycointelligence.com/",
      hasWorkspace: true,
    });
    expect(fetchCookieActive).toHaveBeenCalledTimes(1);

    const fetchNewUser = vi.fn().mockResolvedValue({
      profile: null,
      workspaceActive: false,
      dashboardUrl: "https://app.mycointelligence.com",
      resolved: true,
    });
    await expect(
      resolveTrialCtaDestination(
        { profile: undefined, workspaceActive: false, dashboardUrl: "", resolved: false },
        fetchNewUser
      )
    ).resolves.toEqual({
      type: "register",
      href: "https://app.mycointelligence.com/#/register",
      hasWorkspace: false,
    });

    const unusedFetch = vi.fn();
    await expect(
      resolveTrialCtaDestination(
        { profile: null, workspaceActive: true, dashboardUrl: "https://app.mycointelligence.com", resolved: true },
        unusedFetch
      )
    ).resolves.toEqual({
      type: "dashboard",
      href: "https://app.mycointelligence.com/",
      hasWorkspace: true,
    });
    await expect(
      resolveTrialCtaDestination(
        { profile: null, workspaceActive: false, dashboardUrl: "https://app.mycointelligence.com", resolved: true },
        unusedFetch
      )
    ).resolves.toEqual({
      type: "register",
      href: "https://app.mycointelligence.com/#/register",
      hasWorkspace: false,
    });
    await expect(
      resolveTrialCtaDestination(
        { profile: null, workspaceActive: false, dashboardUrl: "", resolved: true },
        unusedFetch
      )
    ).resolves.toEqual({
      type: "login",
      href: "/login?intent=trial",
      hasWorkspace: false,
    });
    expect(unusedFetch).not.toHaveBeenCalled();
  });

  it("posts device fingerprint with x-myco-device-fp header to device-hint fallback when cookie is absent", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ profile: null, workspaceActive: false, dashboardUrl: "https://app.mycointelligence.com" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ hasWorkspace: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    // Simulate browser globals for getBrowserDeviceFingerprint in node vitest environment
    const origWindow = (globalThis as { window?: unknown }).window;
    const origDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { window?: unknown }).window = {
      devicePixelRatio: 1,
      crypto: globalThis.crypto,
    };
    (globalThis as { document?: unknown }).document = {
      cookie: "",
      createElement: () => ({ getContext: () => null }),
    };

    try {
      const { __resetBrowserDeviceFingerprintCacheForTests } = await import("@/lib/device-fingerprint");
      __resetBrowserDeviceFingerprintCacheForTests();
      const { resolveWebsiteWorkspace } = await import("@/src/marketing/website-session");
      const result = await resolveWebsiteWorkspace();

      expect(result.workspaceActive).toBe(true);
      expect(result.dashboardUrl).toBe("https://app.mycointelligence.com");
      expect(result.resolved).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const [hintUrl, hintInit] = fetchSpy.mock.calls[1];
      expect(hintUrl).toBe("https://app.mycointelligence.com/api/v1/portal/device-hint");
      expect(hintInit?.method).toBe("POST");
      const headers = hintInit?.headers as Record<string, string>;
      expect(headers["x-myco-device-fp"]).toMatch(/^[0-9a-f]{32,64}$/);
      expect(JSON.parse(String(hintInit?.body))).toEqual({ deviceFingerprint: headers["x-myco-device-fp"] });
    } finally {
      fetchSpy.mockRestore();
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = origWindow;
      if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = origDocument;
    }
  });

  it("removes WebsiteAccountNav from SiteHeader and uses Start Free Trial / Go to Dashboard CTAs", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const homeSections = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/home-sections.tsx"), "utf8");
    const trialRequest = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/trial-request.tsx"), "utf8");
    const razorpayButton = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/razorpay-button.tsx"), "utf8");

    expect(homeSections).not.toContain("WebsiteAccountNav");
    expect(homeSections).not.toContain("Request a free trial");
    expect(homeSections).toContain("Start Free Trial");
    expect(trialRequest).not.toContain("Request a free trial");
    expect(trialRequest).toContain("Start Free Trial");
    expect(trialRequest).toContain("Go to Dashboard");
    expect(razorpayButton).toContain("getDashboardEntryUrl");
  });

  it("invalidates stale viaCookie workspaceActive cache after dashboard signout or account deletion", async () => {
    const {
      writeCachedWorkspace,
      readCachedWorkspace,
      shouldInvalidateCookieWorkspaceCache,
      clearWebsiteSessionCache,
    } = await import("@/src/marketing/website-session");

    const store = new Map<string, string>();
    const origWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
      dispatchEvent: () => true,
    };

    try {
      clearWebsiteSessionCache({ notify: false });
      writeCachedWorkspace({
        profile: null,
        workspaceActive: true,
        viaCookie: true,
        dashboardUrl: "http://localhost:3456",
      });
      const cached = readCachedWorkspace();
      expect(cached?.workspaceActive).toBe(true);
      expect(cached?.viaCookie).toBe(true);
      expect(shouldInvalidateCookieWorkspaceCache(cached, false)).toBe(true);
      expect(shouldInvalidateCookieWorkspaceCache(cached, true)).toBe(false);

      // Explicitly onboarded user remains active even when cookie is absent
      writeCachedWorkspace({
        profile: { name: "Acme", onboarded: true },
        workspaceActive: true,
        viaCookie: true,
        dashboardUrl: "http://localhost:3456",
      });
      const onboardedCached = readCachedWorkspace();
      expect(shouldInvalidateCookieWorkspaceCache(onboardedCached, false)).toBe(false);
    } finally {
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = origWindow;
    }
  });

  it("[FIX-MODE] preserves workspaceActive on transient device-hint 429/error and eliminates broken /book-demo & 307 sitemap links", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { fetchDeviceWorkspaceHintResult, resolveWebsiteWorkspace } = await import("@/src/marketing/website-session");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/api/website-session")) {
        return new Response(
          JSON.stringify({ profile: null, workspaceActive: false, dashboardUrl: "https://app.mycointelligence.com" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("rate limited", { status: 429 });
    });

    const origWindow = (globalThis as { window?: unknown }).window;
    const origDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = { cookie: "" };
    (globalThis as { window?: unknown }).window = {
      navigator: { userAgent: "Vitest", platform: "MacIntel", language: "en-US", hardwareConcurrency: 8 },
      screen: { width: 1440, height: 900, colorDepth: 24 },
      Intl,
    };

    try {
      const hintStatus = await fetchDeviceWorkspaceHintResult("https://app.mycointelligence.com");
      expect(hintStatus).toBe("error");
      const resolved = await resolveWebsiteWorkspace(undefined, true);
      expect(resolved.workspaceActive).toBe(true);
      expect(resolved.hintResult).toBe("error");
    } finally {
      fetchSpy.mockRestore();
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = origWindow;
      if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = origDocument;
    }

    const knowledgeSrc = fs.readFileSync(path.resolve(process.cwd(), "src/lib/assistant-knowledge.ts"), "utf8");
    expect(knowledgeSrc).not.toContain("'/book-demo'");
    expect(knowledgeSrc).toContain("'/contact/'");
    const sitemapSrc = fs.readFileSync(path.resolve(process.cwd(), "app/sitemap.ts"), "utf8");
    expect(sitemapSrc).not.toContain('"/features",');
    expect(sitemapSrc).not.toContain('"/blog",');
  });

  it("guards null iframe documentElement setAttribute, applies PR #36 theme tokens, serves favicon.ico, and cools down unsupported 401 device-hint hosts", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const liveSrc = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/live-sections.tsx"), "utf8");
    expect(liveSrc).toContain("if (!doc?.documentElement) return");
    expect(liveSrc).toContain("if (!frame || !doc?.documentElement || !wrap) return");

    const featureCss = fs.readFileSync(path.resolve(process.cwd(), "src/marketing/feature-layout.css"), "utf8");
    expect(featureCss).toContain("border-color:var(--border-interactive)");
    expect(featureCss).toContain("background: var(--bg-surface-inset)");
    expect(featureCss).toContain("background: var(--demo-toolbar)");
    expect(featureCss).toContain("color: var(--accent)");

    expect(fs.existsSync(path.resolve(process.cwd(), "public/favicon.ico"))).toBe(true);

    const { clearWebsiteSessionCache, fetchDeviceWorkspaceHintResult } = await import("@/src/marketing/website-session");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } })
    );
    const origWindow = (globalThis as { window?: unknown }).window;
    const origDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = { cookie: "" };
    (globalThis as { window?: unknown }).window = {
      navigator: { userAgent: "Vitest", platform: "MacIntel", language: "en-US", hardwareConcurrency: 8 },
      screen: { width: 1440, height: 900, colorDepth: 24 },
      Intl,
    };
    try {
      clearWebsiteSessionCache({ notify: false });
      expect(await fetchDeviceWorkspaceHintResult("https://unsupported-401.example.test")).toBe("error");
      expect(await fetchDeviceWorkspaceHintResult("https://unsupported-401.example.test")).toBe("error");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearWebsiteSessionCache({ notify: false });
      fetchSpy.mockRestore();
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = origWindow;
      if (origDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = origDocument;
    }
  });
});
