"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { isDanError } from "@/lib/errors";
import { formatClock } from "@/lib/format";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { isVisitor } from "@/lib/visitor";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
import { Button, CornerSpace, Switch } from "./ui";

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

/** Whether this screen has the switch: the cloud knows open and closed, and it is not a demo shop's visitor (DAN-111). */
export function useOpenSwitchShown(): boolean {
  const shop = useShop();
  return Boolean(useOpening()) && !isVisitor(shop.persisted.session);
}

/** Whether the closed band is over this page. Not on Orders, which has its own overlay and card: the band would repeat the same Open the shop. */
export function useClosedBandShown(): boolean {
  const opening = useOpening();
  const pathname = usePathname();
  return Boolean(opening && !opening.open) && pathname !== "/shop/orders";
}

/**
 * The switch: at the foot of the side menu, over the ordering site's QR code
 * (RK, 20 Dec 2026, DAN-174; under the shop's name before), at the top of a
 * phone's menu (DAN-152), and in Settings, Ordering. In the menus it says
 * under Open or Closed what that means for a customer. Not for a demo shop's
 * visitor (DAN-111): opening and closing is the owner's.
 */
export function OpenSwitch({ place }: { place: "menu" | "phone" | "settings" }) {
  const { t } = useI18n();
  const shop = useShop();
  const opening = useOpening();
  const shown = useOpenSwitchShown();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!opening || !shown) return null;
  const flip = () => {
    setBusy(true);
    setProblem(null);
    void shop
      .setOpen(!opening.open)
      .catch((error: unknown) => setProblem(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  return (
    <div className={place === "phone" ? "mt-3" : ""} data-testid={`open-switch-${place}`} data-open={opening.open ? "true" : "false"}>
      <div className={`flex items-center justify-between ${place === "settings" ? "gap-3" : "gap-2"}`}>
        <span className="min-w-0">
          <span className={`block type-sub leading-tight ${opening.open ? "" : "text-accent-ink"}`}>{t(opening.open ? "shopOpen" : "shopClosed")}</span>
          {place === "settings" ? (
            <span className="block type-hint text-ink-soft">{t("shopOpenHint")}</span>
          ) : (
            <span className="block type-hint text-balance text-ink-soft" data-testid="open-switch-says">
              {t(opening.open ? "shopOpenSays" : "shopClosedSays")}
            </span>
          )}
        </span>
        <Switch
          on={opening.open}
          aria-label={t("shopOpenLabel")}
          disabled={busy}
          data-testid="open-switch"
          onClick={flip}
        />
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
  const opening = useOpening();
  const [busy, setBusy] = useState(false);
  const closed = useClosedBandShown();
  const at = opening?.since ? formatClock(new Date(opening.since)) : null;
  // It opens its space and the page below moves with it; opening the shop folds it away (DAN-113).
  return (
    <Collapse open={closed} className="no-print">
      {opening && closed ? (
        <div className="flow-root border-b border-rule bg-paper-deep px-3 py-2 md:px-8" role="status" data-testid="closed-band" data-reason={opening.reason}>
          <CornerSpace className="h-13" />
          {/* Beside the corner tools where they leave it 12rem. With less, beneath them, the whole width (DAN-190). */}
          <div className="flex min-w-48 flex-wrap items-center justify-between gap-3">
            <p className="min-w-0">
              <span className="type-tag text-accent-ink">{t("shopClosed")}</span> <span>{t("closedBand")}</span>
              {opening.reason === "no_dashboard" ? (
                <span className="block type-hint text-ink-soft" data-testid="closed-why">
                  {t("closedByDan").replace("{time}", at ?? "")}
                </span>
              ) : null}
            </p>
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
          </div>
        </div>
      ) : null}
    </Collapse>
  );
}

/**
 * While a real shop is open, the browser asks before the dashboard is left:
 * with no dashboard open, the cloud closes the shop after five minutes. The
 * browser words the question itself; a page cannot. Not for a demo shop's
 * visitor: a demo never closes by itself (DAN-105).
 */
export function useLeaveWarning() {
  const shop = useShop();
  const opening = useOpening();
  const real = Boolean(shop.persisted.session) && !isVisitor(shop.persisted.session);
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
