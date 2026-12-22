import type { Metadata } from "next";
import { BreadcrumbJsonLd } from "@/components/breadcrumb-json-ld";
import { GithubStarsButton } from "@/components/github-stars-button";
import { AboutContent } from "./about-content";
import { SITE_URL, ABOUT_OG_IMAGE } from "@/lib/site-config";

const ABOUT_TITLE = "Tentang Tukar QR";

export const metadata: Metadata = {
  title: {
    absolute: ABOUT_TITLE,
  },
  description:
    "Ketahui tentang Tukar QR — alat percuma untuk menukar gambar DuitNow QR yang kabur kepada QR digital yang jelas dan kemas.",
  alternates: {
    canonical: `${SITE_URL}/about`,
  },
  openGraph: {
    title: ABOUT_TITLE,
    images: [
      {
        url: ABOUT_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: "Tentang Tukar QR",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: ABOUT_TITLE,
    images: [ABOUT_OG_IMAGE],
  },
};

export default function AboutPage() {
  return (
    <>
      <BreadcrumbJsonLd name="Tentang" path="/about" />
      <AboutContent githubStars={<GithubStarsButton />} />
    </>
  );
}
