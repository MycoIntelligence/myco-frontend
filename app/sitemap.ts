import { MetadataRoute } from "next";
import { siteContent } from "@/lib/content";
import { features } from "@/src/marketing/feature-data";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = siteContent.brand.siteUrl;

  const routes = [
    "",
    "/features",
    ...features.map(({ slug }) => `/features/${slug}`),
    "/security",
    "/pricing",
    "/blog",
    "/blog/myco-vs-coderabbit",
    "/contact",
    "/terms",
    "/privacy",
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency: route.startsWith("/blog") ? "weekly" : "monthly",
    priority: route === "" ? 1.0 : route.startsWith("/blog/") ? 0.7 : 0.8,
  }));
}

