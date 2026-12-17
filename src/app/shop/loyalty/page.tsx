import type { Metadata } from "next";
import { LoyaltyBook } from "@/components/loyalty-book";
import { ProFeaturePage } from "@/components/pro-feature";
import { FEATURES } from "@/lib/features";

export const metadata: Metadata = { title: "Loyalty" };

/**
 * Loyalty and stamp cards are part of Dan Pro (DAN-109). The stamp book is
 * built but switched off (FEATURES.stamps): until it comes back, the page
 * says "Part of Dan Pro. Coming soon." on every plan (RK, 17 Dec 2026,
 * DAN-162), locked on Dan Basic.
 */
export default function LoyaltyPage() {
  if (!FEATURES.stamps) return <ProFeaturePage feature="LOYALTY" title="navLoyalty" gloss="navLoyaltyZh" lede="proLockedNote" />;
  return <LoyaltyBook />;
}
