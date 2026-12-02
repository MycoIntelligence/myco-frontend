import { resolveResendCredentials } from "@/lib/email-otp";

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatReadableDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export async function sendWebsitePaidUpgradeEmail(params: {
  recipientEmail: string;
  workspaceName: string;
  period: "monthly" | "annual";
  seats: number;
  startedAt: string;
  expiresAt: string;
}): Promise<{ delivered: "resend" | "skipped_test_or_unconfigured" }> {
  if (process.env.NODE_ENV === "test") {
    return { delivered: "skipped_test_or_unconfigured" };
  }

  const { apiKey: resendKey, from } = resolveResendCredentials();

  const cleanTo = params.recipientEmail.trim().toLowerCase();
  if (!resendKey || !from || !cleanTo || cleanTo.endsWith("@myco-website.invalid")) {
    return { delivered: "skipped_test_or_unconfigured" };
  }

  const durationDays = params.period === "annual" ? 365 : 30;
  const planLabel = params.period === "annual" ? "Annual Plan (365 Days)" : "Monthly Plan (30 Days)";
  const seats = Math.max(1, Math.floor(params.seats || 1));
  const startStr = formatReadableDate(params.startedAt);
  const endStr = formatReadableDate(params.expiresAt);
  const dashboardUrl = (process.env.MYCO_DASHBOARD_URL || process.env.NEXT_PUBLIC_MYCO_DASHBOARD_URL || "https://www.mycointelligence.com/account").replace(/\/+$/, "");

  const subject = `Welcome to Myco Paid Plan — ${planLabel} Confirmed`;
  const text = [
    `Dear ${params.workspaceName} Team,`,
    "",
    `Thank you for upgrading. Your payment has been confirmed and your Myco workspace (${params.workspaceName}) is now on an Active Paid subscription.`,
    "",
    "Subscription Confirmation Details:",
    `- Workspace: ${params.workspaceName}`,
    `- Active Plan: ${planLabel}`,
    `- Developer Seats Included: ${seats} Developer Seat${seats === 1 ? "" : "s"}`,
    `- Plan Duration: ${durationDays} Days`,
    `- Start Date: ${startStr}`,
    `- Valid Through / Renewal Date: ${endStr}`,
    "",
    `Open your workspace: ${dashboardUrl}`,
    "For billing questions or additional seats, contact office@mycointelligence.com.",
    "",
    "Best regards,",
    "Myco Support & Billing Team",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:24px;background:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #dfe5ee;border-radius:12px;overflow:hidden;">
    <div style="padding:24px 28px;background:#0b1320;color:#f8fafc;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#9bcfff;font-weight:700;">MYCO PAID PLAN CONFIRMED</div>
      <h1 style="margin:8px 0 0;font-size:20px;line-height:1.35;color:#ffffff;font-weight:700;">Your Paid Plan Is Now Active</h1>
    </div>
    <div style="padding:26px 28px;font-size:14px;line-height:1.65;color:#334155;">
      <p style="margin:0 0 12px;">Dear ${escapeHtml(params.workspaceName)} Team,</p>
      <p style="margin:0 0 20px;">Thank you for upgrading. Your payment has been verified and your workspace is now on an Active Paid subscription.</p>
      <table style="width:100%;border-collapse:collapse;border:1px solid #e5e9f0;border-radius:8px;background:#f8fafc;">
        <tr><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#526072;font-size:13px;font-weight:600;width:44%;">Workspace</td><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#0f172a;font-size:14px;font-weight:600;">${escapeHtml(params.workspaceName)}</td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#526072;font-size:13px;font-weight:600;">Active Plan</td><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#0f172a;font-size:14px;font-weight:600;">${escapeHtml(planLabel)}</td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#526072;font-size:13px;font-weight:600;">Developer Seats Allocated</td><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#0f172a;font-size:14px;font-weight:600;">${seats} Developer Seat${seats === 1 ? "" : "s"}</td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#526072;font-size:13px;font-weight:600;">Plan Duration</td><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#0f172a;font-size:14px;font-weight:600;">${durationDays} Days</td></tr>
        <tr><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#526072;font-size:13px;font-weight:600;">Start Date</td><td style="padding:10px 14px;border-bottom:1px solid #e5e9f0;color:#0f172a;font-size:14px;font-weight:600;">${escapeHtml(startStr)}</td></tr>
        <tr><td style="padding:10px 14px;color:#526072;font-size:13px;font-weight:600;">Valid Through</td><td style="padding:10px 14px;color:#0f172a;font-size:14px;font-weight:600;">${escapeHtml(endStr)}</td></tr>
      </table>
      <p style="margin:24px 0 0;"><a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;padding:11px 20px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">Open Customer Portal</a></p>
      <p style="margin:18px 0 0;color:#64748b;font-size:13px;">Sincerely,<br/><strong style="color:#0f172a;">Myco Support &amp; Billing Team</strong><br/>office@mycointelligence.com</p>
    </div>
  </div>
</body>
</html>`;

  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [cleanTo],
        subject,
        text,
        html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    return { delivered: "resend" };
  } catch (err) {
    console.warn("[Website Lifecycle Email] Could not send paid plan confirmation:", err);
    return { delivered: "skipped_test_or_unconfigured" };
  }
}
