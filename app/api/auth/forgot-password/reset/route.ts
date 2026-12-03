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

  const cookieStore = await cookies();
  const challengeToken =
    parsed.data.challengeToken || cookieStore.get(PASSWORD_RESET_OTP_COOKIE_NAME)?.value || "";

  let account: Awaited<ReturnType<typeof findWebsiteAccountByEmail>>;
  try {
    account = await findWebsiteAccountByEmail(admin, parsed.data.email);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Password reset is unavailable right now. Please try again later." },
      { status: 503 }
    );
  }
  const otpCheck = await verifyEmailOtpChallenge({
    challengeToken,
    email: account.found ? account.contactEmail : parsed.data.email,
    code: parsed.data.otpCode,
    admin,
    expectedPurpose: "password_reset",
  });

  if (!otpCheck.valid || !account.found || account.socialOnly) {
    return NextResponse.json(
      { ok: false, error: "Invalid or expired verification code." },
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

  // Ensure app_metadata.myco_has_password = true is persisted (protects legacy accounts that also link Google/GitHub)
  try {
    const { data: refreshed } = await Promise.resolve(admin.auth.admin.getUserById(account.userId)).catch(() => ({
      data: null,
    }));
    const existingAppMeta = (refreshed?.user?.app_metadata || {}) as Record<string, unknown>;
    if (refreshed?.user && existingAppMeta.myco_has_password !== true) {
      await Promise.resolve(
        admin.auth.admin.updateUserById(account.userId, {
          app_metadata: {
            ...existingAppMeta,
            myco_has_password: true,
            myco_website_password_account: true,
            myco_contact_email: existingAppMeta.myco_contact_email || account.contactEmail,
          },
        })
      ).catch(() => undefined);
    }
  } catch {
    // Non-fatal metadata backfill after password update
  }

  const response = NextResponse.json({
    ok: true,
    message: "Your password has been reset. You can now sign in with your new password.",
  });
  response.cookies.delete(PASSWORD_RESET_OTP_COOKIE_NAME);
  return response;
}
