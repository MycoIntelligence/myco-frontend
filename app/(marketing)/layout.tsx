import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@/src/marketing/preview.css";
import { PostHogAnalytics } from "@/src/marketing/posthog-analytics";
import { CookieNotice } from "@/src/marketing/cookie-notice";
import { WebsiteSessionProvider } from "@/src/marketing/website-session";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.mycointelligence.com"),
  title: { default: "Myco | Software Quality Infrastructure", template: "%s | Myco" },
  description: "Review GitHub pull requests against product requirements and see which changes could break before you ship.",
  icons: { icon: "/marketing/myco-mark.png" },
};

export const viewport: Viewport = { themeColor: "#0b0c0e" };

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WebsiteSessionProvider>
          {children}
          <PostHogAnalytics />
          <CookieNotice />
        </WebsiteSessionProvider>
      </body>
    </html>
  );
}
