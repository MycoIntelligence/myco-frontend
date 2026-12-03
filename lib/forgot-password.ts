import { createHmac } from "node:crypto";
import { canonicalizeEmail, escapeSqlLikePattern } from "@/lib/email-policy";
import { createWebsiteSignupAdmin } from "@/lib/supabase/server";
import { verifyLegacySyntheticEmail } from "@/lib/website-contact-email";

export const PASSWORD_RESET_OTP_COOKIE_NAME = "myco_reset_otp";

export type WebsiteAccountLookupResult =
  | { found: false }
  | { found: true; socialOnly: true; providerLabel: string; userId: string; contactEmail: string }
  | { found: true; socialOnly: false; userId: string; contactEmail: string };

/** Checks password requirements consistent with website signup rules. */
export function validateWebsitePassword(password: string): string | null {
  if (password.length < 8) {
    return "Use at least 8 characters for your password.";
  }
  if (!/[A-Z]/.test(password)) {
    return "Include at least one uppercase letter in your password.";
  }
  if (!/[\p{P}\p{S}]/u.test(password)) {
    return "Include at least one special character in your password.";
  }
  if (new TextEncoder().encode(password).length > 72) {
    return "Your password is too long. Use fewer characters and try again.";
  }
  return null;
}

/** Resolves a website account in Supabase Auth and identifies whether it uses email+password or social sign-in. */
export async function findWebsiteAccountByEmail(
  admin: NonNullable<ReturnType<typeof createWebsiteSignupAdmin>>,
  rawEmail: string
): Promise<WebsiteAccountLookupResult> {
  const email = rawEmail.trim().toLowerCase();
  const canonical = canonicalizeEmail(email);

  let { data: existingProfile, error } = await admin
    .from("website_customer_data")
    .select("user_id, email")
    .ilike("email", escapeSqlLikePattern(email))
    .maybeSingle();

  if (!error && !existingProfile && canonical !== email) {
    const canonicalRes = await admin
      .from("website_customer_data")
      .select("user_id, email")
      .ilike("email", escapeSqlLikePattern(canonical))
      .maybeSingle();
    existingProfile = canonicalRes.data;
    error = canonicalRes.error;
  }

  if (!error && !existingProfile && typeof (admin as unknown as { rpc?: unknown }).rpc === "function") {
    try {
      const rpcRes = await (admin as unknown as {
        rpc: (fn: string, args: Record<string, string>) => Promise<{ data: unknown; error: unknown }>;
      }).rpc("find_website_customer_by_canonical_email", { contact_email: email });
      const match = Array.isArray(rpcRes?.data)
        ? (rpcRes.data[0] as { user_id?: string; email?: string } | undefined)
        : (rpcRes?.data as { user_id?: string; email?: string } | null);
      if (!rpcRes?.error && match?.user_id) {
        existingProfile = { user_id: match.user_id, email: match.email || email };
      }
    } catch {
      // Optional helper RPC may not be migrated in every environment
    }
  }

  let resolvedAuthUser: {
    id: string;
    email?: string | null;
    user_metadata?: Record<string, unknown>;
    app_metadata?: Record<string, unknown>;
    identities?: Array<{ provider?: string | null }>;
  } | null = null;

  if (!error && !existingProfile?.user_id) {
    const namespaceKey = process.env.WEBSITE_LOGIN_NAMESPACE_KEY;
    const expectedAuthEmail = namespaceKey
      ? `${createHmac("sha256", namespaceKey).update(email).digest("hex")}@myco-website.invalid`
      : null;
    const expectedCanonicalAuthEmail =
      namespaceKey && canonical !== email
        ? `${createHmac("sha256", namespaceKey).update(canonical).digest("hex")}@myco-website.invalid`
        : null;

    // Fast indexed RPC lookup on auth.users (avoids scanning thousands of rows via listUsers)
    if (typeof (admin as unknown as { rpc?: unknown }).rpc === "function") {
      try {
        const rpcRes = await (admin as unknown as {
          rpc: (fn: string, args: Record<string, string | null>) => Promise<{ data: unknown; error: unknown }>;
        }).rpc("find_website_auth_user_for_reset", {
          contact_email: email,
          canonical_contact_email: canonical,
          hmac_auth_email: expectedAuthEmail,
          canonical_hmac_auth_email: expectedCanonicalAuthEmail,
        });
        const match = Array.isArray(rpcRes?.data)
          ? (rpcRes.data[0] as {
              user_id?: string;
              auth_email?: string;
              user_metadata?: Record<string, unknown>;
              app_metadata?: Record<string, unknown>;
            } | undefined)
          : (rpcRes?.data as {
              user_id?: string;
              auth_email?: string;
              user_metadata?: Record<string, unknown>;
              app_metadata?: Record<string, unknown>;
            } | null);
        if (!rpcRes?.error && match?.user_id) {
          const matchAppMeta = match.app_metadata || {};
          const matchUserMeta = match.user_metadata || {};
          const trustedAppEmail =
            typeof matchAppMeta.myco_contact_email === "string"
              ? matchAppMeta.myco_contact_email.trim().toLowerCase()
              : "";
          const trustedLegacyEmail = verifyLegacySyntheticEmail({
            email: match.auth_email,
            user_metadata: matchUserMeta,
          });
          const rawAuthEmail = typeof match.auth_email === "string" ? match.auth_email.trim().toLowerCase() : "";
          const trustedContact =
            trustedAppEmail ||
            trustedLegacyEmail ||
            (rawAuthEmail && !rawAuthEmail.endsWith("@myco-website.invalid") ? rawAuthEmail : email);

          resolvedAuthUser = {
            id: match.user_id,
            email: match.auth_email || email,
            user_metadata: matchUserMeta,
            app_metadata: matchAppMeta,
          };
          existingProfile = { user_id: match.user_id, email: trustedContact };
        }
      } catch {
        // Optional helper RPC may not be migrated yet in legacy environments
      }
    }

    // Bounded single-page fallback when auth lookup RPC is absent
    if (!existingProfile?.user_id) {
      const listUsersFn = (admin.auth.admin as unknown as {
        listUsers?: (params?: { page?: number; perPage?: number }) => Promise<{
          data?: { users?: Array<NonNullable<typeof resolvedAuthUser>> };
          error?: unknown;
        }>;
      }).listUsers;
      if (typeof listUsersFn === "function") {
        try {
          const listRes = await listUsersFn({ page: 1, perPage: 100 });
          const users = listRes?.data?.users;
          if (Array.isArray(users) && users.length > 0) {
            const matched = users.find((u) => {
              const uEmail = typeof u.email === "string" ? u.email.trim().toLowerCase() : "";
              const appContact =
                typeof u.app_metadata?.myco_contact_email === "string"
                  ? u.app_metadata.myco_contact_email.trim().toLowerCase()
                  : "";
              const verifiedLegacy = verifyLegacySyntheticEmail(u);
              return (
                uEmail === email ||
                (canonical !== email && uEmail === canonical) ||
                (uEmail !== "" && canonicalizeEmail(uEmail) === canonical) ||
                (expectedAuthEmail !== null && uEmail === expectedAuthEmail) ||
                (expectedCanonicalAuthEmail !== null && uEmail === expectedCanonicalAuthEmail) ||
                appContact === email ||
                (appContact !== "" && canonicalizeEmail(appContact) === canonical) ||
                verifiedLegacy === email ||
                (verifiedLegacy !== "" && canonicalizeEmail(verifiedLegacy) === canonical)
              );
            });
            if (matched?.id) {
              const matchedAppContact =
                typeof matched.app_metadata?.myco_contact_email === "string"
                  ? matched.app_metadata.myco_contact_email.trim().toLowerCase()
                  : "";
              const matchedLegacy = verifyLegacySyntheticEmail(matched);
              const matchedEmail = typeof matched.email === "string" ? matched.email.trim().toLowerCase() : "";
              const trustedMatchedEmail =
                matchedAppContact ||
                matchedLegacy ||
                (matchedEmail && !matchedEmail.endsWith("@myco-website.invalid") ? matchedEmail : email);
              resolvedAuthUser = matched;
              existingProfile = { user_id: matched.id, email: trustedMatchedEmail };
            }
          }
        } catch {
          // Ignore fallback lookup errors
        }
      }
    }
  }

  if (error || !existingProfile?.user_id) {
    return { found: false };
  }

  if (!resolvedAuthUser) {
    const { data: userRes, error: userErr } = await admin.auth.admin.getUserById(existingProfile.user_id);
    if (userErr || !userRes?.user) {
      return { found: false };
    }
    resolvedAuthUser = userRes.user;
  }

  const user = resolvedAuthUser;
  const userMeta = (user.user_metadata || {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
  const firebaseProvider =
    typeof userMeta.firebase_provider === "string" ? userMeta.firebase_provider.toLowerCase() : "";
  const appProvider = typeof appMeta.provider === "string" ? appMeta.provider.toLowerCase() : "";
  const appProviders = Array.isArray(appMeta.providers)
    ? appMeta.providers.map((p) => String(p).toLowerCase())
    : [];
  const identityProviders = Array.isArray(user.identities)
    ? user.identities.map((id) => String(id?.provider || "").toLowerCase())
    : [];
  const allProviders = [firebaseProvider, appProvider, ...appProviders, ...identityProviders].filter(Boolean);
  const hasGoogle = allProviders.some((p) => p.includes("google"));
  const hasGithub = allProviders.some((p) => p.includes("github"));
  const isSocialOnly = Boolean(
    appMeta.myco_has_password !== true &&
      ((userMeta.firebase_uid && firebaseProvider) || hasGoogle || hasGithub)
  );
  const contactEmail =
    (typeof existingProfile.email === "string" && !existingProfile.email.endsWith("@myco-website.invalid")
      ? existingProfile.email.trim().toLowerCase()
      : email);

  if (isSocialOnly) {
    const providerLabel = hasGithub && !hasGoogle ? "GitHub" : "Google";
    return {
      found: true,
      socialOnly: true,
      providerLabel,
      userId: user.id,
      contactEmail,
    };
  }

  return {
    found: true,
    socialOnly: false,
    userId: user.id,
    contactEmail,
  };
}
