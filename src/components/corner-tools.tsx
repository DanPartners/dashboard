"use client";

import { Lock } from "lucide-react";
import type { Session } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { ConnectionStatus } from "./connection-status";
import { IconButton } from "./ui";

/**
 * The corner of every screen (RK, 1 Dec 2026, DAN-78): whether the shop is
 * connected, and focus mode. It stands in for the header, which took a row
 * of a phone's screen to say the shop's name.
 */
export function CornerTools({ session, onFocus }: { session: Session; onFocus: () => void }) {
  const { t } = useI18n();

  return (
    <div className="chrome-sm flex items-center rounded-control border border-rule bg-paper-raised/95 text-ink backdrop-blur" data-testid="corner-tools">
      <div className="px-2.5">
        <ConnectionStatus session={session} mini />
      </div>
      <IconButton bare label={t("focusButton")} onClick={onFocus} data-testid="focus-button">
        <Lock className="size-[1.125rem]" aria-hidden />
      </IconButton>
    </div>
  );
}
