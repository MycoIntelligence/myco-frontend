import Link from "next/link";
import { siteContent } from "@/lib/content";
import { getDashboardEntryUrl, getMycoDashboardUrl } from "@/lib/account-paths";
import { PilotLink, SiteHeader } from "./home-sections";
import "./account-page.css";

export function AccountPage({ mode }: { mode: "login" | "signup" }) {
  const isLogin = mode === "login";
  const portalEntryUrl = getDashboardEntryUrl(getMycoDashboardUrl() || siteContent.brand.appUrl);

  return (
    <>
      <SiteHeader accountPage />
      <main className="account-page">
        <section className="account-card" aria-labelledby="account-title">
          <h1 id="account-title">{isLogin ? "Log in to Myco" : "Sign up for Myco"}</h1>
          <p>{isLogin ? "Sign in to access your Myco workspace." : "Request access to try Myco free for 14 days."}</p>
          {isLogin ? (
            <a className="nav-pilot account-continue" href={portalEntryUrl}>
              Open Myco Portal →
            </a>
          ) : (
            <PilotLink />
          )}
          <p className="account-switch">
            {isLogin ? <>New to Myco? <Link href="/signup/">Sign up</Link></> : <>Already have an account? <Link href="/login/">Log in</Link></>}
          </p>
        </section>
      </main>
    </>
  );
}
