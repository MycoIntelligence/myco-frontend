import type { Metadata } from "next";
import { DocsLanding } from "@/src/marketing/docs/docs-landing";

export const metadata: Metadata = {
  title: "Documentation",
  description:
    "Myco developer documentation, 9-step first-time onboarding guide, GitHub App integration, API keys, and Control Plane reference.",
  alternates: { canonical: "/docs/" },
  openGraph: {
    title: "Myco Developer Documentation",
    description:
      "Go from zero to your first automated, evidence-backed Myco pull request review.",
    url: "/docs/",
  },
};

export default function DocsHomePage() {
  return <DocsLanding />;
}
