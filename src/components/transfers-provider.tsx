"use client";

import { isDanError } from "@/lib/errors";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { KITCHEN_ROUTE } from "@/lib/focus";
import { GraphQLDanClient } from "@/lib/graphql-client";
import { useShop } from "@/lib/shop-context";
import { queueSound } from "@/lib/sound-queue";
import { createLooks, isLate, onTransfers, startedToWait } from "@/lib/transfers";
import type { AwaitingPayment } from "@/lib/types";

const CHECK_EVERY_MS = 10_000;
/** How long the first answer may take before the page says that it does not know. The usual one is well inside it. */
const SLOW_MS = 1_000;

/**
 * How many transfers wait. Until the cloud has first answered: "asking", the
 * moment of the usual quick answer, then "unknown", when it is slow or has
 * failed. Neither is none.
 */
export type WaitingTransfers = number | "asking" | "unknown";

export type Transfers = {
  /** Those that wait for the money, the oldest first. */
  waits: AwaitingPayment[];
  /** Those whose time ran out or that were marked not received, the last to end first (DAN-272). */
  late: AwaitingPayment[];
  /** How many wait, one being answered counted until the board is read again. */
  waiting: WaitingTransfers;
  /** The cloud has answered at least once. */
  answered: boolean;
  /** Why a press on Paid or Not received was not taken, in the cloud's words; null in it where there are none. Null when there is nothing to say. */
  error: { message: string | null; code?: string } | null;
  /** The last look at the list failed: what is shown is what was last known, or, before the first answer, nothing is known (DAN-211, text 65). */
  cannotCheck: boolean;
  /** The money has arrived: the order goes to the board, late or not. */
  paid: (entry: AwaitingPayment) => Promise<void>;
  /** It has not: the customer is told. */
  notReceived: (entry: AwaitingPayment) => Promise<void>;
};

const nobody = async () => {};
const NONE: Transfers = { waits: [], late: [], waiting: 0, answered: false, error: null, cannotCheck: false, paid: nobody, notReceived: nobody };
const TransfersContext = createContext<Transfers>(NONE);

/** The shop's bank transfers, on any page of the dashboard. */
export const useTransfers = () => useContext(TransfersContext);

// The code goes with the sentence, so the card can say it in the language on the screen (DAN-211, text 56).
const wentWrong = (caught: unknown) => ({ message: caught instanceof Error ? caught.message : null, code: isDanError(caught) ? caught.code : undefined });

type State = {
  /** Whose they are: another sign-in starts without them. */
  key: string;
  list: AwaitingPayment[];
  error: { message: string | null; code?: string } | null;
  cannotCheck: boolean;
  answered: boolean;
  overdue: boolean;
  /** Waiting ones being answered, until the board is read again: still counted, or a closed shop's cover would come and go before the paid order is there. */
  settling: string[];
};
const fresh = (key: string): State => ({ key, list: [], error: null, cannotCheck: false, answered: false, overdue: false, settling: [] });

/**
 * Asks the Dan cloud which bank transfers wait, on every page of the
 * dashboard and in this one place (DAN-272): every 10 seconds, when the live
 * channel says that one started or ended, and after a press. The list on
 * Orders, the number beside Orders in the menu and the floor plan read it
 * from here. One that starts to wait is told with the usual banner, and rings
 * as a new order does (RK, 24 Dec 2026): it ends by itself in 30 minutes. Not
 * on the kitchen screen, where the 叮 is a ticket's (DAN-133).
 */
export function TransfersProvider({ children }: { children: React.ReactNode }) {
  const shop = useShop();
  const { tellNotice, retryRemote } = shop;
  const session = shop.persisted.session;
  // The switch is for what a customer may choose. Off, or not known yet, says nothing of whether one waits: the cloud is asked all the same (DAN-264).
  const off = shop.snapshot?.ordering.settings.bankTransfer === false;
  const cloudUrl = session?.mode === "remote" ? (session.cloudUrl ?? null) : null;
  const cloudToken = session?.mode === "remote" ? (session.cloudToken ?? null) : null;
  const asks = Boolean(cloudUrl && cloudToken);
  const key = `${cloudUrl} ${cloudToken}`;

  const [state, setState] = useState<State>(() => fresh(key));
  if (state.key !== key) setState(fresh(key));
  const { list, error, cannotCheck, answered, overdue, settling } = state;
  /** Changes what is known of this sign-in's transfers; an answer about an earlier one changes nothing. */
  const change = useCallback((to: (current: State) => Partial<State>) => setState((current) => (current.key === key ? { ...current, ...to(current) } : current)), [key]);

  const pathname = usePathname();
  const quiet = shop.persisted.soundMuted || pathname === KITCHEN_ROUTE;
  const quietNow = useRef(quiet);
  useEffect(() => {
    quietNow.current = quiet;
  }, [quiet]);

  const looks = useMemo(() => ({ key, order: createLooks() }), [key]);
  const known = useRef<{ key: string; ids: Set<string> } | null>(null);

  // Nothing here may change at a render, as `t` does: the look below starts again with it, and asks the cloud at once (DAN-211).
  const load = useCallback(async () => {
    if (!cloudUrl || !cloudToken) return;
    const look = looks.order.ask();
    try {
      const next = await new GraphQLDanClient(cloudUrl, cloudToken).getAwaitingPayments();
      if (!looks.order.use(look)) return;
      const before = known.current?.key === key ? known.current.ids : null;
      for (const entry of startedToWait(before, next)) {
        tellNotice({ id: entry.id, transfer: entry, href: "/shop/orders" });
        if (!quietNow.current) queueSound(`transfer|${entry.id}`);
      }
      known.current = { key, ids: new Set([...(before ?? []), ...next.map((entry) => entry.id)]) };
      change(() => ({ list: next, error: null, cannotCheck: false, answered: true }));
    } catch {
      if (!looks.order.isOld(look)) change(() => ({ cannotCheck: true }));
    }
  }, [cloudUrl, cloudToken, key, looks, change, tellNotice]);

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    tick();
    const stop = onTransfers(tick);
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stop();
      window.clearInterval(timer);
    };
  }, [cloudUrl, cloudToken, load]);

  useEffect(() => {
    if (!asks || answered) return;
    const timer = window.setTimeout(() => change(() => ({ overdue: true })), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [asks, answered, change]);

  const answering = useRef(new Set<string>());
  const answer = useCallback(
    async (entry: AwaitingPayment, work: (client: GraphQLDanClient) => Promise<void>, after: (list: AwaitingPayment[]) => AwaitingPayment[]) => {
      // Pressed again while the first press is on its way: the cloud would only say that it is answered already.
      if (!cloudUrl || !cloudToken || answering.current.has(entry.id)) return;
      answering.current.add(entry.id);
      if (!isLate(entry)) change((current) => ({ settling: [...current.settling, entry.id] }));
      try {
        await work(new GraphQLDanClient(cloudUrl, cloudToken));
        looks.order.pressed();
        change((current) => ({ list: after(current.list) }));
        await Promise.all([load(), retryRemote().catch(() => undefined)]);
      } catch (caught) {
        // It may have been answered on another device: the list first, then what went wrong.
        looks.order.pressed();
        await load();
        change(() => ({ error: wentWrong(caught) }));
      } finally {
        answering.current.delete(entry.id);
        change((current) => ({ settling: current.settling.filter((id) => id !== entry.id) }));
      }
    },
    [cloudUrl, cloudToken, looks, change, load, retryRemote],
  );
  const paid = useCallback(
    (entry: AwaitingPayment) =>
      answer(
        entry,
        (client) => client.markBankTransferPaid(entry.id),
        (current) => current.filter((other) => other.id !== entry.id),
      ),
    [answer],
  );
  const notReceived = useCallback(
    (entry: AwaitingPayment) =>
      answer(
        entry,
        (client) => client.rejectBankTransfer(entry.id),
        (current) => current.map((other) => (other.id === entry.id ? { ...other, state: "rejected" as const } : other)),
      ),
    [answer],
  );

  const value = useMemo<Transfers>(() => {
    if (!asks) return NONE;
    const waits = list.filter((entry) => !isLate(entry));
    const count = waits.length + settling.filter((id) => !waits.some((entry) => entry.id === id)).length;
    return {
      waits,
      late: list.filter(isLate),
      waiting: answered ? count : !overdue && !cannotCheck ? "asking" : off ? 0 : "unknown",
      answered,
      error,
      // In a shop whose switch is off, with none on the list: nothing to say.
      cannotCheck: cannotCheck && !(off && list.length === 0),
      paid,
      notReceived,
    };
  }, [asks, list, settling, answered, overdue, error, cannotCheck, off, paid, notReceived]);

  return <TransfersContext value={value}>{children}</TransfersContext>;
}
