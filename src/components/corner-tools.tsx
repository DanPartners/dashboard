"use client";

import { Maximize } from "lucide-react";
import type { Session } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { ConnectionStatus } from "./connection-status";
import { IconButton } from "./ui";

/**
 * The corner of every screen (RK, 1 Dec 2026, DAN-78): the clock, whether the
 * shop is connected, and focus mode. It stands in for the header, which took
 * a row of a phone's screen to say the shop's name.
 *
 * The clock is here from a tablet up (RK, 20 Dec 2026, DAN-172), where the
 * side menu had it; a phone's corner has no room for it. Focus mode is the
 * full-screen mark: the screen given over to one job.
 */
export function CornerTools({ session, clock, onFocus }: { session: Session; /** The time in London, as the corner writes it ("Sun 20:31"). */ clock: string; onFocus: () => void }) {
  const { t } = useI18n();

  return (
    <div className="chrome-sm flex items-center rounded-control border border-rule bg-paper-raised/95 text-ink backdrop-blur" data-testid="corner-tools">
      <p className="hidden border-r border-rule px-2.5 type-tag whitespace-nowrap tabular-nums md:block" data-testid="corner-clock">
        {clock}
      </p>
      <div className="px-2.5">
        <ConnectionStatus session={session} mini />
      </div>
      <IconButton label={t("focusButton")} className="-my-px -mr-px" onClick={onFocus} data-testid="focus-button">
        <Maximize className="size-[1.125rem]" aria-hidden />
      </IconButton>
    </div>
  );
}
