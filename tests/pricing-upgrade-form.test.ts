import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/demo/route";
import { deliverLead } from "@/lib/leads";

vi.mock("@/lib/supabase/server", () => ({
  getWebsiteCustomerSession: vi.fn(async () => null),
}));

function upgradeReq(body: object) {
  return new NextRequest("http://localhost:3000/api/demo", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.77" },
    body: JSON.stringify(body),
  });
}

describe("Pricing Pro upgrade form (Razorpay paused fallback)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("fails closed when TRIAL_REQUEST_TO is unset and delivers upgrade requests cleanly when configured", async () => {
    vi.stubEnv("RESEND_API_KEY_TESTING", "re_test_key");
    vi.stubEnv("RESEND_FROM_EMAIL_TESTING", "Myco <onboarding@resend.dev>");
    vi.stubEnv("TRIAL_REQUEST_TO", "");

    fetchMock.mockResolvedValueOnce(Response.json({ login: "priya-dev", type: "User" }));
    const unconfiguredRes = await POST(
      upgradeReq({
        kind: "upgrade",
        firstName: "Priya",
        lastName: "Sharma",
        workEmail: "priya@northstar.io",
        githubUsername: "priya-dev",
        developerCount: "12",
        billingPeriod: "annual",
      })
    );
    expect(unconfiguredRes.status).toBe(503);

    vi.stubEnv("TRIAL_REQUEST_TO", "sales@mycointelligence.com");
    fetchMock
      .mockResolvedValueOnce(Response.json({ login: "priya-dev", type: "User" }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));

    const response = await POST(
      upgradeReq({
        kind: "upgrade",
        firstName: "Priya",
        lastName: "Sharma",
        workEmail: "priya@northstar.io",
        githubUsername: "priya-dev",
        developerCount: "12",
        billingPeriod: "annual",
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.github.com/users/priya-dev");
    const [url, options] = fetchMock.mock.calls[2];
    expect(url).toBe("https://api.resend.com/emails/batch");
    const sentPair = JSON.parse(String(options?.body));
    expect(sentPair[0]).toMatchObject({
      to: ["sales@mycointelligence.com"],
      reply_to: "priya@northstar.io",
      subject: "New Myco Pro upgrade request (Annual)",
    });
    expect(sentPair[0].text).toContain("GitHub username: priya-dev");
    expect(sentPair[0].text).toContain("Developers: 12");
    expect(sentPair[1]).toMatchObject({
      to: ["priya@northstar.io"],
      reply_to: "sales@mycointelligence.com",
      subject: "We received your Myco Pro upgrade request",
    });
  });

  it("validates required first/last name, non-disposable email, and GitHub username on upgrade", async () => {
    const res = await POST(
      upgradeReq({
        kind: "upgrade",
        firstName: "",
        lastName: "",
        workEmail: "temp@mailinator.com",
        githubUsername: "invalid/repo/path",
      })
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.errors.firstName).toBeTruthy();
    expect(json.errors.lastName).toBeTruthy();
    expect(json.errors.workEmail).toMatch(/disposable/i);
    expect(json.errors.githubUsername).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses TRIAL_REQUEST_TO override when explicitly configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_live_key");
    vi.stubEnv("RESEND_FROM_EMAIL", "Myco <noreply@mycointelligence.com>");
    vi.stubEnv("TRIAL_REQUEST_TO", "founder@company.com");
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));

    await deliverLead({
      kind: "upgrade",
      id: "lead_1",
      timestamp: "2026-12-02T00:00:00Z",
      firstName: "Rajesh",
      lastName: "Verma",
      fullName: "Rajesh Verma",
      workEmail: "rajesh@acme.dev",
      githubUsername: "rajesh-verma",
      developerCount: "8",
      billingPeriod: "monthly",
    });

    const sentPair = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(sentPair[0].to).toEqual(["founder@company.com"]);
  });

  it("keeps RazorpayButton preserved behind NEXT_PUBLIC_RAZORPAY_ENABLED flag while defaulting to UpgradeRequestButton", () => {
    const pricingSrc = readFileSync(join(process.cwd(), "src/marketing/pricing.tsx"), "utf8");
    expect(pricingSrc).toContain("process.env.NEXT_PUBLIC_RAZORPAY_ENABLED === 'true'");
    expect(pricingSrc).toContain("<RazorpayButton");
    expect(pricingSrc).toContain("<UpgradeRequestButton");
  });
});
