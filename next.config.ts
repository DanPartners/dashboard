import type { NextConfig } from "next";
import { MOVED_PAGES } from "./src/lib/old-addresses";

const nextConfig: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins: ["127.0.0.1"],
  // Old addresses (DAN-33, DAN-93, DAN-94). Temporary (307), not permanent: a
  // permanent forward is remembered by browsers for good, and these addresses
  // may be wanted again. The query string goes with it; `has` matches it too.
  async redirects() {
    return MOVED_PAGES.map(({ from, to, has }) => ({ source: from, destination: to, permanent: false, ...(has ? { has } : {}) }));
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
