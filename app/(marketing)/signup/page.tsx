import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDashboardRegisterUrl, getMycoDashboardUrl } from "@/lib/account-paths";
import { CredentialsPage, type AccountPageProps } from "@/src/marketing/website-credentials-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Create an account", robots: { index: false, follow: false } };

export default function SignupPage(props: AccountPageProps) {
  const dashboardUrl = getMycoDashboardUrl();
  if (dashboardUrl) {
    redirect(getDashboardRegisterUrl(dashboardUrl));
  }
  return <CredentialsPage mode="signup" {...props} />;
}
