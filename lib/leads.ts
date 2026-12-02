import { createHash } from "node:crypto";
import type { BetaRequestData, DemoFormData, ProUpgradeRequestData, TrialRequestData, UpgradeFormData } from "./schema";

type LeadMetadata = { id: string; timestamp: string };
type TrialLead = (TrialRequestData | UpgradeFormData | BetaRequestData | ProUpgradeRequestData) & LeadMetadata;
export type Lead = (DemoFormData & LeadMetadata) | TrialLead;

const DEFAULT_UPGRADE_INBOX = "rodriguesgrege@gmail.com";

function cleanEnvValue(value: string | undefined): string {
  const s = String(value || "").trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).trim();
  }
  return s;
}

async function sendTrialEmails(
  lead: TrialLead,
  apiKey: string,
  from: string
): Promise<void> {
  const upgrade = lead.kind === "upgrade" || lead.kind === "pro_upgrade";
  const teamEmail = cleanEnvValue(process.env.TRIAL_REQUEST_TO) || DEFAULT_UPGRADE_INBOX;
  if (!from || !teamEmail) throw new Error("Trial email addresses are not configured");

  const proUpgrade = lead.kind === "pro_upgrade";
  const beta = lead.kind === "beta";
  const billingPeriod = "billingPeriod" in lead ? lead.billingPeriod : undefined;
  const periodLabel = billingPeriod === "annual" ? "Annual ($192/dev/yr)" : billingPeriod === "monthly" ? "Monthly ($20/dev/mo)" : "";
  const body = JSON.stringify([
    {
      from,
      to: [teamEmail],
      reply_to: lead.workEmail,
      subject: beta
        ? `New private beta request: ${lead.feature}`
        : upgrade
          ? `New Myco Pro upgrade request${billingPeriod ? ` (${billingPeriod === "annual" ? "Annual" : "Monthly"})` : ""}`
          : "New Myco free trial request",
      text: [
        beta ? "A private beta request is ready for review." : upgrade ? "A new Pro upgrade request is ready for review." : "A new free trial request is ready for review.",
        "",
        `Name: ${lead.fullName}`,
        `Work email: ${lead.workEmail}`,
        ...(beta
          ? [`Feature: ${lead.feature}`, `What they’d like to try: ${lead.message}`]
          : proUpgrade
            ? [
                `Plan: Team Pro (${periodLabel})`,
                ...(lead.developerCount ? [`Developers: ${lead.developerCount}`] : []),
                `Message: ${lead.message}`,
              ]
            : [
                ...(periodLabel ? [`Plan: Team Pro (${periodLabel})`] : []),
                `GitHub username: ${lead.githubUsername}`,
              ]),
        ...(lead.kind === "upgrade" && lead.developerCount ? [`Developers: ${lead.developerCount}`] : []),
      ].join("\n"),
    },
    {
      from,
      to: [lead.workEmail],
      reply_to: teamEmail,
      subject: beta ? "We received your Myco private beta request" : upgrade ? "We received your Myco Pro upgrade request" : "We received your Myco trial request",
      text: beta
        ? "Thanks for reaching out. We’ll follow up at your work email about private beta access."
        : upgrade
          ? "Thanks for reaching out. We’ve received your Myco Pro upgrade request and our team will follow up with you shortly."
          : "Thanks for requesting a Myco trial. We’ll review your details and email you an onboarding guide to get started.\n\nThe Myco team",
    },
  ]);
  // Keep retries of the same email pair from sending duplicate messages.
  const key = createHash("sha256").update(body).digest("hex");
  const response = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `myco-trial/${key}`,
    },
    body,
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) {
    console.error("[Myco Leads] Trial email batch failed:", response.status);
    throw new Error(`Trial email delivery failed (${response.status})`);
  }
}

/** Deliver trial and upgrade inquiry requests through Resend when configured, or use the existing lead webhook. */
export async function deliverLead(payload: Lead): Promise<void> {
  const prodResendKey = cleanEnvValue(process.env.RESEND_API_KEY);
  const webhookEndpoint = cleanEnvValue(process.env.LEAD_WEBHOOK_URL);
  const testingResendKey = !prodResendKey && !webhookEndpoint ? cleanEnvValue(process.env.RESEND_API_KEY_TESTING) : "";
  const resendKey = prodResendKey || testingResendKey;
  const from =
    (prodResendKey
      ? cleanEnvValue(process.env.RESEND_FROM_EMAIL)
      : cleanEnvValue(process.env.RESEND_FROM_EMAIL_TESTING) || cleanEnvValue(process.env.RESEND_FROM_EMAIL)) ||
    "Myco <onboarding@resend.dev>";
  if ("kind" in payload && (payload.kind === "trial" || payload.kind === "upgrade" || payload.kind === "pro_upgrade" || payload.kind === "beta") && resendKey) {
    return sendTrialEmails(payload, resendKey, from);
  }

  const endpoint = webhookEndpoint;
  if (!endpoint) throw new Error("Lead delivery is not configured");

  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw new Error("Lead webhook must use HTTPS");

  const { website: _honeypot, ...lead } = payload;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.LEAD_WEBHOOK_TOKEN
        ? { Authorization: `Bearer ${process.env.LEAD_WEBHOOK_TOKEN}` }
        : {}),
    },
    body: JSON.stringify(lead),
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) {
    console.error("[Myco Leads] Lead webhook failed:", response.status);
    throw new Error(`Lead delivery failed (${response.status})`);
  }
}
