"use client";

import { useState } from "react";
import { enterFullscreen, exitFullscreen, fullscreenAvailable, installedAsApp } from "@/lib/focus";
import { useI18n } from "@/lib/i18n";
import type { Session } from "@/lib/types";
import { useIsFullscreen } from "@/lib/use-fullscreen";
import { ConnectionStatus } from "./connection-status";
import { Button, Dialog } from "./ui";

/**
 * The corner of every screen (RK, 1 Dec 2026, DAN-78): whether the shop is
 * connected, focus mode, and full screen. It stands in for the header, which
 * took a row of a phone's screen to say the shop's name.
 *
 * Full screen is the browser's own, so it needs a tap. A browser that has
 * none (an iPhone's) is told how to get the same: add Dan to the home
 * screen. Opened from the home screen there is nothing to enter, and the
 * button is not shown.
 */
export function CornerTools({ session, onFocus }: { session: Session; onFocus: () => void }) {
  const { t } = useI18n();
  const fullscreen = useIsFullscreen();
  const [hint, setHint] = useState(false);
  const can = fullscreenAvailable();
  const showFullscreen = can || !installedAsApp();

  return (
    <div className="chrome-sm flex items-center border border-rule bg-paper/95 text-ink backdrop-blur" data-testid="corner-tools">
      <div className="px-2.5">
        <ConnectionStatus session={session} mini />
      </div>
      <button type="button" className="grid size-11 cursor-pointer place-items-center border-l border-rule active:bg-paper-deep" onClick={onFocus} aria-label={t("focusButton")} title={t("focusButton")} data-testid="focus-button">
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <rect x="5" y="11" width="14" height="10" rx="1.5" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      </button>
      {showFullscreen ? (
        <button
          type="button"
          className="grid size-11 cursor-pointer place-items-center border-l border-rule active:bg-paper-deep"
          onClick={() => (fullscreen ? exitFullscreen() : can ? enterFullscreen() : setHint(true))}
          aria-label={t(fullscreen ? "fullscreenExit" : "focusFullscreen")}
          aria-pressed={fullscreen}
          title={t(fullscreen ? "fullscreenExit" : "focusFullscreen")}
          data-testid="fullscreen-button"
        >
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {fullscreen ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
          </svg>
        </button>
      ) : null}

      <Dialog open={hint} title={t("focusFullscreen")} onClose={() => setHint(false)}>
        <p className="text-ink-soft" data-testid="fullscreen-hint">
          {t("fullscreenHint")}
        </p>
        <Button variant="ink" className="mt-5 w-full" onClick={() => setHint(false)}>
          {t("fullscreenGotIt")}
        </Button>
      </Dialog>
    </div>
  );
}
