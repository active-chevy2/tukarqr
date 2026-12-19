import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // Keep the site crawlable so search engines can see and process noindex.
      allow: "/",
      disallow: [],
    },
  };
}
