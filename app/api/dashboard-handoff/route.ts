import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDashboardEntryUrl, getMycoDashboardUrl, trialLoginHref } from "@/lib/account-paths";
import { createWebsiteSignupAdmin, getWebsiteCustomerSession } from "@/lib/supabase/server";
import {
  clearWorkspaceCookieInStore,
  deleteWebsiteSessionCookiesFromStore,
} from "@/lib/website-auth-cookies";
import { verifyLegacySyntheticEmail } from "@/lib/website-contact-email";

function isMissingAuthUserError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const status = "status" in error ? Number((error as { status?: unknown }).status) : NaN;
  const code = "code" in error ? String((error as { code?: unknown }).code || "") : "";
  const message = "message" in error ? String((error as { message?: unknown }).message || "") : "";
  return status === 404 || code === "user_not_found" || /user not found/i.test(message);
}

export async function GET(request: Request) {
  const noStoreHeaders = { "Cache-Control": "private, no-store" };
  const dashboardUrl = getMycoDashboardUrl();
  const sessionResult = await getWebsiteCustomerSession();
  if (!sessionResult) {
    const fallbackTarget = dashboardUrl ? getDashboardEntryUrl(dashboardUrl) : new URL(trialLoginHref, request.url);
    return NextResponse.redirect(fallbackTarget, { headers: noStoreHeaders });
  }

  if (!dashboardUrl) {
    console.error("[api/dashboard-handoff] Dashboard redirect URL env variable is not configured.");
    return NextResponse.json(
      { error: "Dashboard handoff is temporarily unavailable. Please try again later." },
      { status: 503, headers: noStoreHeaders }
    );
  }

  const { user, supabase } = sessionResult;
  const adminClient = createWebsiteSignupAdmin();
  if (
    adminClient &&
    typeof (adminClient.auth?.admin as { getUserById?: unknown } | undefined)?.getUserById === "function"
  ) {
    const { data: liveAuth, error: liveErr } = await adminClient.auth.admin
      .getUserById(user.id)
      .catch((error: unknown) => ({ data: null, error }));
    if ((!liveErr && !liveAuth?.user) || isMissingAuthUserError(liveErr)) {
      const cookieStore = await cookies();
      deleteWebsiteSessionCookiesFromStore(cookieStore);
      clearWorkspaceCookieInStore(cookieStore, [
        request.headers.get("x-forwarded-host"),
        request.headers.get("host"),
        new URL(request.url).hostname,
        new URL(dashboardUrl).hostname,
      ]);
      return NextResponse.redirect(getDashboardEntryUrl(dashboardUrl), { headers: noStoreHeaders });
    }
    if (liveErr) {
      // getWebsiteCustomerSession has already verified the access token's claims
      // (or fetched the user). An optional admin lookup outage must not block handoff.
      console.warn("[api/dashboard-handoff] Admin user lookup failed; continuing with the validated website session.");
    }
  }
  let accessToken: string | undefined = sessionResult.accessToken;

  // Backfill app_metadata.myco_contact_email for legacy synthetic accounts before handing off to dashboard.
  const isSynthetic =
    typeof user.email === "string" &&
    user.email.trim().toLowerCase().endsWith("@myco-website.invalid") &&
    user.app_metadata?.myco_website_password_account === true;
  if (isSynthetic && !user.app_metadata?.myco_contact_email) {
    const admin = adminClient;
    let recoveredEmail = "";
    if (admin) {
      try {
        const { data } = await admin
          .from("website_customer_data")
          .select("email")
          .eq("user_id", user.id)
          .limit(1)
          .maybeSingle();
        if (typeof data?.email === "string" && !data.email.endsWith("@myco-website.invalid")) {
          recoveredEmail = data.email.trim().toLowerCase();
        }
      } catch {}
    }
    if (!recoveredEmail) {
      recoveredEmail = verifyLegacySyntheticEmail(user);
    }
    if (admin && recoveredEmail) {
      await Promise.resolve(
        admin.auth.admin.updateUserById(user.id, {
          app_metadata: {
            ...(user.app_metadata || {}),
            myco_website_password_account: true,
            myco_contact_email: recoveredEmail,
          },
        })
      ).catch(() => undefined);
      const refreshFn = sessionResult.refreshSession ?? (supabase?.auth?.refreshSession ? () => supabase.auth.refreshSession() : null);
      if (refreshFn) {
        const { data: refreshed } = await refreshFn().catch(() => ({ data: null }));
        if (refreshed?.session?.access_token) {
          accessToken = refreshed.session.access_token;
        }
      }
    }
  }

  if (!accessToken && supabase?.auth?.getSession) {
    const { data: { session } } = await supabase.auth.getSession();
    accessToken = session?.access_token;
  }

  const baseTarget = `${dashboardUrl}/?source=website`;
  const targetUrl = accessToken
    ? `${baseTarget}#sso_token=${encodeURIComponent(accessToken)}`
    : `${baseTarget}#/onboarding`;

  return NextResponse.redirect(targetUrl, { headers: noStoreHeaders });
}
