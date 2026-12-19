import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ThemeProvider } from "next-themes";
import { ThemeKeyboardShortcut } from "@/components/theme-keyboard-shortcut";
import { Toaster } from "@/components/ui/sonner";
import { LocaleProvider } from "@/lib/i18n";
import {
  SITE_URL,
  DEFAULT_OG_IMAGE,
  SITE_ICONS,
  GA_MEASUREMENT_ID,
} from "@/lib/site-config";
import "./globals.css";
import { cn } from "@/lib/utils";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#252525" },
  ],
};

const HOME_TITLE = "Tukar QR DuitNow Kabur kepada QR Jelas — Percuma | Tukar QR";
const HOME_DESCRIPTION =
  "Tukar gambar DuitNow QR yang kabur atau tak boleh scan kepada QR digital yang jelas. Percuma, tanpa daftar, diproses dalam pelayar anda.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: HOME_TITLE,
    template: "%s | Tukar QR",
  },
  description: HOME_DESCRIPTION,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
    },
  },
  openGraph: {
    type: "website",
    locale: "ms_MY",
    siteName: "Tukar QR",
    url: SITE_URL,
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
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
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
  icons: {
    icon: [
      { url: SITE_ICONS.favicon16, sizes: "16x16", type: "image/png" },
      { url: SITE_ICONS.favicon32, sizes: "32x32", type: "image/png" },
      { url: SITE_ICONS.android192, sizes: "192x192", type: "image/png" },
      { url: SITE_ICONS.android512, sizes: "512x512", type: "image/png" },
    ],
    shortcut: SITE_ICONS.favicon,
    apple: [
      { url: SITE_ICONS.appleTouch, sizes: "180x180", type: "image/png" },
    ],
  },
  alternates: {
    canonical: SITE_URL,
  },
};

const jsonLdWebSite = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Tukar QR",
  alternateName: "Jana semula DuitNow QR yang jelas",
  url: SITE_URL,
  inLanguage: "ms",
};

const jsonLdWebApp = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Tukar QR",
  alternateName: "Jana semula DuitNow QR yang jelas",
  description:
    "Ramai pengguna hanya mempunyai gambar DuitNow QR yang tidak jelas atau diambil menggunakan kamera. Dengan alat ini, anda boleh menukar gambar QR tersebut kepada QR digital yang kemas dan boleh digunakan semula untuk pembayaran.",
  applicationCategory: "UtilitiesApplication",
  url: SITE_URL,
  image: `${SITE_URL}${DEFAULT_OG_IMAGE}`,
  screenshot: `${SITE_URL}/comparison-after.png`,
  isAccessibleForFree: true,
  featureList: [
    "Tukar gambar DuitNow QR kabur kepada QR digital yang jelas",
    "Muat naik, kamera, atau tampal imej (JPG, PNG, HEIC)",
    "Proses sehingga 10 imej sekali gus dengan muat turun ZIP",
    "Bingkai Malaysia National QR, nama bank, saiz 1:1 atau 3:4",
    "Diproses sepenuhnya dalam pelayar — tiada imej dihantar ke pelayan",
  ],
  operatingSystem: "Web",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "MYR",
  },
  inLanguage: "ms",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ms"
      suppressHydrationWarning
      className={cn(GeistSans.variable, GeistMono.variable, "font-sans")}
    >
      <head>
        {process.env.NODE_ENV === "production" && GA_MEASUREMENT_ID ? (
          <>
            <Script
              async
              src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
              strategy="afterInteractive"
            />
            <Script id="google-analytics" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('consent', 'default', {
                  analytics_storage: 'granted',
                  ad_storage: 'denied',
                  ad_user_data: 'denied',
                  ad_personalization: 'denied'
                });
                gtag('config', '${GA_MEASUREMENT_ID}');
              `}
            </Script>
          </>
        ) : null}
      </head>
      <body
        className={`antialiased ${GeistSans.className}`}
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <LocaleProvider>
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: JSON.stringify(jsonLdWebSite),
              }}
            />
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: JSON.stringify(jsonLdWebApp),
              }}
            />
            <ThemeKeyboardShortcut />
            {children}
            <Toaster position="top-center" visibleToasts={2} />
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
