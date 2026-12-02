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
}): Promise<{ delivered: "resend" | "skipped_test_or_unconfigured" | "failed"; error?: string }> {
  if (process.env.NODE_ENV === "test" && process.env.MYCO_ENABLE_PAID_EMAIL_IN_TEST !== "true") {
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
    `Hi ${params.workspaceName},`,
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
    "The Myco team",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#F3F7FB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F3F7FB;padding:32px 16px;">
    <tr>
      <td align="center">
        <div style="max-width:580px;margin:0 auto;text-align:left;background:#FFFFFF;border:1px solid #DCE7F3;border-top:3px solid #96C9FB;border-radius:16px;overflow:hidden;">
          <div style="padding:32px 36px 34px;">
            <div style="font-size:20px;font-weight:700;letter-spacing:-0.025em;color:#0F172A;">myco</div>
            <div style="margin-top:24px;font-size:11px;letter-spacing:0.11em;text-transform:uppercase;color:#3B6EA8;font-weight:700;">WORKSPACE · PAID PLAN ACTIVE</div>
            <h1 style="margin:10px 0 0;font-size:28px;line-height:1.22;letter-spacing:-0.025em;color:#0F172A;font-weight:700;">Thank you for upgrading.<br/><span style="color:#2B6CB0;">Your paid plan is live.</span></h1>
            <p style="margin:20px 0 0;font-size:15px;line-height:1.65;color:#0F172A;">Hi ${escapeHtml(params.workspaceName)},</p>
            <p style="margin:12px 0 0;font-size:15px;line-height:1.65;color:#475569;">Your payment has been verified and your workspace is now on an Active Paid subscription.</p>
            <div style="margin:22px 0 0;padding:8px 18px;background:#EFF5FC;border-radius:12px;">
              <table role="presentation" style="width:100%;border-collapse:collapse;">
                <tr><td style="padding:10px 8px 10px 0;border-bottom:1px solid #DDE8F6;color:#526072;font-size:13px;font-weight:600;width:44%;">Workspace</td><td style="padding:10px 0;border-bottom:1px solid #DDE8F6;color:#0F172A;font-size:14px;font-weight:600;">${escapeHtml(params.workspaceName)}</td></tr>
                <tr><td style="padding:10px 8px 10px 0;border-bottom:1px solid #DDE8F6;color:#526072;font-size:13px;font-weight:600;">Active Plan</td><td style="padding:10px 0;border-bottom:1px solid #DDE8F6;color:#0F172A;font-size:14px;font-weight:600;">${escapeHtml(planLabel)}</td></tr>
                <tr><td style="padding:10px 8px 10px 0;border-bottom:1px solid #DDE8F6;color:#526072;font-size:13px;font-weight:600;">Developer Seats</td><td style="padding:10px 0;border-bottom:1px solid #DDE8F6;color:#0F172A;font-size:14px;font-weight:600;">${seats} Developer Seat${seats === 1 ? "" : "s"}</td></tr>
                <tr><td style="padding:10px 8px 10px 0;border-bottom:1px solid #DDE8F6;color:#526072;font-size:13px;font-weight:600;">Start Date</td><td style="padding:10px 0;border-bottom:1px solid #DDE8F6;color:#0F172A;font-size:14px;font-weight:600;">${escapeHtml(startStr)}</td></tr>
                <tr><td style="padding:10px 8px 10px 0;color:#526072;font-size:13px;font-weight:600;">Valid Through</td><td style="padding:10px 0;color:#0F172A;font-size:14px;font-weight:600;">${escapeHtml(endStr)}</td></tr>
              </table>
            </div>
            <div style="margin:24px 0 0;"><a href="${escapeHtml(dashboardUrl)}" style="display:inline-block;padding:12px 24px;background:#96C9FB;color:#0F172A;text-decoration:none;border-radius:9999px;font-size:15px;font-weight:600;line-height:1.2;">Open my workspace →</a></div>
            <p style="margin:26px 0 0;font-size:14px;line-height:1.6;color:#526072;">For billing questions or additional seats, <a href="mailto:office@mycointelligence.com" style="color:#2563EB;text-decoration:none;font-weight:500;">write to our team</a>.</p>
            <p style="margin:16px 0 0;font-size:14px;font-weight:600;color:#0F172A;">The Myco team</p>
          </div>
        </div>
        <div style="max-width:580px;margin:20px auto 0;text-align:center;">
          <div style="font-size:14px;font-weight:700;color:#0F172A;">myco</div>
          <div style="margin-top:6px;font-size:12px;color:#64748B;">This confirms your active Myco subscription · office@mycointelligence.com</div>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    const response = await fetch("https://api.resend.com/emails", {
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
    if (!response.ok) {
      let detail = "";
      try {
        const errJson = (await response.json()) as { message?: string; error?: string };
        detail = String(errJson?.message || errJson?.error || "").trim();
      } catch {}
      const errMsg = `Resend HTTP ${response.status}: ${detail || response.statusText || "Delivery rejected"}`;
      console.error("[Website Lifecycle Email] Paid plan confirmation failed:", errMsg);
      return { delivered: "failed", error: errMsg };
    }
    return { delivered: "resend" };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Network error";
    console.error("[Website Lifecycle Email] Could not send paid plan confirmation:", errMsg);
    return { delivered: "failed", error: errMsg };
  }
}
