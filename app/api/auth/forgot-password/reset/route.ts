import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { verifyEmailOtpChallenge } from "@/lib/email-otp";
import {
  PASSWORD_RESET_OTP_COOKIE_NAME,
  findWebsiteAccountByEmail,
  validateWebsitePassword,
} from "@/lib/forgot-password";
import { allowRequest, extractRequestIp, readJsonLimited, RequestTooLarge } from "@/lib/request-security";
import { accountEmailSchema } from "@/lib/schema";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";

const resetPasswordSchema = z.object({
  email: accountEmailSchema,
  otpCode: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit verification code sent to your email."),
  newPassword: z.string().min(8).max(1024),
  challengeToken: z.string().trim().max(2048).optional(),
});

export async function POST(request: Request) {
  const clientIp = extractRequestIp(request);
  if (!allowRequest("website-forgot-password-reset", 10, clientIp)) {
    return NextResponse.json(
      { ok: false, error: "Too many password reset attempts. Please wait a minute and try again." },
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

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Please complete all fields." },
      { status: 400 }
    );
  }

  const passwordErr = validateWebsitePassword(parsed.data.newPassword);
  if (passwordErr) {
    return NextResponse.json({ ok: false, error: passwordErr }, { status: 400 });
  }

  const admin = createWebsiteSignupAdmin();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "Password reset is unavailable right now. Please try again later." },
      { status: 503 }
    );
  }

  const account = await findWebsiteAccountByEmail(admin, parsed.data.email);
  if (!account.found) {
    return NextResponse.json(
      {
        ok: false,
        code: "ACCOUNT_NOT_FOUND",
        error: "No password account found for this email. Did you sign up using Google? Please use Continue with Google instead.",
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
        error: `This account uses ${account.providerLabel} sign-in (no password required). Click Continue with ${account.providerLabel} instead.`,
      },
      { status: 400 }
    );
  }

  const cookieStore = await cookies();
  const challengeToken =
    parsed.data.challengeToken || cookieStore.get(PASSWORD_RESET_OTP_COOKIE_NAME)?.value || "";

  const otpCheck = await verifyEmailOtpChallenge({
    challengeToken,
    email: account.contactEmail,
    code: parsed.data.otpCode,
    admin,
    expectedPurpose: "password_reset",
  });

  if (!otpCheck.valid) {
    return NextResponse.json(
      { ok: false, error: otpCheck.error || "Invalid or expired verification code." },
      { status: 400 }
    );
  }

  const { error: updateErr } = await admin.auth.admin.updateUserById(account.userId, {
    password: parsed.data.newPassword,
  });

  if (updateErr) {
    const isWeak = (updateErr as { code?: string }).code === "weak_password";
    return NextResponse.json(
      { ok: false, error: isWeak ? "Choose a stronger password and try again." : "Could not update your password. Please try again." },
      { status: isWeak ? 400 : 500 }
    );
  }

  const response = NextResponse.json({
    ok: true,
    message: "Your password has been reset. You can now sign in with your new password.",
  });
  response.cookies.delete(PASSWORD_RESET_OTP_COOKIE_NAME);
  return response;
}
