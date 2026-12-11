import { cookies } from "next/headers";
import { getMycoDashboardUrl } from "@/lib/account-paths";
import { escapeSqlLikePattern } from "@/lib/email-policy";
import { createWebsiteSignupAdmin, getWebsiteCustomerSession } from "@/lib/supabase/server";
import { verifyLegacySyntheticEmail } from "@/lib/website-contact-email";

function extractContactEmail(user: {
  email?: string | null;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}): string {
  const rawAppMetaEmail = typeof user.app_metadata?.myco_contact_email === "string"
    ? user.app_metadata.myco_contact_email.trim().toLowerCase()
    : "";
  const rawAuthEmail = typeof user.email === "string" ? user.email.trim().toLowerCase() : "";
  if (rawAuthEmail && !rawAuthEmail.endsWith("@myco-website.invalid")) {
    return rawAuthEmail;
  }
  if (user.app_metadata?.myco_website_password_account === true && rawAppMetaEmail) {
    return rawAppMetaEmail;
  }
  return "";
}

async function checkDashboardOnboarded(
  contactEmail: string,
  accessToken: string,
  fallback?: {
    userId: string;
    isSyntheticWebsiteAccount: boolean;
    supabase: any;
    user: { email?: string | null; user_metadata?: Record<string, unknown> };
  },
): Promise<boolean> {
  let resolvedEmail = contactEmail;
  const admin = createWebsiteSignupAdmin();

  // Recover trusted email from website_customer_data or HMAC-verified synthetic address for legacy accounts.
  if (!resolvedEmail && fallback?.isSyntheticWebsiteAccount && fallback.userId) {
    try {
      const client = admin ?? fallback.supabase;
      const { data, error } = await client
        .from("website_customer_data")
        .select("email")
        .eq("user_id", fallback.userId)
        .limit(1)
        .maybeSingle();
      const dbEmail = typeof data?.email === "string" ? data.email.trim().toLowerCase() : "";
      if (!error && dbEmail && !dbEmail.endsWith("@myco-website.invalid")) {
        resolvedEmail = dbEmail;
      }
    } catch {
      // Fall through to HMAC / dashboard HTTP check.
    }
    if (!resolvedEmail) {
      resolvedEmail = verifyLegacySyntheticEmail(fallback.user);
    }
  }

  // Fast path: check Supabase customers table directly so profiles never stall on Render cold starts.
  if (admin && resolvedEmail) {
    try {
      const { data, error } = await admin
        .from("customers")
        .select("id, status")
        .ilike("contact_email", escapeSqlLikePattern(resolvedEmail))
        .neq("status", "revoked")
        .limit(1)
        .maybeSingle();
      if (!error) {
        return Boolean(data?.id);
      }
    } catch {
      // Fall through to dashboard HTTP check if Supabase lookup fails.
    }
  }

  const dashboardUrl = getMycoDashboardUrl();
  if (!dashboardUrl || !accessToken) return false;

  const isLocalDashboard = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(dashboardUrl);
  try {
    const response = await fetch(`${dashboardUrl}/api/v1/portal/onboarding-status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessToken }),
      signal: AbortSignal.timeout(isLocalDashboard ? 1500 : 1000),
      cache: "no-store",
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { onboarded?: boolean };
    return data?.onboarded === true;
  } catch {
    return false;
  }
}

export async function GET() {
  const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
  const cookieStore = await cookies();
  const workspaceActive = cookieStore
    .getAll()
    .some((cookie) => cookie.name === "myco_workspace_active" && cookie.value === "1");
  const dashboardUrl = getMycoDashboardUrl() || null;

  const session = await getWebsiteCustomerSession();
  if (!session) return Response.json({ profile: null, workspaceActive, dashboardUrl }, { headers });

  const { user, supabase, accessToken } = session;
  const metadataName = typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name.trim() : "";
  const contactEmail = extractContactEmail(user);
  const isSyntheticWebsiteAccount =
    typeof user.email === "string" &&
    user.email.trim().toLowerCase().endsWith("@myco-website.invalid") &&
    user.app_metadata?.myco_website_password_account === true;

  const onboardedPromise = checkDashboardOnboarded(contactEmail, accessToken, {
    userId: user.id,
    isSyntheticWebsiteAccount,
    supabase,
    user,
  });

  if (metadataName) {
    const onboarded = await onboardedPromise;
    return Response.json(
      { profile: { id: user.id, name: metadataName.slice(0, 100), onboarded }, workspaceActive, dashboardUrl },
      { headers }
    );
  }

  const [{ data }, onboarded] = await Promise.all([
    supabase.from("website_customer_data").select("full_name").eq("user_id", user.id).maybeSingle(),
    onboardedPromise,
  ]);
  const fullName = data?.full_name ?? metadataName;
  return Response.json({
    profile: {
      id: user.id,
      name: typeof fullName === "string" ? fullName.trim().slice(0, 100) : "",
      onboarded,
    },
    workspaceActive,
    dashboardUrl,
  }, { headers });
}
