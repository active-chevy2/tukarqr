import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  // Deliberately publish no URLs while this branch is non-indexable.
  return [];
}
