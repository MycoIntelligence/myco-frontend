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

  const hashedLoginEmail = buildWebsiteLoginEmail(email);
  const initialCandidates = Array.from(
    new Set([hashedLoginEmail, email].filter((v): v is string => Boolean(v)))
  );

  type SignInUser = {
    id?: string;
    email?: string;
    app_metadata?: Record<string, unknown>;
  } | null;
  type SignInAttempt = {
    data: { user?: SignInUser } | null;
    error: { code?: string; message?: string } | null;
  };

  const tryPasswordCandidates = async (candidates: string[]): Promise<SignInAttempt> => {
    let lastAttempt: SignInAttempt = { data: null, error: null };
    for (const candidate of candidates) {
      const attempt = await supabase.auth.signInWithPassword({ email: candidate, password });
      lastAttempt = { data: attempt.data, error: attempt.error };
      if (!attempt.error || attempt.error.code !== "invalid_credentials") {
        return lastAttempt;
      }
    }
    return lastAttempt;
  };

  let { data: authData, error: authError } = await tryPasswordCandidates(initialCandidates);

  let resolvedAccount: Awaited<ReturnType<typeof findWebsiteAccountByEmail>> | null = null;
  if (authError?.code === "invalid_credentials") {
    resolvedAccount = await findWebsiteAccountByEmail(admin, email).catch(() => null);
    if (resolvedAccount?.found && !resolvedAccount.socialOnly && resolvedAccount.contactEmail !== email) {
      const hashedCanonicalEmail = buildWebsiteLoginEmail(resolvedAccount.contactEmail);
      const canonicalCandidates = Array.from(
        new Set(
          [hashedCanonicalEmail, resolvedAccount.contactEmail]
            .filter((v): v is string => Boolean(v))
            .filter((v) => !initialCandidates.includes(v))
        )
      );
      if (canonicalCandidates.length > 0) {
        ({ data: authData, error: authError } = await tryPasswordCandidates(canonicalCandidates));
      }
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

  const signedInContactEmail =
    typeof authData?.user?.app_metadata?.myco_contact_email === "string"
      ? authData.user.app_metadata.myco_contact_email.trim().toLowerCase()
      : "";
  let otpTargetEmail = signedInContactEmail;
  if (!otpTargetEmail) {
    if (resolvedAccount === null) {
      resolvedAccount = await findWebsiteAccountByEmail(admin, email).catch(() => null);
    }
    otpTargetEmail = resolvedAccount?.found ? resolvedAccount.contactEmail : email;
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
      email: otpTargetEmail,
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
          ? `Verification code sent to ${otpTargetEmail}.`
          : `Verification code ready for ${otpTargetEmail}. Check server logs in local development.`,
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
