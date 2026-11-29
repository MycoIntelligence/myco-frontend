import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { canonicalizeEmail } from "./email-policy";

export const EMAIL_OTP_COOKIE_NAME = "myco_email_otp";

interface OtpChallengePayload {
  id: string;
  email: string;
  canonicalEmail: string;
  codeHash: string;
  ip: string;
  exp: number;
}

let ephemeralSecret: string | null = null;

function getOtpSigningSecret(): string {
  const configured =
    process.env.WEBSITE_OTP_SECRET?.trim() ||
    process.env.WEBSITE_LOGIN_NAMESPACE_KEY?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim();
  if (configured) return configured;

  if (process.env.NODE_ENV === "production") {
    throw new Error("WEBSITE_LOGIN_NAMESPACE_KEY or WEBSITE_OTP_SECRET must be set in production.");
  }
  if (!ephemeralSecret) {
    ephemeralSecret = randomBytes(32).toString("hex");
  }
  return ephemeralSecret;
}

function signSegment(encoded: string): string {
  return createHmac("sha256", getOtpSigningSecret()).update(encoded).digest("base64url");
}

function hashOtpCode(challengeId: string, code: string): string {
  return createHmac("sha256", getOtpSigningSecret())
    .update(`${challengeId}:${code.trim()}`)
    .digest("hex");
}

export function createEmailOtpChallenge(email: string, ip: string): {
  code: string;
  challengeToken: string;
  expiresInSeconds: number;
} {
  const cleanEmail = email.trim().toLowerCase();
  const canonicalEmail = canonicalizeEmail(cleanEmail);
  const id = `web_otp_${randomBytes(8).toString("hex")}`;
  const code = String(randomInt(100000, 1000000));
  const expiresInSeconds = 600;
  const payload: OtpChallengePayload = {
    id,
    email: cleanEmail,
    canonicalEmail,
    codeHash: hashOtpCode(id, code),
    ip: ip.trim(),
    exp: Date.now() + expiresInSeconds * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return {
    code,
    challengeToken: `${encoded}.${signSegment(encoded)}`,
    expiresInSeconds,
  };
}

export function verifyEmailOtpChallenge(params: {
  challengeToken: string;
  email: string;
  code: string;
}): { valid: true; canonicalEmail: string } | { valid: false; error: string } {
  const cleanToken = String(params.challengeToken || "").trim();
  const parts = cleanToken.split(".");
  if (parts.length !== 2) {
    return { valid: false, error: "Request a verification code first." };
  }
  const [encoded, sig] = parts;
  const expectedSig = signSegment(encoded);
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, error: "Invalid email verification challenge. Request a new code." };
  }

  let payload: OtpChallengePayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as OtpChallengePayload;
  } catch {
    return { valid: false, error: "Malformed verification challenge." };
  }

  if (!payload.exp || payload.exp < Date.now()) {
    return { valid: false, error: "Verification code expired. Please request a new code." };
  }

  const targetEmail = params.email.trim().toLowerCase();
  const targetCanonical = canonicalizeEmail(targetEmail);
  if (payload.email !== targetEmail && payload.canonicalEmail !== targetCanonical) {
    return { valid: false, error: "This verification code was sent to a different email address." };
  }

  const cleanCode = String(params.code || "").trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, error: "Enter the 6-digit verification code sent to your email." };
  }

  const candidateHash = Buffer.from(hashOtpCode(payload.id, cleanCode), "hex");
  const expectedHash = Buffer.from(payload.codeHash, "hex");
  if (candidateHash.length !== expectedHash.length || !timingSafeEqual(candidateHash, expectedHash)) {
    return { valid: false, error: "Incorrect verification code. Please check your email and try again." };
  }

  return { valid: true, canonicalEmail: payload.canonicalEmail };
}

function cleanEnvValue(value: string | undefined): string {
  const trimmed = String(value || "").trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export class OtpDeliveryError extends Error {
  constructor(message: string, public readonly statusCode = 502) {
    super(message);
    this.name = "OtpDeliveryError";
  }
}

export async function deliverEmailOtp(params: {
  email: string;
  code: string;
}): Promise<{ delivery: "resend" | "local_console"; devPreviewCode?: string }> {
  const testingKey = cleanEnvValue(process.env.RESEND_API_KEY_TESTING);
  const testingFrom = cleanEnvValue(process.env.RESEND_FROM_EMAIL_TESTING);
  const prodKey = cleanEnvValue(process.env.RESEND_API_KEY);
  const prodFrom = cleanEnvValue(process.env.RESEND_FROM_EMAIL);
  const resendKey = testingKey || prodKey;
  const from = (testingKey ? testingFrom || prodFrom : prodFrom) || (resendKey ? "Myco <onboarding@resend.dev>" : "");

  if (resendKey && from) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [params.email],
        subject: `${params.code} is your Myco verification code`,
        text: `Your Myco signup verification code is: ${params.code}\n\nThis code expires in 10 minutes. If you did not request an account, you can ignore this message.`,
      }),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
    if (!response.ok) {
      let resendMsg = "";
      try {
        const errBody = (await response.json()) as { message?: string; error?: string };
        resendMsg = String(errBody?.message || errBody?.error || "").trim();
      } catch {}
      console.error("[Myco Website OTP] Resend API rejected delivery:", response.status, resendMsg || response.statusText);
      if (/only send testing emails to your own email/i.test(resendMsg)) {
        throw new OtpDeliveryError(
          `Resend test mode only allows sending OTP to the email registered on your Resend account (${resendMsg}).`,
          502
        );
      }
      if (/from/i.test(resendMsg) || response.status === 422) {
        throw new OtpDeliveryError(
          `Email sender address rejected by Resend (${resendMsg || "check RESEND_FROM_EMAIL_TESTING"}).`,
          502
        );
      }
      throw new OtpDeliveryError(
        resendMsg
          ? `Unable to send verification code email: ${resendMsg}`
          : "Unable to send verification code email. Please try again.",
        502
      );
    }
    return { delivery: "resend" };
  }

  const isLocalDev = process.env.NODE_ENV !== "production" && process.env.VERCEL_ENV !== "production";
  if (!isLocalDev) {
    throw new OtpDeliveryError("Email verification delivery is not configured right now.", 503);
  }

  console.log(`[Myco Website OTP] Verification code for ${params.email}: ${params.code}`);
  return {
    delivery: "local_console",
    devPreviewCode: params.code,
  };
}
