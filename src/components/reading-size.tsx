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
  const flat = `grid size-control shrink-0 cursor-pointer place-items-center rounded-control text-ink-soft transition-colors duration-150 hover:bg-tint-1 hover:text-ink active:bg-tint-2 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-ink-soft ${className}`;
  return (
    <>
      <button type="button" aria-label={t("readingSmaller")} title={t("readingSmaller")} disabled={stepReadingSize(size, -1) === size} onClick={() => step(-1)} className={flat} data-testid="reading-smaller">
        <AArrowDown className="size-5" strokeWidth={1.75} aria-hidden />
      </button>
      <button type="button" aria-label={t("readingLarger")} title={t("readingLarger")} disabled={stepReadingSize(size, 1) === size} onClick={() => step(1)} className={flat} data-testid="reading-larger">
        <AArrowUp className="size-5" strokeWidth={1.75} aria-hidden />
      </button>
    </>
  );
}
