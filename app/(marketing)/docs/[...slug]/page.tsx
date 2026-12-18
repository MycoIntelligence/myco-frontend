import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DOC_PAGES, getDocPage } from "@/src/marketing/docs/docs-content";
import { DocsShell } from "@/src/marketing/docs/docs-shell";

type DocsPageProps = {
  params: Promise<{ slug: string[] }>;
};

export function generateStaticParams() {
  return DOC_PAGES.map((page) => ({
    slug: page.slug.split("/"),
  }));
}

export async function generateMetadata({ params }: DocsPageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = getDocPage(slug.join("/"));
  if (!page) {
    return { title: "Documentation Not Found" };
  }
  const canonical = `/docs/${page.slug}/`;
  return {
    title: `${page.title} — Docs`,
    description: page.description,
    alternates: { canonical },
    openGraph: {
      title: `${page.title} | Myco Docs`,
      description: page.description,
      url: canonical,
    },
  };
}

export default async function DocsArticlePage({ params }: DocsPageProps) {
  const { slug } = await params;
  const page = getDocPage(slug.join("/"));
  if (!page) {
    notFound();
  }
  return <DocsShell page={page} />;
}
