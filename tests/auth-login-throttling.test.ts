import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { headers } from "next/headers";
import { submitCredentials } from "@/app/(marketing)/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  })),
  headers: vi.fn(async () => new Headers({ "x-forwarded-for": "198.51.100.120" })),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createWebsiteSignupAdmin: vi.fn(() => null),
}));

describe("Password login throttling", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.WEBSITE_LOGIN_NAMESPACE_KEY = "test-login-throttle-secret";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("throttles repeated password login attempts by target canonical email and client IP without minting unverified sessions", async () => {
    const signInWithPassword = vi.fn().mockResolvedValue({
      data: { user: null, session: null },
      error: { code: "invalid_credentials" },
    });
    vi.mocked(createSupabaseServerClient).mockResolvedValue({
      auth: { signInWithPassword, refreshSession: vi.fn(), signOut: vi.fn() },
    } as never);

    // 10 attempts against canonical aliases of the same account across rotating IPs hit the per-email limit on attempt 11
    for (let i = 0; i < 10; i++) {
      vi.mocked(headers).mockResolvedValueOnce(
        new Headers({ "x-forwarded-for": `198.51.100.${10 + i}` }) as never
      );
      const fd = new FormData();
      fd.set("email", i % 2 === 0 ? "target.user@gmail.com" : "targetuser+alias@gmail.com");
      fd.set("password", "WrongPass#1");
      const res = await submitCredentials("login", {}, fd);
      expect(res.error).toBe("Enter the 6-digit verification code sent to your email.");
    }

    vi.mocked(headers).mockResolvedValueOnce(
      new Headers({ "x-forwarded-for": "198.51.100.250" }) as never
    );
    const blockedFd = new FormData();
    blockedFd.set("email", "targetuser@gmail.com");
    blockedFd.set("password", "WrongPass#1");
    const blockedRes = await submitCredentials("login", {}, blockedFd);
    expect(blockedRes.error).toBe("Too many sign-in attempts. Please try again in a minute.");
    // [Auth P2-4] Missing/unverified OTP must never invoke Supabase password sign-in or mint cookies
    expect(signInWithPassword).not.toHaveBeenCalled();

    // A single IP exceeding 20 login attempts across distinct emails is also throttled
    for (let i = 0; i < 20; i++) {
      vi.mocked(headers).mockResolvedValueOnce(
        new Headers({ "x-forwarded-for": "203.0.113.240" }) as never
      );
      const fd = new FormData();
      fd.set("email", `user${i}@acme.com`);
      fd.set("password", "WrongPass#1");
      await submitCredentials("login", {}, fd);
    }

    vi.mocked(headers).mockResolvedValueOnce(
      new Headers({ "x-forwarded-for": "203.0.113.240" }) as never
    );
    const ipBlockedFd = new FormData();
    ipBlockedFd.set("email", "fresh-target@acme.com");
    ipBlockedFd.set("password", "WrongPass#1");
    const ipBlockedRes = await submitCredentials("login", {}, ipBlockedFd);
    expect(ipBlockedRes.error).toBe("Too many sign-in attempts. Please try again in a minute.");
    expect(signInWithPassword).not.toHaveBeenCalled();
  });
});
