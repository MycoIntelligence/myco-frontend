import { createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { afterWebsiteAuth, getAccountIntent } from "@/lib/account-paths";
import {
  DEVICE_TRIAL_BLOCK_MESSAGE,
  checkWebsiteDeviceAllowance,
  getDeviceAllowanceHttpError,
  recordWebsiteDeviceSignup,
} from "@/lib/device-guard";
import {
  EMAIL_OTP_COOKIE_NAME,
  OtpDeliveryError,
  createEmailOtpChallenge,
  deliverEmailOtp,
  verifyEmailOtpChallenge,
} from "@/lib/email-otp";
import { canonicalizeEmail, escapeSqlLikePattern, isDisposableEmail } from "@/lib/email-policy";
import { findWebsiteAccountByEmail } from "@/lib/forgot-password";
import { accountEmailSchema } from "@/lib/schema";
import { verifyFirebaseIdToken } from "@/lib/firebase/server";
import { allowRequest, extractRequestIp, readJsonLimited, RequestTooLarge } from "@/lib/request-security";
import { createSupabaseServerClient, createWebsiteSignupAdmin } from "@/lib/supabase/server";

const WEBSITE_AUTH_DOMAIN = "myco-website.invalid";

const requestSchema = z.object({
  idToken: z.string().trim().min(20).max(8192),
  mode: z.enum(["login", "signup"]),
  intent: z.unknown().optional(),
  otpCode: z.string().trim().max(12).optional(),
  otpChallengeToken: z.string().trim().max(2048).optional(),
  deviceFingerprint: z.string().trim().max(256).optional(),
});

function buildWebsiteAuthEmail(contactEmail: string): string | null {
  const key = process.env.WEBSITE_LOGIN_NAMESPACE_KEY;
  return key ? `${createHmac("sha256", key).update(contactEmail).digest("hex")}@${WEBSITE_AUTH_DOMAIN}` : null;
}

function normalizeEmailValue(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function resolvePreservedContactEmail(params: {
  fallbackContactEmail: string;
  authEmail?: string | null;
  profileEmail?: string | null;
  appMeta?: Record<string, unknown>;
  userMeta?: Record<string, unknown>;
}): string {
  const canonicalFallback = canonicalizeEmail(params.fallbackContactEmail);
  const candidates = [
    normalizeEmailValue(params.appMeta?.myco_contact_email),
    normalizeEmailValue(params.profileEmail),
    normalizeEmailValue(
      params.authEmail && !params.authEmail.toLowerCase().endsWith(`@${WEBSITE_AUTH_DOMAIN}`)
        ? params.authEmail
        : ""
    ),
    normalizeEmailValue(params.userMeta?.myco_contact_email),
  ];
  return (
    candidates.find((candidate) => Boolean(candidate) && canonicalizeEmail(candidate) === canonicalFallback) ||
    params.fallbackContactEmail
  );
}

/** Resolves an existing Supabase Auth user and prepares missing Firebase/contact metadata updates. */
async function resolveExistingProfileSession(params: {
  admin: NonNullable<ReturnType<typeof createWebsiteSignupAdmin>>;
  userId: string;
  existingProfile: { user_id: string; full_name?: string | null; email?: string | null };
  fbUser: { uid: string; provider: string; fullName: string; avatarUrl: string };
  contactEmail: string;
}): Promise<{
  authEmail: string | null;
  resolvedName: string;
  pendingMetadataUpdate: Promise<unknown> | null;
}> {
  const { admin, userId, existingProfile, fbUser, contactEmail } = params;
  const { data: existingAuthUser, error: userFetchError } = await admin.auth.admin.getUserById(userId);
  if (userFetchError || !existingAuthUser?.user?.email) {
    return { authEmail: null, resolvedName: fbUser.fullName, pendingMetadataUpdate: null };
  }

  const existingMeta = (existingAuthUser.user.user_metadata || {}) as Record<string, unknown>;
  const existingName =
    typeof existingProfile.full_name === "string" && existingProfile.full_name.trim()
      ? existingProfile.full_name.trim()
      : typeof existingMeta.full_name === "string"
      ? existingMeta.full_name.trim()
      : "";
  const resolvedName = existingName || fbUser.fullName;

  const existingAppMeta = (existingAuthUser.user.app_metadata || {}) as Record<string, unknown>;
  const existingProvider = String(existingAppMeta.provider || "").toLowerCase();
  const existingProviders = Array.isArray(existingAppMeta.providers)
    ? existingAppMeta.providers.map((p) => String(p).toLowerCase())
    : [];
  const hasExistingSocialProvider =
    Boolean(existingMeta.firebase_uid || existingMeta.firebase_provider) ||
    [existingProvider, ...existingProviders].some((p) => p.includes("google") || p.includes("github"));
  const preservePasswordFlag =
    existingAppMeta.myco_has_password === true ||
    (!hasExistingSocialProvider && existingAppMeta.myco_has_password !== false);
  const canonicalTarget = canonicalizeEmail(contactEmail);
  const existingUserContact = normalizeEmailValue(existingMeta.myco_contact_email);
  const existingAppContact = normalizeEmailValue(existingAppMeta.myco_contact_email);
  const preservedContactEmail = resolvePreservedContactEmail({
    fallbackContactEmail: contactEmail,
    authEmail: existingAuthUser.user.email,
    profileEmail: existingProfile.email,
    appMeta: existingAppMeta,
    userMeta: existingMeta,
  });

  const needsMetadataUpdate =
    existingMeta.full_name !== resolvedName ||
    !existingUserContact ||
    canonicalizeEmail(existingUserContact) !== canonicalTarget ||
    !existingAppContact ||
    canonicalizeEmail(existingAppContact) !== canonicalTarget ||
    existingMeta.firebase_uid !== fbUser.uid ||
    existingMeta.firebase_provider !== fbUser.provider ||
    (preservePasswordFlag && existingAppMeta.myco_has_password !== true) ||
    (fbUser.avatarUrl && existingMeta.avatar_url !== fbUser.avatarUrl);

  const pendingMetadataUpdate = needsMetadataUpdate
    ? Promise.resolve(
        admin.auth.admin.updateUserById(userId, {
          app_metadata: {
            ...existingAppMeta,
            ...(preservePasswordFlag ? { myco_has_password: true } : {}),
            myco_website_password_account: true,
            myco_contact_email: preservedContactEmail,
          },
          user_metadata: {
            ...existingMeta,
            full_name: resolvedName,
            myco_contact_email: preservedContactEmail,
            ...(fbUser.avatarUrl ? { avatar_url: fbUser.avatarUrl } : {}),
            firebase_uid: fbUser.uid,
            firebase_provider: fbUser.provider,
          },
        })
      ).catch(() => undefined)
    : null;

  return {
    authEmail: existingAuthUser.user.email,
    resolvedName,
    pendingMetadataUpdate,
  };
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
  const emailCheck = accountEmailSchema.safeParse(contactEmail);
  if (!emailCheck.success || contactEmail.endsWith(`@${WEBSITE_AUTH_DOMAIN}`)) {
    return NextResponse.json(
      { ok: false, error: emailCheck.success ? "Enter a valid email address." : emailCheck.error.issues[0]?.message || "Enter a valid email address." },
      { status: 400 }
    );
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
      .ilike("email", escapeSqlLikePattern(contactEmail))
      .maybeSingle();

    if (!profileLookupError && !existingProfile && canonicalEmail !== contactEmail) {
      const canonicalRes = await admin
        .from("website_customer_data")
        .select("user_id, full_name, email")
        .ilike("email", escapeSqlLikePattern(canonicalEmail))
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

    if (!existingProfile?.user_id) {
      const fallbackAccount = await findWebsiteAccountByEmail(admin, contactEmail).catch(() => null);
      if (fallbackAccount?.found) {
        existingProfile = {
          user_id: fallbackAccount.userId,
          full_name: null,
          email: fallbackAccount.contactEmail,
        };
      }
    }

    const authMode = parsed.data.mode;
    if (authMode === "login" && !existingProfile?.user_id) {
      return NextResponse.json(
        {
          ok: false,
          code: "ACCOUNT_NOT_FOUND",
          error: `No Myco account found for ${contactEmail}. Please create an account first.`,
        },
        { status: 404 }
      );
    }

    if (authMode === "signup" && existingProfile?.user_id) {
      return NextResponse.json(
        {
          ok: false,
          code: "ACCOUNT_EXISTS",
          error: "An account already exists for this email address. Please sign in instead.",
        },
        { status: 409 }
      );
    }

    let authEmailForSession: string | null = null;
    let resolvedName = fbUser.fullName;
    let pendingMetadataUpdate: Promise<unknown> | null = null;

    const deviceFingerprint =
      parsed.data.deviceFingerprint || request.headers.get("x-myco-device-fp") || "";
    if (!existingProfile?.user_id) {
      const deviceCheck = await checkWebsiteDeviceAllowance({
        admin,
        deviceFingerprint,
        email: contactEmail,
      });
      if (!deviceCheck.allowed) {
        const { status, code, error } = getDeviceAllowanceHttpError(deviceCheck);
        return NextResponse.json({ ok: false, error, code }, { status });
      }
    }

    const cookieStore = await cookies();
    const submittedOtp = typeof parsed.data.otpCode === "string" ? parsed.data.otpCode.trim() : "";
    if (!submittedOtp) {
      if (!allowRequest("website-email-otp-send", 6, clientIp) || !allowRequest("website-email-otp-email", 5, canonicalEmail)) {
        return NextResponse.json(
          { ok: false, error: "Too many verification code requests. Please wait a minute and try again." },
          { status: 429 }
        );
      }
      const { code, challengeToken, expiresInSeconds } = await createEmailOtpChallenge(
        contactEmail,
        clientIp,
        { admin, purpose: "firebase" }
      );
      const isReturningLogin = Boolean(existingProfile?.user_id);
      const deliveryResult = await deliverEmailOtp({
        email: contactEmail,
        code,
        subject: isReturningLogin
          ? `${code} is your Myco sign-in code`
          : `${code} is your Myco verification code`,
        text: isReturningLogin
          ? `Your Myco sign-in verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not try to sign in, you can ignore this message.`
          : undefined,
      });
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
    const otpCheck = await verifyEmailOtpChallenge({
      challengeToken,
      email: contactEmail,
      code: submittedOtp,
      admin,
      expectedPurpose: "firebase",
    });
    if (!otpCheck.valid) {
      return NextResponse.json({ ok: false, error: otpCheck.error }, { status: 400 });
    }
    cookieStore.delete(EMAIL_OTP_COOKIE_NAME);

    if (existingProfile?.user_id) {
      const resolved = await resolveExistingProfileSession({
        admin,
        userId: existingProfile.user_id,
        existingProfile,
        fbUser,
        contactEmail,
      });
      if (!resolved.authEmail) {
        return NextResponse.json(
          { ok: false, error: "Unable to restore existing website account." },
          { status: 500 }
        );
      }

      authEmailForSession = resolved.authEmail;
      resolvedName = resolved.resolvedName;
      pendingMetadataUpdate = resolved.pendingMetadataUpdate;
    } else {
      const loginEmail = buildWebsiteAuthEmail(contactEmail);
      if (!loginEmail) {
        console.error("[api/auth/firebase] WEBSITE_LOGIN_NAMESPACE_KEY is missing.");
        return NextResponse.json(
          { ok: false, error: "Website authentication service is temporarily unavailable." },
          { status: 503 }
        );
      }

      const generatedPassword = `${randomBytes(24).toString("base64url")}Aa1!`;
      const { data: createdData, error: createError } = await admin.auth.admin.createUser({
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
        const isDuplicateAccount =
          createError.code === "user_already_exists" ||
          createError.code === "email_exists" ||
          createError.code === "23505" ||
          /duplicate key|idx_website_customer_data_canonical_email/i.test(createError.message || "");
        if (isDuplicateAccount) {
          return NextResponse.json(
            {
              ok: false,
              code: "ACCOUNT_EXISTS",
              error: "An account already exists for this email address. Please sign in instead.",
            },
            { status: 409 }
          );
        } else {
          return NextResponse.json(
            { ok: false, error: "We couldn't create your website account. Please try again." },
            { status: 500 }
          );
        }
      } else {
        const deviceRecord = await recordWebsiteDeviceSignup({
          admin,
          deviceFingerprint,
          email: contactEmail,
        });
        if (!deviceRecord.recorded) {
          console.error(
            "[api/auth/firebase] Device signup persistence failed after createUser; rolling back auth user:",
            deviceRecord.error
          );
          const createdUserId = createdData?.user?.id;
          if (createdUserId && typeof admin.auth?.admin?.deleteUser === "function") {
            await Promise.resolve(admin.auth.admin.deleteUser(createdUserId)).catch(() => undefined);
          }
          if (deviceRecord.blocked) {
            return NextResponse.json(
              {
                ok: false,
                code: "DEVICE_TRIAL_ALREADY_USED",
                error: deviceRecord.error || DEVICE_TRIAL_BLOCK_MESSAGE,
              },
              { status: 409 }
            );
          }
          return NextResponse.json(
            { ok: false, error: "We couldn't verify your device session. Please try again." },
            { status: 503 }
          );
        }
        authEmailForSession = loginEmail;
      }
    }

    if (!authEmailForSession) {
      return NextResponse.json(
        { ok: false, error: "Unable to initialize website session." },
        { status: 500 }
      );
    }

    if (pendingMetadataUpdate) {
      await pendingMetadataUpdate;
    }

    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: authEmailForSession,
    });

    const tokenHash = linkData?.properties?.hashed_token;
    if (linkError || !tokenHash) {
      return NextResponse.json(
        { ok: false, error: "Could not issue website login session. Please try again." },
        { status: 500 }
      );
    }

    const linkedUser = linkData?.user;
    const linkedAppMeta = (linkedUser?.app_metadata || {}) as Record<string, unknown>;
    const linkedUserMeta = (linkedUser?.user_metadata || {}) as Record<string, unknown>;
    const linkedAppContact = normalizeEmailValue(linkedAppMeta.myco_contact_email);
    const linkedCanonical = canonicalizeEmail(contactEmail);
    if (
      !pendingMetadataUpdate &&
      linkedUser?.id &&
      (!linkedAppContact || canonicalizeEmail(linkedAppContact) !== linkedCanonical)
    ) {
      const preservedLinkedContact = resolvePreservedContactEmail({
        fallbackContactEmail: contactEmail,
        authEmail: linkedUser.email,
        profileEmail: existingProfile?.email,
        appMeta: linkedAppMeta,
        userMeta: linkedUserMeta,
      });
      await Promise.resolve(
        admin.auth.admin.updateUserById(linkedUser.id, {
          app_metadata: {
            ...linkedAppMeta,
            ...(linkedAppMeta.myco_has_password === true ? { myco_has_password: true } : {}),
            myco_website_password_account: true,
            myco_contact_email: preservedLinkedContact,
          },
        })
      ).catch(() => undefined);
    }

    const { data: otpData, error: otpError } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: "magiclink",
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
