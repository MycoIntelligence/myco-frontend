import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  LOGIN_OTP_COOKIE_NAME,
  OtpDeliveryError,
  createEmailOtpChallenge,
  deliverEmailOtp,
} from "@/lib/email-otp";
import { canonicalizeEmail, isDisposableEmail } from "@/lib/email-policy";
import { findWebsiteAccountByEmail } from "@/lib/forgot-password";
import { allowRequest, extractRequestIp, readJsonLimited, RequestTooLarge } from "@/lib/request-security";
import { accountEmailSchema } from "@/lib/schema";
import { createSupabaseStatelessClient, createWebsiteSignupAdmin } from "@/lib/supabase/server";

const WEBSITE_AUTH_DOMAIN = "myco-website.invalid";

const loginOtpSchema = z.object({
  email: accountEmailSchema,
  password: z.string().min(1, "Enter your password.").max(1024, "Password is too long."),
});

function buildWebsiteLoginEmail(email: string): string | null {
  const key = process.env.WEBSITE_LOGIN_NAMESPACE_KEY;
  return key ? `${createHmac("sha256", key).update(email).digest("hex")}@${WEBSITE_AUTH_DOMAIN}` : null;
}

export async function POST(request: Request) {
  const clientIp = extractRequestIp(request);
  if (!allowRequest("website-login-otp-ip", 20, clientIp)) {
    return NextResponse.json(
      { ok: false, error: "Too many sign-in attempts. Please try again in a minute." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 8 * 1024);
  } catch (error) {
    if (error instanceof RequestTooLarge) {
      return NextResponse.json({ ok: false, error: "Request payload too large." }, { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = loginOtpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Enter your email and password." },
      { status: 400 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const { password } = parsed.data;
  if (email.endsWith(`@${WEBSITE_AUTH_DOMAIN}`)) {
    return NextResponse.json({ ok: false, error: "Your email or password is incorrect." }, { status: 401 });
  }
  if (isDisposableEmail(email)) {
    return NextResponse.json(
      { ok: false, error: "Temporary or disposable email addresses are not permitted." },
      { status: 400 }
    );
  }
  const canonicalEmail = canonicalizeEmail(email);
  if (!allowRequest("website-login-otp-email", 10, canonicalEmail)) {
    return NextResponse.json(
      { ok: false, error: "Too many sign-in attempts. Please try again in a minute." },
      { status: 429 }
    );
  }

  const admin = createWebsiteSignupAdmin();
  const supabase = createSupabaseStatelessClient();
  if (!admin || !supabase) {
    return NextResponse.json(
      { ok: false, error: "Sign in is unavailable right now. Please try again later." },
      { status: 503 }
    );
  }

  const account = await findWebsiteAccountByEmail(admin, email);
  if (!account.found) {
    return NextResponse.json(
      {
        ok: false,
        code: "ACCOUNT_NOT_FOUND",
        error: `No Myco account found for ${email}. Please create an account first.`,
      },
      { status: 404 }
    );
  }

  if (account.socialOnly) {
    return NextResponse.json(
      {
        ok: false,
        code: "SOCIAL_SIGNIN_ACCOUNT",
        providerLabel: account.providerLabel,
        error: `This account uses ${account.providerLabel} sign-in. Click Continue with ${account.providerLabel} above.`,
      },
      { status: 400 }
    );
  }

  const hashedLoginEmail = buildWebsiteLoginEmail(email);
  const canonicalAccountEmail =
    account.contactEmail && account.contactEmail !== email ? account.contactEmail : null;
  const hashedCanonicalEmail = canonicalAccountEmail ? buildWebsiteLoginEmail(canonicalAccountEmail) : null;
  const candidateAuthEmails = Array.from(
    new Set([hashedLoginEmail, hashedCanonicalEmail, email, canonicalAccountEmail].filter((v): v is string => Boolean(v)))
  );

  let authError: { code?: string; message?: string } | null = null;
  for (const candidate of candidateAuthEmails) {
    const attempt = await supabase.auth.signInWithPassword({ email: candidate, password });
    authError = attempt.error;
    if (!authError || authError.code !== "invalid_credentials") {
      break;
    }
  }

  if (authError?.code === "email_not_confirmed") {
    return NextResponse.json(
      { ok: false, error: "Confirm your email with the link we sent, then sign in." },
      { status: 403 }
    );
  }
  if (authError?.code === "invalid_credentials") {
    return NextResponse.json(
      { ok: false, error: "Your email or password is incorrect." },
      { status: 401 }
    );
  }
  if (authError) {
    return NextResponse.json(
      { ok: false, error: "We couldn’t sign you in. Please try again shortly." },
      { status: 500 }
    );
  }

  if (!allowRequest("website-login-otp-send", 6, clientIp)) {
    return NextResponse.json(
      { ok: false, error: "Too many verification code requests. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  try {
    const { code, challengeToken, expiresInSeconds } = await createEmailOtpChallenge(email, clientIp, {
      admin,
      purpose: "login",
    });
    const deliveryResult = await deliverEmailOtp({
      email: account.contactEmail,
      code,
      subject: `${code} is your Myco sign-in code`,
      text: `Your Myco sign-in verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not try to sign in, you can ignore this message and change your password.`,
    });

    const response = NextResponse.json({
      ok: true,
      challengeToken,
      expiresInSeconds,
      delivery: deliveryResult.delivery,
      ...(deliveryResult.devPreviewCode ? { devPreviewCode: deliveryResult.devPreviewCode } : {}),
      message:
        deliveryResult.delivery === "resend"
          ? `Verification code sent to ${account.contactEmail}.`
          : `Verification code ready for ${account.contactEmail}. Check server logs in local development.`,
    });

    response.cookies.set(LOGIN_OTP_COOKIE_NAME, challengeToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: expiresInSeconds,
      path: "/",
    });

    return response;
  } catch (err) {
    if (err instanceof OtpDeliveryError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    }
    console.error("[api/auth/login-otp] Failed to issue login OTP challenge:", err);
    return NextResponse.json(
      { ok: false, error: "Could not send verification code. Please try again later." },
      { status: 500 }
    );
  }
}
