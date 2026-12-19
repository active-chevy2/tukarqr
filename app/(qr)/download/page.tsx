import type { Metadata } from "next";
import { SITE_URL } from "@/lib/site-config";

export const metadata: Metadata = {
  title: {
    absolute: "Muat turun - Tukar QR",
  },
  description:
    "Muat turun atau salin imej DuitNow QR yang telah dijana semula dengan jelas dan kemas.",
  alternates: {
    canonical: `${SITE_URL}/download`,
  },
  robots: {
    index: false,
    follow: false,
    noarchive: true,
    nosnippet: true,
    noimageindex: true,
    notranslate: true,
    googleBot: {
      index: false,
      follow: false,
      noarchive: true,
      nosnippet: true,
      noimageindex: true,
      notranslate: true,
      "maxSnippet": 0,
      "maxImagePreview": "none",
      "maxVideoPreview": 0,
    },
  },
};

export default function Page() {
  return null;
}
