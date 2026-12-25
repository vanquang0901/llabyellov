import type { MetadataRoute } from "next";
import { API_PREFIX, PRIVATE_PREFIXES } from "@/config/routes";
import { siteConfig } from "@/config/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [`${API_PREFIX}/`, ...PRIVATE_PREFIXES],
    },
    sitemap: `${siteConfig.url}/sitemap.xml`,
  };
}
