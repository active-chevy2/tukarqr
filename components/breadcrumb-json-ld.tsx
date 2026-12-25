import { SITE_URL } from "@/lib/site-config";

interface BreadcrumbJsonLdProps {
  name: string;
  path: string;
}

/** Home → page trail for search engines. Renders no visible UI. */
export function BreadcrumbJsonLd({ name, path }: BreadcrumbJsonLdProps) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Tukar QR", item: SITE_URL },
      { "@type": "ListItem", position: 2, name, item: `${SITE_URL}${path}` },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
    />
  );
}
