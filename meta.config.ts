import type { NextConfig } from "next";

const noIndexHeaders = [
  {
    key: "X-Robots-Tag",
    value:
      "noindex, nofollow, noarchive, nosnippet, noimageindex, notranslate, max-snippet:0, max-image-preview:none, max-video-preview:0",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@tukarqr/qr-core"],
  images: {
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: noIndexHeaders,
      },
    ];
  },
};

export default nextConfig;
