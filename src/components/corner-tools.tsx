"use client";

import type { Session } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { ConnectionStatus } from "./connection-status";
import { IconButton } from "./ui";

/**
 * Focus mode mark: an order ticket with an eye badge. Same stroke and size as
 * the other corner icons (Lucide's 24 viewBox, 2px stroke).
 */
function FocusIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 21.5l-1.5-1-2.25 1.5-2.25-1.5L4.75 22V2.5h12.5V10" />
      <path d="M8 7h6" />
      <path d="M8 11h3.5" />
      <path d="M12.5 17.5c1-1.8 2.4-2.75 4.25-2.75S20 15.7 21 17.5c-1 1.8-2.4 2.75-4.25 2.75S13.5 19.3 12.5 17.5z" />
      <circle cx="16.75" cy="17.5" r=".9" />
    </svg>
  );
}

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
      <IconButton label={t("focusButton")} className="-my-px -mr-px" onClick={onFocus} data-testid="focus-button">
        <FocusIcon className="size-[1.125rem]" />
      </IconButton>
    </div>
  );
}
