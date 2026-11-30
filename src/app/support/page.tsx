import type { Metadata } from "next";
import { SupportScreen } from "@/components/support-screen";

export const metadata: Metadata = {
  title: "Support session",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SupportPage() {
  return (
    <main id="main">
      <SupportScreen />
    </main>
  );
}
