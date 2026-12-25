"use client";

import { AArrowDown, AArrowUp } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { stepReadingSize } from "@/lib/reading-size";
import { useShop } from "@/lib/shop-context";
import { writePersisted } from "@/lib/storage";

/**
 * Reading size (RK, 21 Dec 2026, DAN-184): two buttons that make every word
 * in the dashboard one step smaller or larger, kept on this device. Each
 * stops at its end of the four steps (src/lib/reading-size.ts).
 *
 * Flat, to sit in the corner next to the clock and in a phone's menu: the
 * caller gives the row its edges. `className` is each button's.
 */
export function ReadingSizeButtons({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const shop = useShop();
  const size = shop.persisted.readingSize;
  const step = (by: -1 | 1) => writePersisted({ readingSize: stepReadingSize(size, by) });
  // At its end of the steps a button stays under the finger and says why, instead of going dead (DAN-302).
  const button = (by: -1 | 1) => {
    const end = stepReadingSize(size, by) === size ? t(by < 0 ? "whySmallest" : "whyLargest") : undefined;
    return {
      type: "button" as const,
      "aria-label": t(by < 0 ? "readingSmaller" : "readingLarger"),
      title: end ? undefined : t(by < 0 ? "readingSmaller" : "readingLarger"),
      "aria-disabled": end ? true : undefined,
      "aria-description": end,
      "data-why": end,
      onClick: () => {
        if (!end) step(by);
      },
      className: `grid size-control shrink-0 cursor-pointer place-items-center rounded-control text-ink-soft transition-colors duration-150 live-hover:bg-tint-1 live-hover:text-ink live-press:bg-tint-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-35 ${className}`,
    };
  };
  return (
    <>
      <button {...button(-1)} data-testid="reading-smaller">
        <AArrowDown className="size-5" strokeWidth={1.75} aria-hidden />
      </button>
      <button {...button(1)} data-testid="reading-larger">
        <AArrowUp className="size-5" strokeWidth={1.75} aria-hidden />
      </button>
    </>
  );
}
