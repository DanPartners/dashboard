"use client";

import { useEffect, useState } from "react";
import { isDanError } from "@/lib/errors";
import { formatClock } from "@/lib/format";
import { messageForError, useI18n } from "@/lib/i18n";
import { useIsOwner, useShop } from "@/lib/shop-context";
import { Button } from "./ui";

/**
 * Open and closed (DAN-88). Open, customers can order online and at a table;
 * closed, they can read the menu but not order. The shop's own manual orders
 * work either way. The owner opens and closes it here; the cloud closes it by
 * itself when no dashboard has been open for five minutes.
 */

/** The shop's state, or null when the cloud does not know open and closed. */
function useOpening() {
  const shop = useShop();
  return shop.snapshot?.ordering.opening ?? null;
}

/**
 * The switch: under the shop's name in the side menu, at the top of More on
 * a phone, and in Settings, Ordering. Only the owner can flip it; anyone else
 * reads it.
 */
export function OpenSwitch({ place }: { place: "menu" | "more" | "settings" }) {
  const { t } = useI18n();
  const shop = useShop();
  const owner = useIsOwner();
  const opening = useOpening();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!opening) return null;
  const flip = () => {
    setBusy(true);
    setProblem(null);
    void shop
      .setOpen(!opening.open)
      .catch((error: unknown) => setProblem(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  return (
    <div className={place === "settings" ? "" : "mt-3"} data-testid={`open-switch-${place}`} data-open={opening.open ? "true" : "false"}>
      <div className="flex items-center justify-between gap-3">
        <span>
          <span className={`block type-sub leading-tight ${opening.open ? "" : "text-accent-ink"}`}>{t(opening.open ? "shopOpen" : "shopClosed")}</span>
          {place === "settings" ? <span className="block type-hint text-ink-soft">{t("shopOpenHint")}</span> : null}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={opening.open}
          aria-label={t("shopOpenLabel")}
          disabled={!owner || busy}
          data-testid="open-switch"
          className={`relative h-control w-20 shrink-0 cursor-pointer border transition-colors active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${opening.open ? "border-ink bg-ink" : "border-rule bg-paper-deep"}`}
          onClick={flip}
        >
          <span className={`absolute top-1 size-8 bg-paper transition-[left] ${opening.open ? "left-[calc(100%-2.25rem)]" : "left-1"}`} aria-hidden />
        </button>
      </div>
      {problem ? (
        <p role="alert" className="mt-1 type-hint text-accent-ink">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** While the shop is closed, a band on every screen, saying why when the cloud closed it. */
export function ClosedBand() {
  const { t } = useI18n();
  const shop = useShop();
  const owner = useIsOwner();
  const opening = useOpening();
  const [busy, setBusy] = useState(false);
  if (!opening || opening.open) return null;
  const at = opening.since ? formatClock(new Date(opening.since)) : null;
  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-rule bg-paper-deep py-2 pr-[calc(var(--corner)+0.75rem)] pl-3 md:pl-8" role="status" data-testid="closed-band" data-reason={opening.reason}>
      <p className="min-w-0">
        <span className="type-tag text-accent-ink">{t("shopClosed")}</span> <span>{t("closedBand")}</span>
        {opening.reason === "no_dashboard" ? (
          <span className="block type-hint text-ink-soft" data-testid="closed-why">
            {t("closedByDan").replace("{time}", at ?? "")}
          </span>
        ) : null}
      </p>
      {owner ? (
        <Button
          variant="accent"
          disabled={busy}
          data-testid="closed-band-open"
          onClick={() => {
            setBusy(true);
            void shop
              .setOpen(true)
              .catch(() => undefined)
              .finally(() => setBusy(false));
          }}
        >
          {t("openShop")}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * While a real shop is open, the browser asks before the dashboard is left:
 * with no dashboard open, the cloud closes the shop after five minutes. The
 * browser words the question itself; a page cannot. Not in the demo.
 */
export function useLeaveWarning() {
  const shop = useShop();
  const opening = useOpening();
  const real = shop.persisted.session?.mode !== "demo" && Boolean(shop.persisted.session);
  const open = opening?.open === true;
  useEffect(() => {
    if (!real || !open) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers need a value; none shows it.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [real, open]);
}
