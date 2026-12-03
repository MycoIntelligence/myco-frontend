import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { OtpDeliveryError, createEmailOtpChallenge, deliverEmailOtp } from "@/lib/email-otp";
import { canonicalizeEmail, isDisposableEmail } from "@/lib/email-policy";
import { PASSWORD_RESET_OTP_COOKIE_NAME, findWebsiteAccountByEmail } from "@/lib/forgot-password";
import { allowRequest, extractRequestIp, readJsonLimited, RequestTooLarge } from "@/lib/request-security";
import { accountEmailSchema } from "@/lib/schema";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";

const sendResetOtpSchema = z.object({
  email: accountEmailSchema,
});

const GENERIC_RESET_OTP_MESSAGE =
  "If a password account exists for that email address, we sent a 6-digit password reset code. Accounts created with Google do not use a password—click Continue with Google instead.";
const RESET_OTP_TTL_SECONDS = 10 * 60;

export async function POST(request: Request) {
  const clientIp = extractRequestIp(request);
  if (!allowRequest("website-forgot-password-otp", 6, clientIp)) {
    return NextResponse.json(
      { ok: false, error: "Too many password reset requests. Please wait a minute and try again." },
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

  const parsed = sendResetOtpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Enter a valid email address." },
      { status: 400 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  if (isDisposableEmail(email)) {
    return NextResponse.json(
      { ok: false, error: "Temporary or disposable email addresses are not permitted." },
      { status: 400 }
    );
  }

  const canonicalEmail = canonicalizeEmail(email);
  if (!allowRequest("website-forgot-password-email", 5, canonicalEmail)) {
    return NextResponse.json(
      { ok: false, error: "Too many reset attempts for this email. Please wait a minute." },
      { status: 429 }
    );
  }

  const admin = createWebsiteSignupAdmin();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "Password reset is unavailable right now. Please try again later." },
      { status: 503 }
    );
  }

  let account: Awaited<ReturnType<typeof findWebsiteAccountByEmail>>;
  try {
    account = await findWebsiteAccountByEmail(admin, email);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Password reset is unavailable right now. Please try again later." },
      { status: 503 }
    );
  }

  if (!account.found || account.socialOnly) {
    // Return the exact same status, body shape, and cookie shape to prevent pre-auth account/provider enumeration
    const decoyPayload = {
      id: `web_otp_${randomBytes(8).toString("hex")}`,
      email,
      canonicalEmail,
      codeHash: randomBytes(32).toString("hex"),
      ip: clientIp.trim(),
      exp: Date.now() + RESET_OTP_TTL_SECONDS * 1000,
      purpose: "password_reset",
    };
    const decoyEncoded = Buffer.from(JSON.stringify(decoyPayload), "utf8").toString("base64url");
    const decoyChallengeToken = `${decoyEncoded}.${randomBytes(32).toString("base64url")}`;
    const response = NextResponse.json({
      ok: true,
      expiresInSeconds: RESET_OTP_TTL_SECONDS,
      message: GENERIC_RESET_OTP_MESSAGE,
    });
    response.cookies.set(PASSWORD_RESET_OTP_COOKIE_NAME, decoyChallengeToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: RESET_OTP_TTL_SECONDS,
      path: "/",
    });
    return response;
  }

  try {
    const { code, challengeToken, expiresInSeconds } = await createEmailOtpChallenge(
      account.contactEmail,
      clientIp,
      { admin, purpose: "password_reset" }
    );
    const deliveryResult = await deliverEmailOtp({
      email: account.contactEmail,
      code,
      subject: `${code} is your Myco password reset code`,
      text: `Your Myco password reset verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not request a password reset, you can ignore this message.`,
    });

    const response = NextResponse.json({
      ok: true,
      expiresInSeconds,
      ...(deliveryResult.devPreviewCode
        ? {
            challengeToken,
            delivery: deliveryResult.delivery,
            devPreviewCode: deliveryResult.devPreviewCode,
          }
        : {}),
      message: GENERIC_RESET_OTP_MESSAGE,
    });

    response.cookies.set(PASSWORD_RESET_OTP_COOKIE_NAME, challengeToken, {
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
    console.error("[api/auth/forgot-password/send-otp] Failed to issue reset OTP:", err);
    return NextResponse.json(
      { ok: false, error: "Could not send verification code. Please try again later." },
      { status: 500 }
    );
  }
}
