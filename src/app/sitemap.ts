import type { MetadataRoute } from "next";
import { PUBLIC_PAGES } from "@/config/routes";
import { siteConfig } from "@/config/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.map((path) => ({
    url: new URL(path, siteConfig.url).href,
  }));
}
