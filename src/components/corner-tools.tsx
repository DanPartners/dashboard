"use client";

import { Maximize } from "lucide-react";
import type { Session } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { isLargeReading } from "@/lib/reading-size";
import { useShop } from "@/lib/shop-context";
import { ConnectionStatus } from "./connection-status";
import { ReadingSizeButtons } from "./reading-size";

/**
 * The corner of every screen (RK, 1 Dec 2026, DAN-78): the clock, whether the
 * shop is connected, and focus mode. It stands in for the header, which took
 * a row of a phone's screen to say the shop's name.
 *
 * The clock is here from a tablet up (RK, 20 Dec 2026, DAN-172), where the
 * side menu had it; a phone's corner has no room for it. Next to it is the
 * reading size (RK, 21 Dec 2026, DAN-184), which a phone has in its menu.
 * Focus mode is the full-screen mark: the screen given over to one job.
 *
 * One flat strip (DAN-184): the full-screen button is drawn as the clock and
 * the light are, a part of the strip with a rule between, not a filled
 * button standing in it. The strip's edge is a ring, so its parts are a full
 * 44px tall inside it.
 */
export function CornerTools({ session, clock, onFocus }: { session: Session; /** The time in London, as the corner writes it ("Sun 20:31"). */ clock: string; onFocus: () => void }) {
  const { t } = useI18n();
  const shop = useShop();
  // With the words enlarged, a narrow tablet's corner has no room for the clock: it comes back on a wider screen.
  const large = isLargeReading(shop.persisted.readingSize);

  return (
    <div className="chrome-sm flex items-center rounded-control bg-paper-raised/95 text-ink ring-1 ring-rule backdrop-blur" data-testid="corner-tools">
      <p className={`hidden border-r border-rule px-2.5 type-tag whitespace-nowrap tabular-nums ${large ? "lg:block" : "md:block"}`} data-testid="corner-clock">
        {clock}
      </p>
      <div className={`hidden overflow-hidden border-r border-rule md:flex ${large ? "rounded-l-control lg:rounded-none" : ""}`} role="group" aria-label={t("readingSize")} data-testid="reading-size">
        <ReadingSizeButtons />
      </div>
      <div className="px-2.5">
        <ConnectionStatus session={session} mini />
      </div>
      <button
        type="button"
        aria-label={t("focusButton")}
        title={t("focusButton")}
        onClick={onFocus}
        className="grid size-control shrink-0 cursor-pointer place-items-center rounded-r-control border-l border-rule text-ink-soft transition-colors duration-150 hover:bg-tint-1 hover:text-ink active:bg-tint-2"
        data-testid="focus-button"
      >
        <Maximize className="size-[1.125rem]" aria-hidden />
      </button>
    </div>
  );
}
