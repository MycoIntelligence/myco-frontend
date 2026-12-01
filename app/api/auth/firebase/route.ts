import { createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { afterWebsiteAuth, getAccountIntent } from "@/lib/account-paths";
import {
  EMAIL_OTP_COOKIE_NAME,
  OtpDeliveryError,
  createEmailOtpChallenge,
  deliverEmailOtp,
  verifyEmailOtpChallenge,
} from "@/lib/email-otp";
import { canonicalizeEmail, isDisposableEmail } from "@/lib/email-policy";
import { verifyFirebaseIdToken } from "@/lib/firebase/server";
import { allowRequest, extractRequestIp, readJsonLimited, RequestTooLarge } from "@/lib/request-security";
import { createSupabaseServerClient, createWebsiteSignupAdmin } from "@/lib/supabase/server";

const WEBSITE_AUTH_DOMAIN = "myco-website.invalid";

const requestSchema = z.object({
  idToken: z.string().trim().min(20).max(8192),
  intent: z.unknown().optional(),
  otpCode: z.string().trim().max(12).optional(),
  otpChallengeToken: z.string().trim().max(2048).optional(),
});

function buildWebsiteAuthEmail(contactEmail: string): string | null {
  const key = process.env.WEBSITE_LOGIN_NAMESPACE_KEY;
  return key ? `${createHmac("sha256", key).update(contactEmail).digest("hex")}@${WEBSITE_AUTH_DOMAIN}` : null;
}

export async function POST(request: Request) {
  const clientIp = extractRequestIp(request);
  if (!allowRequest("website-firebase-auth", 30, clientIp)) {
    return NextResponse.json(
      { ok: false, error: "Too many sign-in attempts. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 16 * 1024);
  } catch (error) {
    if (error instanceof RequestTooLarge) {
      return NextResponse.json({ ok: false, error: "Request payload too large." }, { status: 413 });
    }
    return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "Firebase ID token is required." }, { status: 400 });
  }

  const [verified, supabase] = await Promise.all([
    verifyFirebaseIdToken(parsed.data.idToken),
    createSupabaseServerClient(),
  ]);
  if (!verified.valid) {
    return NextResponse.json({ ok: false, error: verified.error }, { status: 401 });
  }

  const admin = createWebsiteSignupAdmin();
  if (!admin || !supabase) {
    return NextResponse.json(
      { ok: false, error: "Website authentication service is unavailable right now." },
      { status: 503 }
    );
  }

  const fbUser = verified.user;
  const contactEmail = fbUser.email.toLowerCase();
  const canonicalEmail = canonicalizeEmail(contactEmail);
  if (contactEmail.endsWith(`@${WEBSITE_AUTH_DOMAIN}`)) {
    return NextResponse.json({ ok: false, error: "Enter a valid work email address." }, { status: 400 });
  }
  const needsOtpForUnverifiedGithub = fbUser.provider === "github.com" && !fbUser.emailVerified;
  if (!fbUser.emailVerified && !needsOtpForUnverifiedGithub) {
    return NextResponse.json(
      { ok: false, error: "Please verify your email address with Google or GitHub before signing in." },
      { status: 403 }
    );
  }
  if (isDisposableEmail(contactEmail)) {
    return NextResponse.json(
      { ok: false, error: "Temporary or disposable email addresses are not permitted." },
      { status: 400 }
    );
  }

  try {
    // Store in the existing public.website_customer_data table via Supabase Auth triggers
    let { data: existingProfile, error: profileLookupError } = await admin
      .from("website_customer_data")
      .select("user_id, full_name, email")
      .ilike("email", contactEmail)
      .maybeSingle();

    if (!profileLookupError && !existingProfile && canonicalEmail !== contactEmail) {
      const canonicalRes = await admin
        .from("website_customer_data")
        .select("user_id, full_name, email")
        .ilike("email", canonicalEmail)
        .maybeSingle();
      existingProfile = canonicalRes.data;
      profileLookupError = canonicalRes.error;
    }

    if (!profileLookupError && !existingProfile && typeof (admin as any).rpc === "function") {
      try {
        const rpcRes = await (admin as any).rpc("find_website_customer_by_canonical_email", {
          contact_email: contactEmail,
        });
        const match = Array.isArray(rpcRes?.data) ? rpcRes.data[0] : rpcRes?.data;
        if (!rpcRes?.error && match?.user_id) {
          existingProfile = match;
        }
      } catch {
        // Ignore if helper RPC has not been migrated yet
      }
    }

    if (profileLookupError) {
      return NextResponse.json(
        { ok: false, error: "Unable to verify existing customer record." },
        { status: 500 }
      );
    }

    let authEmailForSession: string | null = null;
    let resolvedName = fbUser.fullName;
    let pendingMetadataUpdate: Promise<unknown> | null = null;

    if (existingProfile?.user_id && !needsOtpForUnverifiedGithub) {
      const { data: existingAuthUser, error: userFetchError } = await admin.auth.admin.getUserById(
        existingProfile.user_id
      );
      if (userFetchError || !existingAuthUser?.user?.email) {
        return NextResponse.json(
          { ok: false, error: "Unable to restore existing website account." },
          { status: 500 }
        );
      }

      authEmailForSession = existingAuthUser.user.email;
      const existingMeta = (existingAuthUser.user.user_metadata || {}) as Record<string, unknown>;
      const existingName =
        typeof existingProfile.full_name === "string" && existingProfile.full_name.trim()
          ? existingProfile.full_name.trim()
          : typeof existingMeta.full_name === "string"
          ? existingMeta.full_name.trim()
          : "";
      resolvedName = existingName || fbUser.fullName;

      const existingAppMeta = (existingAuthUser.user.app_metadata || {}) as Record<string, unknown>;
      const needsMetadataUpdate =
        existingMeta.full_name !== resolvedName ||
        existingMeta.myco_contact_email !== contactEmail ||
        existingAppMeta.myco_contact_email !== contactEmail ||
        existingMeta.firebase_uid !== fbUser.uid ||
        existingMeta.firebase_provider !== fbUser.provider ||
        (fbUser.avatarUrl && existingMeta.avatar_url !== fbUser.avatarUrl);

      if (needsMetadataUpdate) {
        pendingMetadataUpdate = Promise.resolve(
          admin.auth.admin.updateUserById(existingProfile.user_id, {
            app_metadata: {
              ...existingAppMeta,
              myco_website_password_account: true,
              myco_contact_email: contactEmail,
            },
            user_metadata: {
              ...existingMeta,
              full_name: resolvedName,
              myco_contact_email: contactEmail,
              ...(fbUser.avatarUrl ? { avatar_url: fbUser.avatarUrl } : {}),
              firebase_uid: fbUser.uid,
              firebase_provider: fbUser.provider,
            },
          })
        ).catch(() => undefined);
      }
    } else {
      const cookieStore = await cookies();
      const submittedOtp = typeof parsed.data.otpCode === "string" ? parsed.data.otpCode.trim() : "";
      if (!submittedOtp) {
        if (!allowRequest("website-email-otp-send", 6, clientIp)) {
          return NextResponse.json(
            { ok: false, error: "Too many verification code requests. Please wait a minute and try again." },
            { status: 429 }
          );
        }
        const { code, challengeToken, expiresInSeconds } = createEmailOtpChallenge(contactEmail, clientIp);
        const deliveryResult = await deliverEmailOtp({ email: contactEmail, code });
        const otpResponse = NextResponse.json({
          ok: true,
          requiresOtp: true,
          email: contactEmail,
          provider: fbUser.provider,
          challengeToken,
          expiresInSeconds,
          delivery: deliveryResult.delivery,
          ...(deliveryResult.devPreviewCode ? { devPreviewCode: deliveryResult.devPreviewCode } : {}),
          message:
            deliveryResult.delivery === "resend"
              ? `Verification code sent to ${contactEmail}.`
              : `Verification code ready for ${contactEmail}. Check server logs in local development.`,
        });
        otpResponse.cookies.set(EMAIL_OTP_COOKIE_NAME, challengeToken, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          maxAge: expiresInSeconds,
          path: "/",
        });
        return otpResponse;
      }

      const challengeToken =
        (typeof parsed.data.otpChallengeToken === "string" ? parsed.data.otpChallengeToken : "") ||
        cookieStore.get(EMAIL_OTP_COOKIE_NAME)?.value ||
        "";
      const otpCheck = verifyEmailOtpChallenge({
        challengeToken,
        email: contactEmail,
        code: submittedOtp,
      });
      if (!otpCheck.valid) {
        return NextResponse.json({ ok: false, error: otpCheck.error }, { status: 400 });
      }
      cookieStore.delete(EMAIL_OTP_COOKIE_NAME);

      if (existingProfile?.user_id) {
        authEmailForSession = (await admin.auth.admin.getUserById(existingProfile.user_id)).data?.user?.email || null;
      } else {
        const loginEmail = buildWebsiteAuthEmail(contactEmail);
        if (!loginEmail) {
          return NextResponse.json(
            { ok: false, error: "Website login namespace key is not configured." },
            { status: 503 }
          );
        }

        const generatedPassword = `${randomBytes(24).toString("base64url")}Aa1!`;
        const { error: createError } = await admin.auth.admin.createUser({
          email: loginEmail,
          password: generatedPassword,
          email_confirm: true,
          app_metadata: { myco_website_password_account: true, myco_contact_email: contactEmail },
          user_metadata: {
            full_name: fbUser.fullName,
            myco_contact_email: contactEmail,
            canonical_email: canonicalEmail,
            signup_ip: clientIp,
            ...(fbUser.avatarUrl ? { avatar_url: fbUser.avatarUrl } : {}),
            firebase_uid: fbUser.uid,
            firebase_provider: fbUser.provider,
          },
        });

        if (createError) {
          if (createError.code === "user_already_exists" || createError.code === "email_exists") {
            authEmailForSession = loginEmail;
          } else {
            return NextResponse.json(
              { ok: false, error: "We couldn't create your website account. Please try again." },
              { status: 500 }
            );
          }
        } else {
          authEmailForSession = loginEmail;
        }
      }
    }

    if (!authEmailForSession) {
      return NextResponse.json(
        { ok: false, error: "Unable to initialize website session." },
        { status: 500 }
      );
    }

    const [{ data: linkData, error: linkError }] = await Promise.all([
      admin.auth.admin.generateLink({
        type: "magiclink",
        email: authEmailForSession,
      }),
      pendingMetadataUpdate,
    ]);

    const tokenHash = linkData?.properties?.hashed_token;
    if (linkError || !tokenHash) {
      return NextResponse.json(
        { ok: false, error: "Could not issue website login session. Please try again." },
        { status: 500 }
      );
    }

    const linkedUser = linkData?.user;
    if (
      linkedUser?.id &&
      linkedUser.app_metadata?.myco_contact_email !== contactEmail
    ) {
      await Promise.resolve(
        admin.auth.admin.updateUserById(linkedUser.id, {
          app_metadata: {
            ...(linkedUser.app_metadata || {}),
            myco_website_password_account: true,
            myco_contact_email: contactEmail,
          },
        })
      ).catch(() => undefined);
    }

    const { data: otpData, error: otpError } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: "email",
    });
    if (otpError || !otpData?.session) {
      return NextResponse.json(
        { ok: false, error: "Failed to establish authenticated website session." },
        { status: 500 }
      );
    }

    const intent = getAccountIntent(parsed.data.intent);
    return NextResponse.json({
      ok: true,
      redirectTo: afterWebsiteAuth(intent),
      profile: {
        name: resolvedName,
        email: contactEmail,
      },
    });
  } catch (error) {
    if (error instanceof OtpDeliveryError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.statusCode }
      );
    }
    console.error("[api/auth/firebase] Unexpected sign-in error:", error);
    return NextResponse.json(
      { ok: false, error: "Unexpected error during sign-in. Please try again." },
      { status: 500 }
    );
  }
}
