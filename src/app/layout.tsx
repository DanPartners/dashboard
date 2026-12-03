import type { Metadata, Viewport } from "next";
import { Bodoni_Moda, DM_Sans } from "next/font/google";
import { ShopProvider } from "@/lib/shop-context";
import "./globals.css";

// The dashboard is always in Dan's look (RK, 1 Dec 2026, DAN-92): no theme, no typeface to pick.
// DM Sans, as the website's hero demo (RK, 3 Dec 2026, DAN-112); Chinese falls to Noto Sans TC.
const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-dm-sans",
  display: "swap",
});

// The wordmark: "Dan" is set in this.
const bodoni = Bodoni_Moda({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-bodoni",
  display: "swap",
});

export const metadata: Metadata = {
  // The dashboard's name and address (RK, 2 Dec 2026, DAN-97).
  title: {
    default: "online.dan.partners | 網上單拍檔",
    template: "%s · online.dan.partners",
  },
  description: "The dashboard for a small business taking orders and payments online: the orders board, the menu and the bill.",
  applicationName: "online.dan.partners",
};

export const viewport: Viewport = {
  themeColor: "#F4EFE4",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dan" data-typeface="dm" className={`${dmSans.variable} ${bodoni.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:bg-paper focus:px-3 focus:py-2">
          Skip to the counter
        </a>
        <ShopProvider>{children}</ShopProvider>
      </body>
    </html>
  );
}
