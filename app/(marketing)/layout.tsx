import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@/src/marketing/preview.css";
import { PostHogAnalytics } from "@/src/marketing/posthog-analytics";
import { CookieNotice } from "@/src/marketing/cookie-notice";
import { BuddyWidget } from "@/src/marketing/buddy/buddy-widget";
import { THEME_INIT_SCRIPT, ThemeProvider } from "@/src/marketing/theme-provider";
import { WebsiteSessionProvider } from "@/src/marketing/website-session";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.mycointelligence.com"),
  title: { default: "Myco | Software Quality Infrastructure", template: "%s | Myco" },
  description: "Review GitHub pull requests against product requirements and see which changes could break before you ship.",
  icons: {
    icon: [
      { url: "/marketing/myco-mark.png", type: "image/png" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    shortcut: "/favicon.ico",
  },
};

export const viewport: Viewport = { themeColor: "#f5f7fa" };

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <ThemeProvider>
          <WebsiteSessionProvider>
            {children}
            <PostHogAnalytics />
            <CookieNotice />
            <BuddyWidget />
          </WebsiteSessionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
