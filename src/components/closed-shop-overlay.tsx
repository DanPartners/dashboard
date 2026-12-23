"use client";

import { useEffect, useId, useRef, useState } from "react";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { isVisitor } from "@/lib/visitor";
import { useShopClosed } from "./open-switch";
import { buttonClass } from "./ui";

/**
 * While the shop is closed, the Orders board is covered: a frosted layer
 * stops taps on the columns and tickets, and a card says the shop is not
 * operating. The owner opens it from the card in one press. The side menu,
 * the closed band and the rest of the dashboard stay reachable.
 */
export function ClosedShopOverlay() {
  const { t } = useI18n();
  const shop = useShop();
  const opening = shop.snapshot?.ordering.opening ?? null;
  // Not while the shop has never been ready to open: the list of what is left leads then (DAN-220).
  const closed = useShopClosed();
  const canOpen = Boolean(opening) && !isVisitor(shop.persisted.session);
  const [held, setHeld] = useState(closed);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();

  if (closed && !held) setHeld(true);

  useEffect(() => {
    if (closed) {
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
  }, [closed]);

  useEffect(() => {
    if (shown && canOpen) openRef.current?.focus();
  }, [shown, canOpen]);

  if (!held) return null;

  const openShop = () => {
    setBusy(true);
    setProblem(null);
    void shop
      .setOpen(true)
      .catch((error: unknown) => setProblem(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };

  return (
    <div
      className="closed-shop-overlay no-print"
      data-shown={shown ? "true" : "false"}
      data-testid="closed-shop-overlay"
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
    >
      <div className="closed-shop-overlay-stage">
        <div className="closed-shop-card">
          <h2 id={titleId} className="type-section">
            {t("closedOverlayTitle")}
          </h2>
          <p id={bodyId} className="mt-2 max-w-form text-ink-soft">
            {t(canOpen ? "closedOverlayBody" : "closedOverlayBodyLook")}
          </p>
          {canOpen ? (
            <button ref={openRef} type="button" className={`${buttonClass("accent")} mt-5`} disabled={busy} data-testid="closed-shop-open" onClick={openShop}>
              {t("openShop")}
            </button>
          ) : null}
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
