import { NextResponse } from "next/server";
import { z } from "zod";
import { checkWebsiteDeviceAllowance, getDeviceAllowanceHttpError } from "@/lib/device-guard";
import {
  EMAIL_OTP_COOKIE_NAME,
  OtpDeliveryError,
  createEmailOtpChallenge,
  deliverEmailOtp,
} from "@/lib/email-otp";
import { canonicalizeEmail, isDisposableEmail } from "@/lib/email-policy";
import { allowRequest, extractRequestIp, readJsonLimited, RequestTooLarge } from "@/lib/request-security";
import { accountEmailSchema } from "@/lib/schema";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";

const sendOtpSchema = z.object({
  email: accountEmailSchema,
  deviceFingerprint: z.string().trim().max(256).optional(),
});

export async function POST(request: Request) {
  const clientIp = extractRequestIp(request);
  if (!allowRequest("website-email-otp-send", 6, clientIp)) {
    return NextResponse.json(
      { ok: false, error: "Too many verification code requests from your network. Please wait a minute and try again." },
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

  const parsed = sendOtpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Enter a valid email address." },
      { status: 400 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const canonicalEmail = canonicalizeEmail(email);
  if (isDisposableEmail(email)) {
    return NextResponse.json(
      { ok: false, error: "Temporary or disposable email addresses are not permitted." },
      { status: 400 }
    );
  }
  if (!allowRequest("website-email-otp-email", 5, canonicalEmail)) {
    return NextResponse.json(
      { ok: false, error: "Too many verification code requests for this email. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  const admin = createWebsiteSignupAdmin();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: "Email verification is unavailable right now. Please try again later." },
      { status: 503 }
    );
  }

  let rawStatus: unknown;
  let rawErr: unknown;
  let canonicalStatusRes: { data?: unknown; error?: unknown };
  try {
    [{ data: rawStatus, error: rawErr }, canonicalStatusRes] = await Promise.all([
      admin.rpc("website_direct_signup_status", { contact_email: email }),
      canonicalEmail !== email
        ? admin.rpc("website_direct_signup_status", { contact_email: canonicalEmail })
        : Promise.resolve({ data: "ready" as const, error: null }),
    ]);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Accounts are unavailable right now. Please try again later." },
      { status: 503 }
    );
  }

  if (rawErr || canonicalStatusRes.error) {
    return NextResponse.json(
      { ok: false, error: "Accounts are unavailable right now. Please try again later." },
      { status: 503 }
    );
  }

  if (rawStatus === "exists" || canonicalStatusRes.data === "exists") {
    return NextResponse.json(
      { ok: false, error: "An account already exists for this email address. Please sign in instead." },
      { status: 409 }
    );
  }

  let deviceCheck: Awaited<ReturnType<typeof checkWebsiteDeviceAllowance>>;
  try {
    deviceCheck = await checkWebsiteDeviceAllowance({
      admin,
      deviceFingerprint: parsed.data.deviceFingerprint || request.headers.get("x-myco-device-fp"),
      email,
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Unable to verify device trial eligibility right now. Please try again shortly.", code: "DEVICE_CHECK_UNAVAILABLE" },
      { status: 503 }
    );
  }
  if (!deviceCheck.allowed) {
    const { status, code, error } = getDeviceAllowanceHttpError(deviceCheck);
    return NextResponse.json({ ok: false, error, code }, { status });
  }

  try {
    const { code, challengeToken, expiresInSeconds } = await createEmailOtpChallenge(email, clientIp, {
      admin,
      purpose: "signup",
    });
    const deliveryResult = await deliverEmailOtp({ email, code });

    const response = NextResponse.json({
      ok: true,
      challengeToken,
      expiresInSeconds,
      delivery: deliveryResult.delivery,
      ...(deliveryResult.devPreviewCode ? { devPreviewCode: deliveryResult.devPreviewCode } : {}),
      message:
        deliveryResult.delivery === "resend"
          ? `Verification code sent to ${email}.`
          : `Verification code ready for ${email}. Check server logs in local development.`,
    });

    response.cookies.set(EMAIL_OTP_COOKIE_NAME, challengeToken, {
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
    console.error("[api/auth/email-otp] Failed to issue OTP challenge:", err);
    return NextResponse.json(
      { ok: false, error: "Could not send verification code. Please try again later." },
      { status: 500 }
    );
  }
}
