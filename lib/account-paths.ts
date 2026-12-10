export type AccountIntent = "trial" | "account";

export function getAccountIntent(value: unknown): AccountIntent {
  return value === "trial" ? "trial" : "account";
}

export function accountPath(path: "/login" | "/signup" | "/account", intent: AccountIntent) {
  return intent === "trial" ? `${path}?intent=trial` : path;
}

export function getMycoDashboardUrl(): string {
  return (
    process.env.MYCO_DASHBOARD_URL ||
    process.env.NEXT_PUBLIC_MYCO_DASHBOARD_URL ||
    process.env.CONTROL_PLANE_URL ||
    process.env.MYCO_CONTROL_PLANE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
}

export function getDashboardEntryUrl(dashboardUrl = getMycoDashboardUrl()): string {
  const clean = dashboardUrl.trim().replace(/\/+$/, "");
  return clean ? `${clean}/` : "";
}

export function getDashboardRegisterUrl(dashboardUrl = getMycoDashboardUrl()): string {
  const clean = dashboardUrl.trim().replace(/\/+$/, "");
  return clean ? `${clean}/#/register` : "";
}

export const mycoDashboardUrl = getMycoDashboardUrl();

export const dashboardOnboardingUrl = mycoDashboardUrl ? `${mycoDashboardUrl}/#/onboarding` : "";

export const trialLoginHref = accountPath("/login", "trial");
export const trialResumeHref = "/api/dashboard-handoff";

export function afterWebsiteAuth(intent: AccountIntent) {
  return intent === "trial" ? trialResumeHref : "/";
}
