"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_BOARD, newOrders } from "@/lib/board";
import { exitFullscreen, focusAllows, focusRoute, type Focus } from "@/lib/focus";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { writePersisted } from "@/lib/storage";
import type { Session } from "@/lib/types";
import { AiAssistant } from "./ai-assistant";
import { ConnectionStatus } from "./connection-status";
import { NewOrderSoundNotice, NewOrderSoundToggle, useNewOrderSound, useSoundSetting } from "./new-order-sound";
import { NoShopYet, ShopStopped } from "./no-shop-yet";
import { ClosedBand } from "./open-switch";
import { PrintingStrip } from "./printing-strip";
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
      {/* All that sticks along the top, in one place, so that the page knows its height as --band (DAN-211, text 50). */}
      <div ref={watchTopBand} className="no-print sticky top-0 z-20">
      {/* On a phone the lock and the light take the top row (lock in the corner), the line goes under. */}
      <header className="chrome-sm flex flex-wrap items-center gap-x-3 gap-y-1 bg-paper/95 py-2 pr-2 pl-4 text-ink backdrop-blur md:pl-6">
        <p className="order-2 min-w-0 basis-full pb-1 font-display text-base leading-tight sm:order-1 sm:flex-1 sm:basis-0 sm:pb-0 md:text-lg" data-testid="focus-status" role="status">
          <span className="text-ink-soft">{t("focusOn")}:</span> {name}
          <span className="text-ink-soft"> · {t("focusHold")}</span>
        </p>
        <div className="order-1 ml-auto flex shrink-0 items-center gap-3 sm:order-2">
          {position === "till" ? <TillSound /> : null}
          <ConnectionStatus session={session} compact />
          <HoldToUnlock />
        </div>
      </header>
      {/* Kitchen printers that need someone, on every locked page as on every other (DAN-211, text 50). */}
      <PrintingStrip session={session} />
      {position === "till" ? <NewOrdersLine /> : null}
      </div>
      {/* The shop was closed from another device: the Till and the Kitchen say so. The locked board has its own words for it. */}
      {position === "till" || position === "stations" ? (
        <div className="[--corner:0px]">
          <ClosedBand plain />
        </div>
      ) : null}
      {position === "till" ? <TillSoundNotice /> : null}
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
 * On a tablet locked to the Till (DAN-211, text 50): a line for as long as
 * orders stand in New, with their count. The Till shows no online order, and
 * with one tablet nobody would learn of it. A press says how to get there:
 * the lock's own rule stays, 3 seconds to leave.
 */
function NewOrdersLine() {
  const { t } = useI18n();
  const shop = useShop();
  const [how, setHow] = useState(false);
  const count = newOrders(shop.snapshot?.board ?? DEFAULT_BOARD, shop.snapshot?.orders ?? []);
  useEffect(() => {
    if (!how) return;
    const hide = window.setTimeout(() => setHow(false), 6000);
    return () => window.clearTimeout(hide);
  }, [how]);
  if (count === 0) return null;
  return (
    <button type="button" className="flex min-h-11 w-full flex-wrap items-center gap-x-3 bg-accent px-4 py-2 text-left text-on-accent md:px-6" aria-live="polite" onClick={() => setHow(true)} data-testid="focus-new-orders" data-count={count}>
      <span className="font-display text-base font-semibold tabular-nums md:text-lg">{t("focusNewOrders").replace("{n}", String(count))}</span>
      {how ? (
        <span className="text-sm" role="status" data-testid="focus-new-orders-how">
          {t("focusNewOrdersHow")}
        </span>
      ) : null}
    </button>
  );
}

/**
 * The new-order sound on a tablet locked to the Till (DAN-211, text 50),
 * unless this device has muted it: the loudspeaker, and the line that asks
 * for a first press while the browser still keeps sound off. The Till is not
 * the Orders page, so the sound still runs once only on a page.
 */
function TillSound() {
  const sound = useNewOrderSound();
  return <NewOrderSoundToggle sound={sound} />;
}

/** "Press anywhere to turn on the new-order sound", above the Till while the browser keeps sound off. The setting only: the sound itself is TillSound's. */
function TillSoundNotice() {
  const sound = useSoundSetting();
  return (
    <div className="px-3 md:px-6 [&_.notice]:mt-3">
      <NewOrderSoundNotice sound={sound} />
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
