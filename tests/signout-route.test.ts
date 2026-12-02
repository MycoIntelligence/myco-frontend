import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, OPTIONS, POST } from "@/app/api/auth/signout/route";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
    expect(evilRes.headers.get("access-control-allow-origin")).toBeNull();
  });
});
