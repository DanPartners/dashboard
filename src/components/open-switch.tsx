"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { isDanError } from "@/lib/errors";
import { getTablesNow, tablesAtClosing } from "@/lib/floor";
import { kindOf } from "@/lib/flows";
import { closedByDanWords, formatPence } from "@/lib/format";
import { messageForError, useI18n } from "@/lib/i18n";
import { isLateInTheUk } from "@/lib/late-food";
import { notYetWords } from "@/lib/setup-next";
import { fullNow } from "@/lib/ordering";
import { useScreenOn } from "@/lib/screen-on";
import { sellsFood } from "@/lib/shop-capabilities";
import { useShop } from "@/lib/shop-context";
import { writePersisted } from "@/lib/storage";
import { useFirstDay } from "@/lib/use-first-day";
import { useShopOpen } from "@/lib/use-shop-open";
import { isVisitor } from "@/lib/visitor";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { useTerms } from "./terms-provider";
import { Button, CornerSpace, Dialog, Switch } from "./ui";

/**
 * Open and closed (DAN-88). Open, customers can order online and at a table;
 * closed, they can read the menu but not order. The shop's own manual orders
 * work either way. The owner opens and closes it here; the cloud closes it by
 * itself when no dashboard has been open for five minutes.
 *
 * Until a customer could order at all (nothing on the menu, or no payment
 * that works), open and closed mean nothing yet: the card says what is
 * missing in the switch's place, and nothing says closed (DAN-220).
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

/** Closed, for a shop customers could order from: a shop not ready yet is neither open nor closed. */
export function useShopClosed(): boolean {
  const opening = useOpening();
  const day = useFirstDay();
  return Boolean(opening && !opening.open) && day?.canOrder !== false;
}

/** "Dan closed the shop at 20:14: no dashboard was open for 5 minutes.", when the cloud closed it by itself, with the day when that was not today; else null. */
export function useClosedByDan(): string | null {
  const { t, locale } = useI18n();
  const opening = useOpening();
  // The day it is, as this screen came up: a closing of another day is said with its day (DAN-211, text 48).
  const [now] = useState(() => Date.now());
  if (!opening || opening.open || opening.reason !== "no_dashboard") return null;
  return closedByDanWords(opening.since ?? null, now, t, locale);
}

/** Whether the closed band is over this page. Not on Orders, which has its own line or cover (DAN-264): the band would repeat the same Open the shop. */
export function useClosedBandShown(): boolean {
  const closed = useShopClosed();
  return usePathname() !== "/shop/orders" && closed;
}

/**
 * From 10pm to 5am in the UK, beside every button that opens a shop selling
 * food or drink, and the switch in Settings (DAN-288): hot food sold late may
 * need a licence. Not in the menus: while the shop is closed the page beside
 * them has a button of its own, with this line.
 */
export function LateFood({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const ordering = useShop().snapshot?.ordering;
  const [late, setLate] = useState(() => isLateInTheUk(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => setLate(isLateInTheUk(new Date())), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  if (!late || !ordering || !sellsFood(kindOf(ordering.shopType, ordering.settings))) return null;
  return (
    <p className={`type-hint text-ink-soft ${className}`} data-testid="late-food">
      {t("lateFood")}
    </p>
  );
}

/**
 * The switch: at the foot of the side menu, over the ordering site's QR code
 * (RK, 20 Dec 2026, DAN-174; under the shop's name before), at the top of a
 * phone's menu (DAN-152), and in Settings, Ordering. In the menus it says
 * under Open or Closed what that means for a customer, when that is known.
 * Not for a demo shop's visitor (DAN-111): opening and closing is the
 * owner's. Not open yet, it says what is missing, with no switch (DAN-220).
 */
export function OpenSwitch({ place }: { place: "menu" | "phone" | "settings" }) {
  const { t } = useI18n();
  const shop = useShop();
  const opening = useOpening();
  const { openShop } = useTerms();
  const shown = useOpenSwitchShown();
  const day = useFirstDay();
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Closing ends every table: the tables that would lose something, asked about first (DAN-275).
  const [atTables, setAtTables] = useState<ReturnType<typeof tablesAtClosing> | null>(null);
  if (!opening || !shown) return null;
  if (day && !day.canOrder) {
    return (
      <div className={place === "phone" ? "mt-3" : ""} data-testid={`open-switch-${place}`} data-open="not_yet">
        <span className="block type-sub leading-tight">{t("shopNotYet")}</span>
        <span className="block type-hint text-balance text-ink-soft" data-testid="open-switch-says">
          {notYetWords(day, t)}
        </span>
        {/* Orders has the list itself. */}
        {pathname === "/shop/orders" ? null : (
          <Link href="/shop/orders" className="inline-flex min-h-control items-center type-hint font-medium underline underline-offset-4" data-testid="open-switch-left">
            {t("notYetSee")}
          </Link>
        )}
      </div>
    );
  }
  const send = (work: Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    void work
      .catch((error: unknown) => setProblem(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  const session = shop.persisted.session;
  const flip = () => {
    if (!opening.open) return send(openShop());
    // Tables that have items not sent, or still have to pay, are named before the shop closes (DAN-275). Tables that cannot be read are not asked about.
    send(
      (session?.cloudUrl && session.cloudToken ? getTablesNow({ url: session.cloudUrl, token: session.cloudToken }).catch(() => []) : Promise.resolve([])).then(async (tables) => {
        const found = tablesAtClosing(tables);
        if (found.ordering > 0 || found.owing > 0) setAtTables(found);
        else await shop.setOpen(false);
      }),
    );
  };
  return (
    <div className={place === "phone" ? "mt-3" : ""} data-testid={`open-switch-${place}`} data-open={opening.open ? "true" : "false"}>
      <div className={`flex items-center justify-between ${place === "settings" ? "gap-3" : "gap-2"}`}>
        <span className="min-w-0">
          <span className={`block type-sub leading-tight ${opening.open ? "" : "text-accent-ink"}`}>
            <Roll variant="fade">{t(opening.open ? "shopOpen" : "shopClosed")}</Roll>
          </span>
          {place === "settings" ? (
            <span className="block type-hint text-ink-soft">{t("shopOpenHint")}</span>
          ) : (
            // Open, it says that customers can order only when the cloud says they can, and not while a limit turns some away (DAN-265).
            <span className="block type-hint text-balance text-ink-soft" data-testid="open-switch-says">
              {opening.open ? (day && fullNow(opening).length === 0 ? t("shopOpenSays") : null) : t("shopClosedSays")}
            </span>
          )}
        </span>
        <Switch
          on={opening.open}
          aria-label={t("shopOpenLabel")}
          busy={busy}
          data-testid="open-switch"
          onClick={flip}
        />
      </div>
      {problem ? (
        <p role="alert" className="mt-1 type-hint text-accent-ink">
          {problem}
        </p>
      ) : null}
      {atTables ? (
        <Dialog open title={t("closeShopYes")} onClose={() => setAtTables(null)} data-testid="close-shop-ask">
          <div className="space-y-stack">
            {atTables.ordering > 0 ? (
              <p data-testid="close-shop-ordering">{atTables.ordering === 1 ? t("closeShopOrderingOne") : t("closeShopOrdering").replace("{n}", String(atTables.ordering))}</p>
            ) : null}
            {atTables.owing > 0 ? (
              <p data-testid="close-shop-owing">
                {(atTables.owing === 1 ? t("closeShopOwingOne") : t("closeShopOwing").replace("{n}", String(atTables.owing))).replace("{total}", formatPence(atTables.owingPence))}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={() => {
                  setAtTables(null);
                  send(shop.setOpen(false));
                }}
                data-testid="close-shop-yes"
              >
                {t("closeShopYes")}
              </Button>
              <Button type="button" variant="neutral" onClick={() => setAtTables(null)} data-testid="close-shop-no">
                {t("closeShopNo")}
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
      {/* Said once on each device, the first time the shop is open there (DAN-211, text 41). */}
      {opening.open && !shop.persisted.keepOpenTold && !isVisitor(shop.persisted.session) ? (
        <div className="mt-2 space-y-2 notice" role="note" data-testid="keep-open-note">
          <p className="type-hint">{t("keepOpenNote")}</p>
          <Button variant="neutral" onClick={() => writePersisted({ keepOpenTold: true })} data-testid="keep-open-ok">
            {t("keepOpenOk")}
          </Button>
        </div>
      ) : null}
      {place === "settings" ? <LateFood className="mt-2" /> : null}
    </div>
  );
}

/** While the shop is closed, a band on every screen, saying why when the cloud closed it. */
export function ClosedBand({ plain = false }: { plain?: boolean } = {}) {
  const { t } = useI18n();
  const { openShop } = useTerms();
  const opening = useOpening();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const closed = useClosedBandShown();
  const why = useClosedByDan();
  // It opens its space and the page below moves with it; opening the shop folds it away (DAN-113).
  return (
    <Collapse open={closed} className="no-print">
      {opening && closed ? (
        <div className="flow-root bg-paper-deep px-3 py-2 md:px-8" role="status" data-testid="closed-band" data-reason={opening.reason}>
          <CornerSpace className="h-13" />
          {/* Beside the corner tools where they leave it 12rem. With less, beneath them, the whole width (DAN-190). */}
          <div className="flex min-w-48 flex-wrap items-center justify-between gap-3">
            <p className="min-w-0">
              <span className="type-tag text-accent-ink">{t("shopClosed")}</span> <span>{t("closedBand")}</span>
              {why ? (
                <span className="block type-hint text-ink-soft" data-testid="closed-why">
                  {why}
                </span>
              ) : null}
            </p>
            {/* A locked tablet does one job (DAN-211, text 50): it says that the shop is closed, and opens nothing. */}
            {plain ? null : (
            <Button
              variant="accent"
              busy={busy}
              data-testid="closed-band-open"
              onClick={() => {
                setBusy(true);
                setProblem(null);
                void openShop()
                  // Refused, for want of a phone number for one: it says why, as every other Open the shop does (DAN-273).
                  .catch((error: unknown) => setProblem(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
                  .finally(() => setBusy(false));
              }}
            >
              {t("openShop")}
            </Button>
            )}
            {problem ? (
              <p role="alert" className="basis-full type-hint text-accent-ink" data-testid="closed-band-problem">
                {problem}
              </p>
            ) : null}
            {plain ? null : <LateFood className="basis-full" />}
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
 * visitor: a demo never closes by itself (DAN-105). Not before customers can
 * order (DAN-220): there is nothing to close, and the owner leaves for Stripe.
 */
export function useLeaveWarning() {
  const shop = useShop();
  const real = Boolean(shop.persisted.session) && !isVisitor(shop.persisted.session);
  const open = useShopOpen();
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

/**
 * While a real shop is open and Orders or the Floor plan is in view, the
 * browser is asked to keep the screen on (DAN-211, text 41): the owner's phone
 * may be the shop's only screen. It does not help once the phone is locked or
 * another app is opened, which is why the note beside the switch says so.
 */
export function useScreenOnWhileOpen() {
  const shop = useShop();
  const real = Boolean(shop.persisted.session) && !isVisitor(shop.persisted.session);
  const open = useShopOpen();
  const pathname = usePathname();
  useScreenOn(real && open && (pathname === "/shop/orders" || pathname === "/shop/floor" || pathname.startsWith("/shop/floor/")));
}
