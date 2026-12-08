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
    expect(json).toEqual({ profile: { id: "user-123", name: "Ada Lovelace", onboarded: false } });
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
    expect(json).toEqual({ profile: { id: "user-123", name: "Ada Lovelace", onboarded: true } });

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ onboarded: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const secondRes = await GET();
    expect(await secondRes.json()).toEqual({ profile: { id: "user-123", name: "Ada Lovelace", onboarded: false } });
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
    expect(json).toEqual({ profile: { id: "user-123", name: "Ada Lovelace", onboarded: true } });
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
    expect(json).toEqual({ profile: { id: "user-legacy-1", name: "Shivansh", onboarded: true } });
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
    delete process.env.SUPABASE_SECRET_KEY;
  });

  it("redirects unauthenticated /account requests in middleware without calling Supabase", async () => {
    const { middleware } = await import("@/middleware");
    const request = new NextRequest("https://example.com/account");
    const response = await middleware(request);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://example.com/login");
    expect(createServerClientMock).not.toHaveBeenCalled();
  });

  it("resolves loading trial CTA session state before routing signed-in users instead of redirecting to login", async () => {
    const { resolveTrialCtaDestination } = await import("@/src/marketing/trial-request");

    const fetchSignedIn = vi.fn().mockResolvedValue({ name: "Ada", onboarded: true });
    await expect(resolveTrialCtaDestination(undefined, fetchSignedIn)).resolves.toEqual({
      type: "handoff",
      href: "/api/dashboard-handoff",
    });
    expect(fetchSignedIn).toHaveBeenCalledTimes(1);

    const fetchSignedOut = vi.fn().mockResolvedValue(null);
    await expect(resolveTrialCtaDestination(undefined, fetchSignedOut)).resolves.toEqual({
      type: "login",
      href: "/login?intent=trial",
    });
    expect(fetchSignedOut).toHaveBeenCalledTimes(1);

    const unusedFetch = vi.fn();
    await expect(resolveTrialCtaDestination({ name: "Ada", onboarded: false }, unusedFetch)).resolves.toEqual({
      type: "handoff",
      href: "/api/dashboard-handoff",
    });
    await expect(resolveTrialCtaDestination(null, unusedFetch)).resolves.toEqual({
      type: "login",
      href: "/login?intent=trial",
    });
    expect(unusedFetch).not.toHaveBeenCalled();
  });
});
