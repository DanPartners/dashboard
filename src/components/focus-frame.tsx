"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { exitFullscreen, focusAllows, focusRoute, type Focus } from "@/lib/focus";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { writePersisted } from "@/lib/storage";
import type { Session } from "@/lib/types";
import { AiAssistant } from "./ai-assistant";
import { ConnectionStatus } from "./connection-status";
import { NoShopYet, ShopStopped } from "./no-shop-yet";
import { TermsBand } from "./terms-provider";
import { watchTopBand } from "@/lib/top-band";

/** How long the lock must be held to leave focus mode. */
export const HOLD_MS = 3000;

/**
 * The screen of a tablet locked to one place (New order, the orders board
 * or the kitchen screen): no menu, one job, a line at the top saying so,
 * and a lock in the corner held for 3 seconds to leave. From the board, a
 * tap on a ticket opens that order's own page, and Back to orders returns.
 */
export function FocusFrame({ session, focus, children }: { session: Session; focus: Focus; children: React.ReactNode }) {
  const { t } = useI18n();
  const shop = useShop();
  const pathname = usePathname();
  const router = useRouter();
  const route = focusRoute(focus);
  // What the page is locked to, for the touch rules in globals.css and for tests: till, board or stations.
  const position = focus.position;
  const name = t(position === "till" ? "navTill" : position === "stations" ? "navKitchen" : "focusBoard");

  // Marks the page as locked, for the touch rules in globals.css.
  useEffect(() => {
    document.documentElement.dataset.focus = position;
    return () => {
      delete document.documentElement.dataset.focus;
    };
  }, [position]);

  // Locked means locked: any other screen goes back to this position's. The board's tablet may also open an order (DAN-172).
  const allowed = focusAllows(focus, pathname);
  useEffect(() => {
    if (!allowed) router.replace(route);
  }, [allowed, route, router]);

  return (
    <div className="focus-screen min-h-dvh" data-focus={position}>
      {/* On a phone the lock and the light take the top row (lock in the corner), the line goes under. */}
      <header ref={watchTopBand} className="chrome-sm no-print sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-1 bg-paper/95 py-2 pr-2 pl-4 text-ink backdrop-blur md:pl-6">
        <p className="order-2 min-w-0 basis-full pb-1 font-display text-base leading-tight sm:order-1 sm:flex-1 sm:basis-0 sm:pb-0 md:text-lg" data-testid="focus-status" role="status">
          <span className="text-ink-soft">{t("focusOn")}:</span> {name}
          <span className="text-ink-soft"> · {t("focusHold")}</span>
        </p>
        <div className="order-1 ml-auto flex shrink-0 items-center gap-3 sm:order-2">
          <ConnectionStatus session={session} compact />
          <HoldToUnlock />
        </div>
      </header>
      {/* New terms are read over this page, which stays locked (DAN-270). */}
      <TermsBand pad="px-3 md:px-6" />
      {/* A drop is the corner light's to tell (DAN-154). */}
      <main id="main" className="px-3 py-4 md:px-6 md:py-5">
        {shop.stopped ? <ShopStopped /> : shop.snapshot ? children : <NoShopYet />}
      </main>
      <AiAssistant />
    </div>
  );
}

/**
 * The finger that unlocked is still on the glass, and the corner's focus
 * button is now under it: lifting it must not press that button and open
 * the picker again. The one click that follows the lift is dropped.
 */
function dropTheLiftsClick() {
  const drop = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const forget = () => window.removeEventListener("click", drop, true);
  const lifted = () => {
    window.removeEventListener("pointerup", lifted, true);
    window.removeEventListener("pointercancel", lifted, true);
    // The click, when there is one, comes straight after the lift.
    window.setTimeout(forget, 300);
  };
  window.addEventListener("click", drop, { capture: true, once: true });
  window.addEventListener("pointerup", lifted, true);
  window.addEventListener("pointercancel", lifted, true);
  // A lift that never comes must not cost a later press.
  window.setTimeout(() => {
    lifted();
  }, 15_000);
}

/** The corner lock. A tap only says to hold it; 3 seconds held leaves focus mode. */
function HoldToUnlock() {
  const { t } = useI18n();
  const router = useRouter();
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(false);
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!hint) return;
    const hide = window.setTimeout(() => setHint(false), 2500);
    return () => window.clearTimeout(hide);
  }, [hint]);

  const start = (byPointer: boolean) => {
    window.clearTimeout(timer.current);
    setHolding(true);
    setHint(false);
    timer.current = window.setTimeout(() => {
      setHolding(false);
      if (byPointer) dropTheLiftsClick();
      exitFullscreen();
      writePersisted({ focus: null });
      router.replace("/shop/orders");
    }, HOLD_MS);
  };
  const stop = () => {
    if (!holding) return;
    window.clearTimeout(timer.current);
    setHolding(false);
    setHint(true);
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={t("focusUnlock")}
        data-testid="focus-unlock"
        data-holding={holding ? "true" : "false"}
        className="relative grid size-control cursor-pointer touch-none place-items-center rounded-full bg-control text-ink select-none [-webkit-touch-callout:none]"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId);
          start(true);
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if ((event.key === " " || event.key === "Enter") && !event.repeat) {
            event.preventDefault();
            start(false);
          }
        }}
        onKeyUp={(event) => {
          if (event.key === " " || event.key === "Enter") stop();
        }}
        onBlur={stop}
      >
        <svg viewBox="0 0 36 36" className="absolute inset-0 size-control -rotate-90" aria-hidden>
          <circle cx="18" cy="18" r="16" fill="none" stroke="var(--dan-rule)" strokeWidth="3" />
          {holding ? (
            <circle
              cx="18"
              cy="18"
              r="16"
              fill="none"
              stroke="var(--dan-accent)"
              strokeWidth="3"
              pathLength={100}
              strokeDasharray="100"
              style={{ animation: `dan-hold ${HOLD_MS}ms linear forwards` }}
            />
          ) : null}
        </svg>
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <rect x="5" y="11" width="14" height="10" rx="1.5" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      </button>
      {holding || hint ? (
        <p className="absolute top-full right-0 z-30 mt-1 whitespace-nowrap rounded-small bg-ink px-2 py-1 text-sm text-paper shadow-float" role="status">
          {holding ? t("focusKeepHolding") : t("focusHold")}
        </p>
      ) : null}
    </div>
  );
}
