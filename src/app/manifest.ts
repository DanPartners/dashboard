import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    // The dashboard's name (RK, 2 Dec 2026, DAN-97); under the icon, the Chinese name alone.
    name: "online.dan.partners | 網上單拍檔",
    short_name: "網上單拍檔",
    description: "The dashboard for a small business taking orders and payments online.",
    start_url: "/",
    display: "standalone",
    background_color: "#F5EEDC",
    theme_color: "#B83A2E",
    // Rendered from the SVG by scripts/render-icons.mjs. iOS uses src/app/apple-icon.png.
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
