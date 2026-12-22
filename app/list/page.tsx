import type { Metadata } from "next";
import { BreadcrumbJsonLd } from "@/components/breadcrumb-json-ld";
import { ListContent } from "./list-content";
import acquirersData from "@/lib/duitnow-acquirers.json";
import { SITE_URL, DEFAULT_OG_IMAGE } from "@/lib/site-config";

const listPageTitle = "Senarai Bank DuitNow QR di Malaysia";
const listPageDescription = `Senarai penuh ${acquirersData.acquirers.length} bank dan institusi kewangan yang menyokong DuitNow QR di Malaysia — termasuk Maybank, CIMB, Public Bank dan RHB. Diselaraskan daripada PayNet.`;

export const metadata: Metadata = {
  title: {
    absolute: listPageTitle,
  },
  description: listPageDescription,
  alternates: {
    canonical: `${SITE_URL}/list`,
  },
  openGraph: {
    title: listPageTitle,
    description: listPageDescription,
    images: [
      {
        url: DEFAULT_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: "Tukar QR - DuitNow QR Lebih Jelas",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: listPageTitle,
    description: listPageDescription,
    images: [DEFAULT_OG_IMAGE],
  },
};

export default function ListPage() {
  const acquirers = acquirersData.acquirers.map(({ no, name, onboarding }) => ({
    no,
    name,
    onboarding,
  }));
  const sourceUrl = acquirersData.source;

  return (
    <>
      <BreadcrumbJsonLd name="Senarai Bank" path="/list" />
      <ListContent acquirers={acquirers} sourceUrl={sourceUrl} />
    </>
  );
}
