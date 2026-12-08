import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@/src/marketing/preview.css";
import { CookieNotice } from "@/src/marketing/cookie-notice";
import { WebsiteSessionProvider } from "@/src/marketing/website-session";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.mycointelligence.com"),
  title: { default: "Myco | Software Quality Infrastructure", template: "%s | Myco" },
  description: "Review GitHub pull requests against product requirements and see which changes could break before you ship.",
  icons: { icon: "/marketing/myco-mark.png" },
};

export const viewport: Viewport = { themeColor: "#090a0c" };

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WebsiteSessionProvider>
          {children}
          <CookieNotice />
        </WebsiteSessionProvider>
      </body>
    </html>
  );
}
