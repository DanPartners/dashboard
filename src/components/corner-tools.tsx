"use client";

import type { Session } from "@/lib/types";
import { useI18n } from "@/lib/i18n";
import { ConnectionStatus } from "./connection-status";
import { IconButton } from "./ui";

/**
 * Aim-and-eye mark for Focus mode: an outlined eye (almond with an arc above
 * and below) and a crosshair as the pupil. Same stroke and size as the other
 * corner icons (Lucide's 24 viewBox, 2px stroke). Drawn here because no stock
 * Lucide icon matches.
 */
function AimEyeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 8.2C8.5 6.3 10.2 5.4 12 5.4s3.5.9 5.5 2.8" />
      <path d="M6.5 15.8C8.5 17.7 10.2 18.6 12 18.6s3.5-.9 5.5-2.8" />
      <path d="M3.5 12c2.8-4 6-5.8 8.5-5.8S17.7 8 20.5 12c-2.8 4-6 5.8-8.5 5.8S6.3 16 3.5 12Z" />
      <circle cx="12" cy="12" r="3.25" />
      <circle cx="12" cy="12" r="1" />
      <path d="M12 7.1v1.5M12 15.4v1.5M7.1 12h1.5M15.4 12h1.5" />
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
      <IconButton bare label={t("focusButton")} onClick={onFocus} data-testid="focus-button">
        <AimEyeIcon className="size-[1.125rem]" />
      </IconButton>
    </div>
  );
}
