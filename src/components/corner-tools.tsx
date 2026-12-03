"use client";

import { Lock, Maximize, Minimize } from "lucide-react";
import { useState } from "react";
import { enterFullscreen, exitFullscreen, fullscreenAvailable, installedAsApp } from "@/lib/focus";
import { useI18n } from "@/lib/i18n";
import type { Session } from "@/lib/types";
import { useIsFullscreen } from "@/lib/use-fullscreen";
import { ConnectionStatus } from "./connection-status";
import { Button, Dialog, IconButton } from "./ui";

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
    <div className="chrome-sm flex items-center rounded-control border border-rule bg-paper-raised/95 text-ink backdrop-blur" data-testid="corner-tools">
      <div className="px-2.5">
        <ConnectionStatus session={session} mini />
      </div>
      <IconButton bare label={t("focusButton")} onClick={onFocus} data-testid="focus-button">
        <Lock className="size-[1.125rem]" aria-hidden />
      </IconButton>
      {showFullscreen ? (
        <IconButton
          bare
          label={t(fullscreen ? "fullscreenExit" : "focusFullscreen")}
          onClick={() => (fullscreen ? exitFullscreen() : can ? enterFullscreen() : setHint(true))}
          aria-pressed={fullscreen}
          data-testid="fullscreen-button"
        >
          {fullscreen ? <Minimize className="size-[1.125rem]" aria-hidden /> : <Maximize className="size-[1.125rem]" aria-hidden />}
        </IconButton>
      ) : null}

      <Dialog open={hint} title={t("focusFullscreen")} onClose={() => setHint(false)}>
        <p className="text-ink-soft" data-testid="fullscreen-hint">
          {t("fullscreenHint")}
        </p>
        <Button className="mt-5 w-full" onClick={() => setHint(false)}>
          {t("fullscreenGotIt")}
        </Button>
      </Dialog>
    </div>
  );
}
