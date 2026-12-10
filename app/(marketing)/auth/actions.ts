"use server";

import { createHmac } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { afterWebsiteAuth, getAccountIntent } from "@/lib/account-paths";
import { DEVICE_TRIAL_BLOCK_MESSAGE, checkWebsiteDeviceAllowance, recordWebsiteDeviceSignup } from "@/lib/device-guard";
import { EMAIL_OTP_COOKIE_NAME, LOGIN_OTP_COOKIE_NAME, verifyEmailOtpChallenge } from "@/lib/email-otp";
import { canonicalizeEmail, isDisposableEmail } from "@/lib/email-policy";
import { findWebsiteAccountByEmail } from "@/lib/forgot-password";
import { accountEmailSchema } from "@/lib/schema";
import { allowRequest, extractRequestIpFromHeaders } from "@/lib/request-security";
import { createSupabaseServerClient, createWebsiteSignupAdmin } from "@/lib/supabase/server";
import { clearWorkspaceCookieInStore, deleteWebsiteSessionCookiesFromStore } from "@/lib/website-auth-cookies";

type AccountActionState = { error?: string };

const signInFields = z.object({
  email: accountEmailSchema,
  password: z.string().min(1, "Enter your password.").max(1024),
});
const signUpFields = signInFields.extend({
  fullName: z.string().trim().min(1, "Enter your full name.").max(100),
  password: z.string().min(8, "Use at least 8 characters for your password.")
    .regex(/[A-Z]/, "Include at least one uppercase letter in your password.")
    .regex(/[\p{P}\p{S}]/u, "Include at least one special character in your password.")
    .refine(
    (password) => new TextEncoder().encode(password).length <= 72,
    "Your password is too long. Use fewer characters and try again.",
  ),
});
const unavailable = { error: "Accounts are unavailable right now. Please try again later." };
const signupFailed = { error: "We couldn’t create this account. If you already have one, sign in." };
const websiteAuthDomain = "myco-website.invalid";

function websiteLoginEmail(email: string) {
  const key = process.env.WEBSITE_LOGIN_NAMESPACE_KEY;
  return key ? `${createHmac("sha256", key).update(email).digest("hex")}@${websiteAuthDomain}` : null;
}

export async function submitCredentials(
  mode: "signup" | "login",
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const credentials = { email: formData.get("email"), password: formData.get("password") };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return unavailable;

  if (mode === "signup") {
    const fields = signUpFields.safeParse({ ...credentials, fullName: formData.get("fullName") });
    if (!fields.success) return { error: fields.error.issues[0].message };

    const clientIp = extractRequestIpFromHeaders(await headers());

    const admin = createWebsiteSignupAdmin();
    if (!admin) return unavailable;
    if (!allowRequest("website-signup", 20, clientIp)) {
      return { error: "Too many signup attempts. Please try again in a minute." };
    }

    const { password, fullName } = fields.data;
    const email = fields.data.email.toLowerCase();
    const canonicalEmail = canonicalizeEmail(email);
    if (email.endsWith(`@${websiteAuthDomain}`)) return { error: "Enter a valid email address." };
    if (isDisposableEmail(email)) return { error: "Temporary or disposable email addresses are not permitted." };

    const cookieStore = await cookies();
    const challengeToken =
      (typeof formData.get("otpChallengeToken") === "string" ? String(formData.get("otpChallengeToken")) : "") ||
      cookieStore.get(EMAIL_OTP_COOKIE_NAME)?.value ||
      "";
    const otpCode = typeof formData.get("otpCode") === "string" ? String(formData.get("otpCode")).trim() : "";

    const otpCheck = await verifyEmailOtpChallenge({
      challengeToken,
      email,
      code: otpCode,
      admin,
      expectedPurpose: "signup",
    });
    if (!otpCheck.valid) {
      return { error: otpCheck.error };
    }

    const loginEmail = websiteLoginEmail(email);
    if (!loginEmail) return unavailable;

    const deviceFingerprint = String(formData.get("deviceFingerprint") ?? "");
    const deviceCheck = await checkWebsiteDeviceAllowance({
      admin,
      deviceFingerprint,
      email,
    });
    if (!deviceCheck.allowed) {
      return { error: deviceCheck.error };
    }

    const [{ data: signupStatus, error: setupError }, canonicalStatusRes] = await Promise.all([
      admin.rpc("website_direct_signup_status", { contact_email: email }),
      canonicalEmail !== email
        ? admin.rpc("website_direct_signup_status", { contact_email: canonicalEmail })
        : Promise.resolve({ data: "ready" as const, error: null }),
    ]);
    if (setupError || !signupStatus || canonicalStatusRes.error) return unavailable;
    if (signupStatus === "exists" || canonicalStatusRes.data === "exists") return signupFailed;

    const { data: createdData, error } = await admin.auth.admin.createUser({
      email: loginEmail,
      password,
      email_confirm: true,
      app_metadata: { myco_website_password_account: true, myco_has_password: true, myco_contact_email: email },
      user_metadata: {
        full_name: fullName,
        myco_contact_email: email,
        canonical_email: canonicalEmail,
        signup_ip: clientIp,
      },
    });

    if (error) {
      if (error.code === "weak_password") {
        return { error: "Choose a stronger password and try again." };
      }
      if (
        error.code === "user_already_exists" ||
        error.code === "email_exists" ||
        error.code === "23505" ||
        /duplicate key|idx_website_customer_data_canonical_email/i.test(error.message || "")
      ) {
        return signupFailed;
      }
      return { error: "We couldn’t create your account. Please try again shortly." };
    }
    const deviceRecord = await recordWebsiteDeviceSignup({ admin, deviceFingerprint, email });
    if (!deviceRecord.recorded) {
      console.error(
        "[auth/actions] Device signup persistence failed after createUser; rolling back auth user:",
        deviceRecord.error
      );
      const createdUserId = createdData?.user?.id;
      if (createdUserId && typeof admin.auth?.admin?.deleteUser === "function") {
        await Promise.resolve(admin.auth.admin.deleteUser(createdUserId)).catch(() => undefined);
      }
      return {
        error: deviceRecord.blocked
          ? deviceRecord.error || DEVICE_TRIAL_BLOCK_MESSAGE
          : "We couldn’t verify your device session. Please try again.",
      };
    }
    cookieStore.delete(EMAIL_OTP_COOKIE_NAME);
    const { data: { session }, error: signInError } = await supabase.auth.signInWithPassword({
      email: loginEmail,
      password,
    });
    if (signInError || !session) {
      return { error: "Your account was created. Sign in with your email and password to continue." };
    }
  } else {
    const clientIp = extractRequestIpFromHeaders(await headers());
    if (!allowRequest("website-login", 20, clientIp)) {
      return { error: "Too many sign-in attempts. Please try again in a minute." };
    }

    const fields = signInFields.safeParse(credentials);
    if (!fields.success) return { error: fields.error.issues[0].message };

    const email = fields.data.email.toLowerCase();
    const canonicalEmail = canonicalizeEmail(email);
    const { password } = fields.data;
    if (email.endsWith(`@${websiteAuthDomain}`)) return { error: "Your email or password is incorrect." };
    if (!allowRequest("website-login-email", 10, canonicalEmail)) {
      return { error: "Too many sign-in attempts. Please try again in a minute." };
    }

    const cookieStore = await cookies();
    const clearStaleLoginSession = async () => {
      const allCookies = typeof cookieStore.getAll === "function" ? cookieStore.getAll() : [];
      if (!allCookies.some((cookie) => cookie.name.startsWith("sb-"))) return;
      await Promise.race([
        supabase.auth.signOut({ scope: "local" }).catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, 350)),
      ]);
      for (const cookie of allCookies) {
        if (cookie.name.startsWith("sb-")) {
          cookieStore.delete(cookie.name);
        }
      }
    };

    const admin = createWebsiteSignupAdmin();
    const otpCodeRaw = formData.get("otpCode");
    const otpCode = typeof otpCodeRaw === "string" ? otpCodeRaw.trim() : "";
    if (!/^\d{6}$/.test(otpCode)) {
      await clearStaleLoginSession();
      return { error: "Enter the 6-digit verification code sent to your email." };
    }

    if (!admin) {
      await clearStaleLoginSession();
      return { error: "Email verification is temporarily unavailable. Please try again later." };
    }

    const otpTokenRaw = formData.get("otpChallengeToken");
    const otpChallengeToken =
      (typeof otpTokenRaw === "string" ? otpTokenRaw.trim() : "") ||
      cookieStore.get(LOGIN_OTP_COOKIE_NAME)?.value ||
      "";
    const otpCheck = await verifyEmailOtpChallenge({
      challengeToken: otpChallengeToken,
      email,
      code: otpCode,
      admin,
      expectedPurpose: "login",
    });
    if (!otpCheck.valid) {
      await clearStaleLoginSession();
      return { error: otpCheck.error };
    }
    cookieStore.delete(LOGIN_OTP_COOKIE_NAME);

    const loginEmail = websiteLoginEmail(email);
    let authResult = await supabase.auth.signInWithPassword({ email: loginEmail ?? email, password });
    // Accounts created before direct signup still use their original Auth email.
    if (loginEmail && authResult.error?.code === "invalid_credentials") {
      authResult = await supabase.auth.signInWithPassword({ email, password });
    }
    // Support Gmail dot / +tag canonical variants whose password hash was keyed by stored contact email.
    if (authResult.error?.code === "invalid_credentials") {
      const account = await findWebsiteAccountByEmail(admin, email).catch(() => null);
      if (account?.found && account.contactEmail !== email) {
        const canonicalHashed = websiteLoginEmail(account.contactEmail);
        for (const candidate of [canonicalHashed, account.contactEmail].filter((v): v is string => Boolean(v))) {
          authResult = await supabase.auth.signInWithPassword({ email: candidate, password });
          if (!authResult.error || authResult.error.code !== "invalid_credentials") {
            break;
          }
        }
      }
    }
    const { data: loginData, error } = authResult;
    if (error?.code === "email_not_confirmed") {
      return { error: "Confirm your email with the link we sent, then sign in." };
    }
    if (error?.code === "invalid_credentials") {
      return { error: "Your email or password is incorrect." };
    }
    if (error) return { error: "We couldn’t sign you in. Please try again shortly." };

    const signedInUser = loginData?.user;
    const existingContactEmail =
      typeof signedInUser?.app_metadata?.myco_contact_email === "string"
        ? signedInUser.app_metadata.myco_contact_email.trim().toLowerCase()
        : "";
    const sameCanonicalContact =
      Boolean(existingContactEmail) && canonicalizeEmail(existingContactEmail) === canonicalizeEmail(email);
    if (
      signedInUser?.id &&
      (signedInUser.app_metadata?.myco_has_password !== true ||
        (signedInUser.email?.endsWith(`@${websiteAuthDomain}`) && !sameCanonicalContact))
    ) {
      await Promise.resolve(
        admin.auth.admin.updateUserById(signedInUser.id, {
          app_metadata: {
            ...(signedInUser.app_metadata || {}),
            myco_has_password: true,
            myco_website_password_account: true,
            myco_contact_email: existingContactEmail || email,
          },
        })
      ).catch(() => undefined);
      await Promise.resolve(supabase.auth.refreshSession()).catch(() => undefined);
    }
  }

  redirect(afterWebsiteAuth(getAccountIntent(formData.get("intent"))));
}

export async function confirmEmail(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const token = formData.get("token");
  const code = formData.get("code");
  const validToken = typeof token === "string" && token.length > 0 && token.length <= 512;
  const validCode = typeof code === "string" && code.length > 0 && code.length <= 512;
  if ((!validToken && !validCode) || (validToken && validCode)) {
    return { error: "This confirmation link is invalid." };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return unavailable;

  const { data, error } = validToken
    ? await supabase.auth.verifyOtp({ token_hash: token, type: "email" })
    : await supabase.auth.exchangeCodeForSession(code as string);
  if (error || !data.session) {
    return { error: "This confirmation link is invalid or has expired. If you already confirmed your email, sign in." };
  }

  redirect(afterWebsiteAuth(getAccountIntent(data.user?.user_metadata.onboarding_intent)));
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    await Promise.race([
      supabase.auth.signOut({ scope: "local" }).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 350)),
    ]);
  }
  const cookieStore = await cookies();
  const reqHeaders = await headers();
  deleteWebsiteSessionCookiesFromStore(cookieStore);
  clearWorkspaceCookieInStore(cookieStore, [
    reqHeaders.get("x-forwarded-host"),
    reqHeaders.get("host"),
  ]);
  redirect("/?signed_out=1");
}
