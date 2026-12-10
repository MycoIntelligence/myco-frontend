import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDashboardEntryUrl, getMycoDashboardUrl } from "@/lib/account-paths";
import { CredentialsPage, type AccountPageProps } from "@/src/marketing/website-credentials-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false } };

export default function LoginPage(props: AccountPageProps) {
  const dashboardUrl = getMycoDashboardUrl();
  if (dashboardUrl) {
    redirect(getDashboardEntryUrl(dashboardUrl));
  }
  return <CredentialsPage mode="login" {...props} />;
}
