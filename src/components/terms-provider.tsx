"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BOARD } from "@/lib/board";
import { ordersToFinish } from "@/lib/closed-shop";
import { getDanTerms, type DanTerms } from "@/lib/dan-terms";
import { useI18n } from "@/lib/i18n";
import { mustAccept, newTerms, type NewTerms } from "@/lib/new-terms";
import { useShop } from "@/lib/shop-context";
import { createLooks } from "@/lib/transfers";
import { useShopOpen } from "@/lib/use-shop-open";
import { isVisitor } from "@/lib/visitor";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
import { TermsLayer } from "./terms-gate";
import { useTransfers } from "./transfers-provider";
import { Button, CornerSpace } from "./ui";

/** How often it is asked, while terms wait to be accepted, whether they have been on another device. */
const CHECK_EVERY_MS = 60_000;

export type Terms = {
  /** What there is of them on this device: nothing, a band, or the whole page. */
  shown: NewTerms;
  /** The shop has never accepted any: Dan has only just published them. */
  first: boolean;
  /** Opens them over the page that is open. */
  read: () => void;
  /** Opens the shop: after the terms, when the owner has not accepted them. Going back from them leaves it closed. */
  openShop: () => Promise<void>;
  /** Asks the cloud again: they may have been accepted, or have changed. */
  check: () => Promise<void>;
};

const TermsContext = createContext<Terms | null>(null);

/** Dan's terms and this shop, on any page of the dashboard. */
export function useTerms(): Terms {
  const value = useContext(TermsContext);
  if (!value) throw new Error("useTerms must be used inside TermsProvider");
  return value;
}

/**
 * Whether the owner must accept Dan's terms (RK, 30 Nov 2026, DAN-73), and
 * how much of the screen that takes (DAN-270): a band while the shop is at
 * work, the whole page once it is closed and nothing is left to finish. The
 * terms lie over the page that is open, which stays as it was: a half-typed
 * item is still there afterwards, and a locked tablet is still locked.
 *
 * Asked only for the owner's own sign-in to the Dan cloud: never for Dan's
 * support session (the acceptance is the owner's own), never for a demo
 * shop's visitor (DAN-111). A check that fails, or a cloud that cannot say,
 * asks for nothing, so nobody is locked out by a passing hiccup.
 *
 * The cloud does not tell a dashboard of new terms, nor of a yes given on
 * another device. So it is asked when the page opens or is looked at again,
 * when the live channel is back, before the shop opens, and every minute
 * while they wait to be accepted.
 */
export function TermsProvider({ children }: { children: React.ReactNode }) {
  const shop = useShop();
  const { setOpen, cloud } = shop;
  const session = shop.persisted.session;
  const own = session && !session.support && !isVisitor(session) ? session : null;
  const cloudUrl = own?.cloudUrl ?? null;
  const cloudToken = own?.cloudToken ?? null;
  const key = cloudUrl && cloudToken ? `${cloudUrl} ${cloudToken}` : null;

  // Kept with the sign-in they were found for: another one starts unknown.
  const [found, setFound] = useState<{ key: string; terms: DanTerms | null } | null>(null);
  const [reading, setReading] = useState<{ key: string; why: "read" | "opening" } | null>(null);
  const terms = found && found.key === key ? found.terms : null;
  const needed = key === null ? false : found?.key === key ? mustAccept(terms) : null;
  /** The newest answer, at once: the state above follows a moment later. */
  const heard = useRef(found);
  const hear = useCallback((next: { key: string; terms: DanTerms | null }) => {
    heard.current = next;
    setFound(next);
  }, []);

  /** Whoever pressed Open the shop, and waits for the terms. */
  const waiting = useRef<((accepted: boolean) => void) | null>(null);
  const settle = useCallback((accepted: boolean) => {
    setReading(null);
    const tell = waiting.current;
    waiting.current = null;
    tell?.(accepted);
  }, []);

  // Answers can cross on a slow line: an older one never undoes a yes given since.
  const looks = useMemo(() => ({ key, order: createLooks() }), [key]);
  const check = useCallback(async () => {
    if (!key || !cloudUrl || !cloudToken) return;
    const look = looks.order.ask();
    try {
      const next = await getDanTerms(cloudUrl, cloudToken);
      if (!looks.order.use(look)) return;
      hear({ key, terms: next });
      if (!mustAccept(next)) settle(true);
    } catch {
      // What was known stays.
      if (!looks.order.isOld(look) && heard.current?.key !== key) hear({ key, terms: null });
    }
  }, [key, cloudUrl, cloudToken, looks, hear, settle]);

  useEffect(() => {
    if (!key) return;
    const ask = () => {
      if (document.visibilityState === "visible") void check();
    };
    // At first even in a tab that nobody looks at yet: a closed shop's page waits for the answer.
    const first = window.setTimeout(() => void check(), 0);
    document.addEventListener("visibilitychange", ask);
    return () => {
      window.clearTimeout(first);
      document.removeEventListener("visibilitychange", ask);
      // Signed out: whoever waited for the terms no longer does.
      settle(false);
    };
  }, [key, check, settle]);

  const dropped = useRef(false);
  useEffect(() => {
    if (cloud === "reconnecting" || cloud === "offline") dropped.current = true;
    if (cloud !== "connected" || !dropped.current) return;
    dropped.current = false;
    void check();
  }, [cloud, check]);

  useEffect(() => {
    if (!needed) return;
    const timer = window.setInterval(() => void check(), CHECK_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [needed, check]);

  const open = useShopOpen();
  const { waiting: transfers } = useTransfers();
  const shown = newTerms({
    needed,
    loaded: Boolean(shop.snapshot),
    open,
    toFinish: ordersToFinish(shop.snapshot?.board ?? DEFAULT_BOARD, shop.snapshot?.orders ?? []),
    transfers,
  });

  const read = useCallback(() => {
    if (key) setReading({ key, why: "read" });
  }, [key]);
  const openShop = useCallback(async () => {
    await check();
    // Not what this check said, but the newest: another one may have overtaken it with a yes.
    if (heard.current?.key === key && mustAccept(heard.current.terms)) {
      waiting.current?.(false);
      const accepted = await new Promise<boolean>((tell) => {
        waiting.current = tell;
        if (key) setReading({ key, why: "opening" });
      });
      if (!accepted) return;
    }
    await setOpen(true);
  }, [key, check, setOpen]);
  const accepted = (next: DanTerms) => {
    looks.order.pressed();
    if (key) hear({ key, terms: next });
    settle(true);
  };

  const first = !terms?.accepted;
  const value = useMemo<Terms>(() => ({ shown, first, read, openShop, check }), [shown, first, read, openShop, check]);
  const why = reading && reading.key === key ? reading.why : null;

  return (
    <TermsContext value={value}>
      {children}
      {needed && terms && cloudUrl && cloudToken && (why || shown === "page") ? (
        <TermsLayer
          status={terms}
          cloudUrl={cloudUrl}
          cloudToken={cloudToken}
          shopName={shop.snapshot?.shop.name ?? session?.shop.name ?? ""}
          why={why ?? "page"}
          onBack={shown === "page" ? null : () => settle(false)}
          onAccepted={accepted}
          onSignOut={shop.logout}
        />
      ) : null}
    </TermsContext>
  );
}

/** New terms, on every page of a shop at work (DAN-270): said to whoever stands there, for the owner to read when there is time. */
export function TermsBand({ pad = "px-3 md:px-8" }: { /** The padding of the page under it. */ pad?: string }) {
  const { t } = useI18n();
  const { shown, first, read } = useTerms();
  const open = shown === "band";
  return (
    // Lifted, as the page's title is, over the paper that a phone's board holds behind the corner tools (DAN-183).
    <Collapse open={open} className="no-print relative z-[11]">
      {open ? (
        <div className={`flow-root bg-paper-deep py-2 ${pad}`} role="status" data-testid="terms-band">
          <CornerSpace className="h-13" />
          <div className="flex min-w-48 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="min-w-0 flex-[1_1_14rem]">{t(first ? "termsBandFirst" : "termsBandChanged")}</p>
            <Button variant="neutral" onClick={read} data-testid="terms-band-read">
              {t("termsBandRead")}
            </Button>
          </div>
        </div>
      ) : null}
    </Collapse>
  );
}
