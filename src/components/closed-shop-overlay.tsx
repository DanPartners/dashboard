"use client";

import { useEffect, useId, useRef, useState } from "react";
import { closedWords } from "@/lib/closed-shop";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { TAP_GUARD_MS } from "@/lib/tap-guard";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
import { LateFood, useClosedByDan, useOpenSwitchShown } from "./open-switch";
import { Button, buttonClass } from "./ui";

/** Open the shop, in one press: who may, whether it is on its way, and what went wrong. */
function useOpenShop() {
  const { t } = useI18n();
  const shop = useShop();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const openShop = () => {
    setBusy(true);
    setProblem(null);
    void shop
      .setOpen(true)
      .catch((error: unknown) => setProblem(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  return { canOpen: useOpenSwitchShown(), busy, problem, openShop };
}

/**
 * The shop is closed and the board is not covered (DAN-264): one line above
 * it says what is still to finish, and when Dan closed the shop by itself,
 * when and why. The owner opens the shop beside it; a demo's visitor only
 * reads it.
 */
export function ClosedShopLine({ open, orders, transfers }: { open: boolean; orders: number; transfers: number }) {
  const { t, locale } = useI18n();
  const { canOpen, busy, problem, openShop } = useOpenShop();
  const why = useClosedByDan();
  return (
    <Collapse open={open} className="no-print">
      {open ? (
        <div className="pb-3 md:pb-5" data-testid="closed-line">
          <div className="flex flex-wrap items-center justify-between gap-3 notice">
            <div className="min-w-0 flex-[1_1_14rem]" role="status">
              <p className="font-medium" data-testid="closed-line-says">
                {closedWords(t, locale, orders, transfers)}
              </p>
              {why ? (
                <p className="type-hint text-ink-soft" data-testid="closed-why">
                  {why}
                </p>
              ) : null}
            </div>
            {canOpen ? (
              <Button variant="neutral" disabled={busy} data-testid="closed-line-open" onClick={openShop}>
                {t("openShop")}
              </Button>
            ) : null}
            {canOpen ? <LateFood className="basis-full" /> : null}
            {problem ? (
              <p role="alert" className="basis-full type-hint text-accent-ink">
                {problem}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </Collapse>
  );
}

/**
 * While the shop is closed and nothing is left to finish (DAN-264), the
 * Orders board is covered: a frosted layer stops taps on the columns, and a
 * card says the shop is not operating, and when and why when Dan closed it
 * by itself. The owner opens it from the card in one press. The page's top
 * row, with Create order and the List, the side menu and the rest of the
 * dashboard stay reachable.
 */
export function ClosedShopOverlay({ covered }: { covered: boolean }) {
  const { t } = useI18n();
  const { canOpen, busy, problem, openShop } = useOpenShop();
  const why = useClosedByDan();
  const [held, setHeld] = useState(covered);
  const [shown, setShown] = useState(false);
  // The cover comes under the finger that finished the last order: the second tap of a double tap must not open the shop.
  const [settled, setSettled] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const whyId = useId();

  if (covered && !held) setHeld(true);

  useEffect(() => {
    if (covered) {
      const frame = window.requestAnimationFrame(() => setShown(true));
      return () => window.cancelAnimationFrame(frame);
    }
    const fade = window.requestAnimationFrame(() => setShown(false));
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setHeld(false), reduced ? 0 : 260);
    return () => {
      window.cancelAnimationFrame(fade);
      window.clearTimeout(timer);
    };
  }, [covered]);

  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setSettled(true), TAP_GUARD_MS);
    return () => {
      window.clearTimeout(timer);
      setSettled(false);
    };
  }, [shown]);

  // On the card, so a screen reader reads it, and not on the button: Enter pressed once more after the last order must not open the shop (DAN-211).
  useEffect(() => {
    if (shown && canOpen) card.current?.focus();
  }, [shown, canOpen]);

  if (!held) return null;

  return (
    <div className="closed-shop-overlay no-print" data-shown={shown ? "true" : "false"} data-testid="closed-shop-overlay">
      <div className="closed-shop-overlay-stage">
        <div
          ref={card}
          tabIndex={-1}
          className="closed-shop-card"
          role="alertdialog"
          aria-modal="false"
          aria-labelledby={titleId}
          aria-describedby={why ? `${bodyId} ${whyId}` : bodyId}
        >
          <h2 id={titleId} className="type-section">
            {t("closedOverlayTitle")}
          </h2>
          <p id={bodyId} className="mt-2 max-w-form text-ink-soft">
            {t(canOpen ? "closedOverlayBody" : "closedOverlayBodyLook")}
          </p>
          {why ? (
            <p id={whyId} className="mt-2 max-w-form type-hint text-ink-soft" data-testid="closed-why">
              {why}
            </p>
          ) : null}
          {canOpen ? (
            <button type="button" className={`${buttonClass("accent")} mt-5`} disabled={busy || !settled} data-testid="closed-shop-open" onClick={openShop}>
              {t("openShop")}
            </button>
          ) : null}
          {canOpen ? <LateFood className="mt-4 max-w-form" /> : null}
          {problem ? (
            <p role="alert" className="mt-3 type-hint text-accent-ink">
              {problem}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
