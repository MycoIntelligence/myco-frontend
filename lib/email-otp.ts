import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { canonicalizeEmail } from "./email-policy";

export const EMAIL_OTP_COOKIE_NAME = "myco_email_otp";
export const LOGIN_OTP_COOKIE_NAME = "myco_login_otp";

const MAX_OTP_ATTEMPTS = 5;

export type OtpAttemptStatus = "verified" | "invalid" | "locked" | "consumed" | "expired" | "missing";

export interface OtpChallengeStore {
  registerChallenge(params: {
    challengeId: string;
    email: string;
    canonicalEmail: string;
    expiresAt: number;
  }): Promise<void>;
  consumeAttempt(params: {
    challengeId: string;
    isMatch: boolean;
    maxAttempts: number;
  }): Promise<OtpAttemptStatus>;
}

export interface SupabaseOtpAdminClient {
  rpc(
    fn: "register_website_email_otp_challenge",
    args: {
      challenge_id: string;
      contact_email: string;
      canonical_contact_email: string;
      expires_at_ts: string;
    }
  ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
  rpc(
    fn: "consume_website_email_otp_attempt",
    args: {
      challenge_id: string;
      is_match: boolean;
      max_attempts?: number;
    }
  ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
}

export type EmailOtpPurpose = "signup" | "login" | "firebase" | "password_reset" | "general";

interface OtpChallengePayload {
  id: string;
  email: string;
  canonicalEmail: string;
  codeHash: string;
  ip: string;
  exp: number;
  purpose?: EmailOtpPurpose;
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

const VALID_ATTEMPT_STATUSES = new Set<OtpAttemptStatus>([
  "verified",
  "invalid",
  "locked",
  "consumed",
  "expired",
  "missing",
]);

/** Adapts the Supabase server admin client into a durable atomic OTP challenge store. */
export function createSupabaseOtpChallengeStore(admin: SupabaseOtpAdminClient): OtpChallengeStore {
  return {
    async registerChallenge({ challengeId, email, canonicalEmail, expiresAt }) {
      const { error } = await admin.rpc("register_website_email_otp_challenge", {
        challenge_id: challengeId,
        contact_email: email,
        canonical_contact_email: canonicalEmail,
        expires_at_ts: new Date(expiresAt).toISOString(),
      });
      if (error) {
        console.error("[Myco Website OTP] Failed to persist OTP challenge:", error.message);
        throw new OtpDeliveryError("Email verification is unavailable right now. Please try again later.", 503);
      }
    },

    async consumeAttempt({ challengeId, isMatch, maxAttempts }) {
      const { data, error } = await admin.rpc("consume_website_email_otp_attempt", {
        challenge_id: challengeId,
        is_match: isMatch,
        max_attempts: maxAttempts,
      });
      if (error) {
        throw new Error(error.message || "Failed to update OTP attempt state");
      }
      if (typeof data !== "string" || !VALID_ATTEMPT_STATUSES.has(data as OtpAttemptStatus)) {
        throw new Error("Unexpected OTP verification store response");
      }
      return data as OtpAttemptStatus;
    },
  };
}

function resolveOtpStore(options?: {
  admin?: SupabaseOtpAdminClient | null;
  store?: OtpChallengeStore;
}): OtpChallengeStore | null {
  if (options?.store) return options.store;
  if (options?.admin && typeof options.admin.rpc === "function") {
    return createSupabaseOtpChallengeStore(options.admin);
  }
  return null;
}

export async function createEmailOtpChallenge(
  email: string,
  ip: string,
  options?: { admin?: SupabaseOtpAdminClient | null; store?: OtpChallengeStore; purpose?: EmailOtpPurpose }
): Promise<{
  code: string;
  challengeToken: string;
  expiresInSeconds: number;
}> {
  const store = resolveOtpStore(options);
  if (!store) {
    throw new OtpDeliveryError("Email verification is unavailable right now. Please try again later.", 503);
  }

  const cleanEmail = email.trim().toLowerCase();
  const canonicalEmail = canonicalizeEmail(cleanEmail);
  const id = `web_otp_${randomBytes(8).toString("hex")}`;
  const code = String(randomInt(100000, 1000000));
  const expiresInSeconds = 600;
  const expiresAt = Date.now() + expiresInSeconds * 1000;
  const payload: OtpChallengePayload = {
    id,
    email: cleanEmail,
    canonicalEmail,
    codeHash: hashOtpCode(id, code),
    ip: ip.trim(),
    exp: expiresAt,
    purpose: options?.purpose ?? "general",
  };

  await store.registerChallenge({
    challengeId: id,
    email: cleanEmail,
    canonicalEmail,
    expiresAt,
  });

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return {
    code,
    challengeToken: `${encoded}.${signSegment(encoded)}`,
    expiresInSeconds,
  };
}

export async function verifyEmailOtpChallenge(params: {
  challengeToken: string;
  email: string;
  code: string;
  admin?: SupabaseOtpAdminClient | null;
  store?: OtpChallengeStore;
  expectedPurpose?: EmailOtpPurpose;
}): Promise<{ valid: true; canonicalEmail: string } | { valid: false; error: string }> {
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

  const payloadPurpose: EmailOtpPurpose = payload.purpose ?? "general";
  if (params.expectedPurpose && payloadPurpose !== params.expectedPurpose) {
    return {
      valid: false,
      error: "This verification code is not valid for this step. Please request a new code.",
    };
  }

  const store = resolveOtpStore(params);
  if (!store) {
    return { valid: false, error: "Email verification is unavailable right now. Please try again later." };
  }

  const targetEmail = params.email.trim().toLowerCase();
  const cleanCode = String(params.code || "").trim();
  const emailMatches = payload.email === targetEmail;
  const codeFormatOk = /^\d{6}$/.test(cleanCode);
  let codeMatches = false;
  if (emailMatches && codeFormatOk) {
    const candidateHash = Buffer.from(hashOtpCode(payload.id, cleanCode), "hex");
    const expectedHash = Buffer.from(payload.codeHash, "hex");
    codeMatches = candidateHash.length === expectedHash.length && timingSafeEqual(candidateHash, expectedHash);
  }

  const failureReason = !emailMatches
    ? "This verification code was sent to a different email address."
    : !codeFormatOk
      ? "Enter the 6-digit verification code sent to your email."
      : "Incorrect verification code. Please check your email and try again.";

  let status: OtpAttemptStatus;
  try {
    status = await store.consumeAttempt({
      challengeId: payload.id,
      isMatch: emailMatches && codeMatches,
      maxAttempts: MAX_OTP_ATTEMPTS,
    });
  } catch (err) {
    console.error("[Myco Website OTP] Failed to verify durable OTP challenge:", err);
    return { valid: false, error: "Email verification is unavailable right now. Please try again later." };
  }

  switch (status) {
    case "verified":
      return { valid: true, canonicalEmail: payload.canonicalEmail };
    case "consumed":
      return { valid: false, error: "This verification code has already been used. Request a new code." };
    case "locked":
      return { valid: false, error: "Too many incorrect attempts. Request a new verification code." };
    case "expired":
      return { valid: false, error: "Verification code expired. Please request a new code." };
    case "missing":
      return { valid: false, error: "Invalid email verification challenge. Request a new code." };
    case "invalid":
      return { valid: false, error: failureReason };
  }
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

/** Resolves Resend credentials, prioritizing production keys in production environments. */
export function resolveResendCredentials(): { apiKey: string; from: string } {
  const testingKey = cleanEnvValue(process.env.RESEND_API_KEY_TESTING);
  const testingFrom = cleanEnvValue(process.env.RESEND_FROM_EMAIL_TESTING);
  const prodKey = cleanEnvValue(process.env.RESEND_API_KEY);
  const prodFrom = cleanEnvValue(process.env.RESEND_FROM_EMAIL);
  const isProd = process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
  const useProd = isProd ? Boolean(prodKey) : !testingKey && Boolean(prodKey);
  const apiKey = useProd ? prodKey : (testingKey || prodKey);
  const from = (useProd ? prodFrom : (testingFrom || prodFrom)) || (apiKey ? "Myco <onboarding@resend.dev>" : "");
  return { apiKey, from };
}

export async function deliverEmailOtp(params: {
  email: string;
  code: string;
  subject?: string;
  text?: string;
}): Promise<{ delivery: "resend" | "local_console"; devPreviewCode?: string }> {
  const { apiKey: resendKey, from } = resolveResendCredentials();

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
        subject: params.subject || `${params.code} is your Myco verification code`,
        text:
          params.text ||
          `Your Myco signup verification code is: ${params.code}\n\nThis code expires in 10 minutes. If you did not request an account, you can ignore this message.`,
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
      console.error("[Myco Website OTP] Email provider rejected delivery:", response.status, resendMsg || response.statusText);
      throw new OtpDeliveryError("Unable to send verification code right now. Please try again.", 502);
    }
    return { delivery: "resend" };
  }

  const isLocalDev = process.env.NODE_ENV !== "production" && process.env.VERCEL_ENV !== "production";
  if (!isLocalDev) {
    throw new OtpDeliveryError("Email verification is unavailable right now. Please try again later.", 503);
  }

  console.log(`[Myco Website OTP] Verification code for ${params.email}: ${params.code}`);
  return {
    delivery: "local_console",
    devPreviewCode: params.code,
  };
}
