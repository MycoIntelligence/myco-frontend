import Link from "next/link";
import { SiteHeader, SiteFooter } from "@/src/marketing/home-sections";

export default function MarketingNotFound() {
  return (
    <>
      <SiteHeader />
      <main
        style={{
          maxWidth: 680,
          margin: "0 auto",
          padding: "96px 24px 120px",
          textAlign: "center",
        }}
      >
        <p style={{ fontSize: 13, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--accent)" }}>
          404 · Page Not Found
        </p>
        <h1 style={{ marginTop: 12, fontSize: "clamp(1.75rem, 3vw, 2.4rem)", fontWeight: 700, color: "var(--text-primary)" }}>
          This page has moved or no longer exists.
        </h1>
        <p style={{ marginTop: 14, fontSize: "1rem", lineHeight: 1.6, color: "var(--text-secondary)" }}>
          Head back to the Myco overview or contact our team if you were looking for a demo or evaluation guide.
        </p>
        <div style={{ marginTop: 28, display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
          <Link href="/" className="nav-pilot">
            Back to overview →
          </Link>
          <Link href="/contact/" className="nav-sign-in">
            Contact Myco
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
