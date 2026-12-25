import type { MetadataRoute } from "next";
import { PAGE_LAST_MODIFIED, SITE_URL } from "@/lib/site-config";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: SITE_URL,
      lastModified: PAGE_LAST_MODIFIED.home,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${SITE_URL}/about`,
      lastModified: PAGE_LAST_MODIFIED.about,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${SITE_URL}/list`,
      lastModified: PAGE_LAST_MODIFIED.list,
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];
}
