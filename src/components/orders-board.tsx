"use client";

import Link from "next/link";
import { ArrowLeft, Check, Eye, EyeOff, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, ViewTransition } from "react";
import { OFFLINE_AFTER_MS } from "@/lib/cloud-light";
import { unanswered } from "@/lib/graphql-client";
import { isToPay, owesAtCollected } from "@/lib/paying";
import { FEATURES } from "@/lib/features";
import { ago, formatPence, fulfilmentLabel, paymentBadge, orderLabel, phoneDigits, placedAt, primaryName, secondaryName } from "@/lib/format";
import { cloudMessage, errorWords, useI18n, type CopyKey } from "@/lib/i18n";
import { fullNow, type FullKind } from "@/lib/ordering";
import { useShop } from "@/lib/shop-context";
import { useStill, useStillRow, type Still } from "@/lib/still";
import { useTapGuard, type TapGuard } from "@/lib/tap-guard";
import { useBoardColour } from "@/lib/use-board-colour";
import { useBoardTravel } from "@/lib/use-board-travel";
import { dropPlan } from "@/lib/board-drag";
import { useTicketDrag } from "@/lib/use-ticket-drag";
import { isAccepting } from "@/lib/printing";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { backStep, boardTracks, columnGloss, columnName, columnOf, completedCount, DEFAULT_BOARD, inWaitingOrder, nextStep, shownColumns, waitsToPay, type Board, type BoardColumn, type NextStep } from "@/lib/board";
import type { Order } from "@/lib/types";
import { billLines, discountLines, lineDetails, PROMO_LINE } from "@/lib/ticket";
import { lineSignature } from "@/lib/pricing";
import { BackOnSale } from "./back-on-sale";
import { LineAllergens, LineDetails, SetParts } from "./line-details";
import { CollectedAsk } from "./collected-ask";
import { Button, buttonClass, Dialog, OtherName, PageTitle, Pill, Segment, Segmented } from "./ui";
import { AwaitingTransfers } from "./awaiting-transfers";
import { useTransfers } from "./transfers-provider";
import { NewOrderSoundNotice, NewOrderSoundToggle, useNewOrderSound } from "./new-order-sound";
import { NotPrinted, PrintOnAcceptToggle, printAccepted } from "./print-ticket";
import { WhereStrip } from "./where-strip";
import { OrdersList } from "./orders-list";
import { PlanNotice } from "./plan-notice";
import { PaidDifference } from "./paid-difference";
import { cancelLines, RefundFailures, RefundNote } from "./refund-note";
import { SquareFirstNote } from "./square-first-note";
import { canReject, cancelPlan, courierBooked } from "@/lib/order-edit";
import { ordersToFinish } from "@/lib/closed-shop";
import { CREATE_ORDER_ROUTE } from "@/lib/focus";
import { writePersisted } from "@/lib/storage";
import { crossfade } from "@/lib/crossfade";
import { isSample } from "@/lib/samples";
import { isVisitor } from "@/lib/visitor";
import type { KitchenPart } from "@/lib/kitchen";
import { useKitchen, useKitchenProgress } from "@/lib/use-kitchen";
import { useTablet, useWide } from "@/lib/use-wide";
import { useFirstDay } from "@/lib/use-first-day";
import { ClosedShopLine, ClosedShopOverlay } from "./closed-shop-overlay";
import { FirstDayOnOrders } from "./first-day";
import { useShopClosed } from "./open-switch";

/** The line above the board for each limit that is reached (DAN-265). The transfers' line stands on their own card. */
const FULL_WORDS: Record<Exclude<FullKind, "TRANSFER">, CopyKey> = { PAID: "ordersFullPaid", COUNTER: "ordersFullCounter", TABLE: "ordersFullTable", CARD: "ordersFullCard" };

/**
 * The Orders page: every order, as the board or as a list (kept per device).
 * The top row holds Create order at the left and, at the right, what this
 * device does as orders come in, then Board or List (RK, 20 Dec 2026,
 * DAN-175). A tablet locked to the orders board shows the board, and an
 * order's own page from it.
 *
 * On a phone (RK, 21 Dec 2026, DAN-183) the same row is there, at the right
 * as on a computer, with Board and List in words. Under it the board's
 * columns are a bar of tabs that stays at the top of the screen as the
 * tickets scroll. Create order floats at the bottom right, level with the
 * menu button at the bottom left (DAN-152).
 *
 * A new order sounds here and on no other page (DAN-93); a bank transfer that
 * starts to wait sounds on every page but the kitchen's (DAN-272). The mute
 * is in the top row, at the right.
 *
 * From a tablet up the board's completed column can be hidden on this
 * device, by an eye in its own title beside its count. Hidden, it is a slim
 * strip at the board's right edge that still says how many orders it holds,
 * and a tap on the strip brings it back (DAN-175). A phone always has it,
 * as one of the tabs.
 *
 * Closed, the shop still finishes what it has (DAN-264): while an order is
 * in New, Preparing or Ready, or a bank transfer waits, one line above the
 * board says so and everything can be pressed. With nothing left the board
 * is covered; the top row and the list never are.
 */
export function OrdersScreen() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const locked = shop.persisted.focus?.position === "board";
  const layout = locked ? "board" : shop.persisted.ordersLayout;
  // A demo's visitor works the board; taking an order at the till is the owner's (DAN-111).
  const visitor = isVisitor(shop.persisted.session);
  const closed = useShopClosed();
  // What is left to finish. Bank transfers are not on the board: their own list says how many, once it knows.
  const toFinish = ordersToFinish(shop.snapshot?.board ?? DEFAULT_BOARD, shop.snapshot?.orders ?? []);
  const { waiting: transfers } = useTransfers();
  const nothingOnBoard = layout === "board" && toFinish === 0;
  const covered = closed && nothingOnBoard && transfers === 0;
  // Not in the moment before the transfers are known either: a line that comes only to go again. Slow or failed, the line it is (DAN-211).
  const lined = closed && !(nothingOnBoard && (transfers === 0 || transfers === "asking"));
  // Until customers can order, the one filled button is on the list's next job, not on Create order (DAN-220).
  const notYet = useFirstDay()?.canOrder === false;
  const sound = useNewOrderSound();
  // What this device does as orders come in: the new-order sound, and printing the orders it accepts (DAN-107).
  const deviceToggles = (
    <>
      <NewOrderSoundToggle sound={sound} />
      <PrintOnAcceptToggle />
    </>
  );
  // New order is always there: the till switch is gone (DAN-91).

  // Board or list: the one crossfades into the other (DAN-113).
  const view = useRef<HTMLDivElement>(null);
  const choose = (choice: "board" | "list") => {
    if (choice === layout) return;
    crossfade(view.current, () => writePersisted({ ordersLayout: choice }));
  };

  return (
    // Room under the last ticket on a phone, so the floating button does not sit on its buttons.
    <div className={`relative isolate pb-14 md:pb-0 ${covered ? "flex min-h-[calc(100dvh-8rem)] flex-col" : ""}`} data-orders-layout={layout} data-shop-closed={closed ? "true" : "false"}>
      {/* (Lifted over the paper a phone's tabs hold behind the corner tools, DAN-183.) */}
      {locked ? null : <PageTitle className="relative z-[11] mb-4" title={t("ordersTitle")} gloss={locale === "zh-Hant" ? "Orders" : "訂單"} />}
      {/* What is left before customers can order (DAN-220): the owner's, so not on a tablet locked to the board. */}
      {locked ? null : <FirstDayOnOrders />}
      {/* Dan changed the shop's plan (DAN-211, text 47): what that means for customers, until it is closed. Not a demo's visitor's to close. */}
      {visitor ? null : <PlanNotice />}
      {locked ? null : (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 md:mb-5">
          {/* Create order, at the left for the board and the list (RK, 20 Dec 2026, DAN-175: it was the last thing in New). A demo's visitor has none; a phone has it floating in the corner. */}
          {visitor ? null : (
            <div className="hidden md:block">
              <Link href={CREATE_ORDER_ROUTE} className={buttonClass(notYet ? "neutral" : "accent")} data-testid="create-order">
                <Plus className="size-5 shrink-0" strokeWidth={2.25} aria-hidden />
                {t("createOrder")}
              </Link>
            </div>
          )}
          {/* At the right, on a phone too (RK, 21 Dec 2026, DAN-183): what this device does as orders come in, then Board or List, in words. */}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 md:gap-3">
            {deviceToggles}
            <Segmented label={t("ordersLayout")}>
              {(["board", "list"] as const).map((choice) => (
                <Segment key={choice} pressed={layout === choice} className="min-w-20" onClick={() => choose(choice)} data-testid={`orders-layout-${choice}`}>
                  {t(choice === "board" ? "ordersBoard" : "ordersList")}
                </Segment>
              ))}
            </Segmented>
          </div>
        </div>
      )}
      {/* Locked to the board: no top row, so the mute and the print switch stand alone above the board. */}
      {locked ? <div className="mb-3 flex justify-end gap-2">{deviceToggles}</div> : null}
      {visitor ? (
        <p className="mb-5 max-w-form type-hint text-ink-soft" data-testid="visitor-note">
          {t("ordersVisitorNote")}
        </p>
      ) : null}
      {/* Ordinary calls work and the live connection does not: said above the board, and gone by itself once it is live (DAN-266). */}
      {shop.liveBlocked ? (
        <p className="mb-4 max-w-form notice-bad text-sm" role="status" data-testid="live-blocked">
          {t("ordersLiveBlocked")}
        </p>
      ) : null}
      <NewOrderSoundNotice sound={sound} />
      {/* Which limit of waiting orders is reached, and what lets customers in again (DAN-265). Each line goes by itself. */}
      {fullNow(shop.snapshot?.ordering.opening)
        .filter((entry) => entry.kind !== "TRANSFER")
        .map((entry) => (
          <p key={entry.kind} className="mb-3 max-w-list notice-bad type-hint" role="status" data-testid="orders-full" data-kind={entry.kind}>
            {t(FULL_WORDS[entry.kind as Exclude<FullKind, "TRANSFER">]).replace("{limit}", String(entry.limit))}
          </p>
        ))}
      <ClosedShopLine open={lined} orders={toFinish} transfers={typeof transfers === "number" ? transfers : 0} />
      <AwaitingTransfers />
      {/* Every order, cancelled ones included: that is where a refund fails. */}
      <RefundFailures orders={shop.snapshot?.orders ?? []} />
      {/* What crosses over when Board or List is chosen (DAN-113): the top row stays as it is. */}
      <div className={`relative ${covered ? "min-h-80 flex-1" : ""}`}>
        <div ref={view} inert={covered || undefined}>
          {layout === "list" ? <OrdersList /> : <OrdersBoard />}
        </div>
        <ClosedShopOverlay covered={covered} />
      </div>
      <BackOnSale />
      {/* On a phone, Create order floats in the thumb's corner, level with the menu button (DAN-152). */}
      {!locked && !visitor ? (
        <Link
          href={CREATE_ORDER_ROUTE}
          aria-label={t("createOrder")}
          data-tip={t("createOrder")}
          className={`no-print fixed right-3 bottom-[var(--float-bottom)] z-20 grid size-14 place-items-center rounded-full shadow-float transition-[background-color,color,transform] duration-150 active:scale-[0.94] md:hidden ${notYet ? "bg-paper-raised text-ink hover:bg-paper-raised-tint" : "bg-accent text-on-accent hover:bg-accent-deep"}`}
          data-testid="create-order-fab"
        >
          <Plus className="size-6" strokeWidth={2.5} aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}

function OrdersBoard() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const shown = useBoardColour();
  // Putting the completed column away is for a tablet and up; a phone always has it, as a tab (RK, 21 Dec 2026, DAN-183).
  const wide = useWide();
  const putAway = useCompleted().hidden;
  const hideCompleted = wide && putAway;
  const columns = shownColumns(board, hideCompleted);
  // From a tablet up, a column that is not on show keeps a slim strip (DAN-175).
  const tracks = boardTracks(
    board,
    columns,
    board.columns.filter((column) => !columns.includes(column)),
  );
  // While a column is shown or hidden: the tracks ease over SHIFT_MS, and the column fades.
  const [shift, setShift] = useState({ hidden: hideCompleted, moving: false });
  if (shift.hidden !== hideCompleted) setShift({ hidden: hideCompleted, moving: true });
  useEffect(() => {
    if (!shift.moving) return;
    const timer = window.setTimeout(() => setShift((now) => ({ ...now, moving: false })), SHIFT_MS + 50);
    return () => window.clearTimeout(timer);
  }, [shift]);
  const [chosen, setFocus] = useState<string>(columns[0].id);
  // A column removed or hidden meanwhile: back to the first.
  const focus = columns.some((column) => column.id === chosen) ? chosen : columns[0].id;
  const [now, setNow] = useState(() => Date.now());
  const [cardError, setCardError] = useState<string | null>(null);
  // A red line about a lost line goes when the light in the corner is green again: at once when the light had left green,
  // or after the 10 seconds the light itself takes to turn. Any other red line stays until the next press (DAN-211, text 66).
  const [cardLost, setCardLost] = useState(false);
  const sawDown = useRef(false);
  const sayError = (message: string | null, lost = false) => {
    sawDown.current = false;
    setCardError(message);
    setCardLost(message !== null && lost);
  };
  const link = shop.cloud;
  useEffect(() => {
    if (!cardLost) return;
    if (link !== "connected") {
      sawDown.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      setCardError(null);
      setCardLost(false);
    }, sawDown.current ? 0 : OFFLINE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [cardLost, link]);
  const guard = useTapGuard();
  const still = useStill();
  // Tickets travel between columns, arrive and leave: nothing pops (DAN-57).
  const columnsRef = useRef<HTMLDivElement>(null);
  useBoardTravel(columnsRef);
  // Which kitchen stations are done with each order, while the shop uses kitchen screens (DAN-133).
  const kitchen = useKitchen();
  const progress = useKitchenProgress(Boolean(kitchen?.on));

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const orders = (shop.snapshot?.orders ?? []).filter((order) => order.status !== "cancelled");
  const inColumn = (id: string) => orders.filter((order) => columnOf(board, order)?.id === id);
  const customers = shop.snapshot?.customers ?? [];
  const locked = shop.persisted.focus?.position === "board";

  /*
    A ticket is carried to another column (RK, 21 Dec 2026, DAN-186): with a
    mouse, or with press and hold under a finger. Let go over another column,
    the board asks first ("Move #0006 to Ready?") and nothing moves until
    Move order. The owner's move is to any column, as on the order's own page;
    a demo's visitor moves an order one step on. Not on a phone, which shows
    one column at a time.
  */
  const owner = !isVisitor(shop.persisted.session);
  const planFor = (id: string, to: string | null) => {
    const order = orders.find((entry) => entry.id === id);
    return order ? { order, plan: dropPlan(board, order, to, owner) } : null;
  };
  const [asking, setAsking] = useState<{ order: Order; column: BoardColumn; by: "owner" | "step" } | null>(null);
  const [moving, setMoving] = useState(false);
  const drag = useTicketDrag(columnsRef, {
    enabled: wide,
    allows: (id, to) => planFor(id, to)?.plan.kind === "move",
    onDrop: (id, to) => {
      const found = planFor(id, to);
      if (!found || found.plan.kind === "none") return;
      if (found.plan.kind === "refused") {
        sayError(t("dragOneStep"));
        return;
      }
      sayError(null);
      setAsking({ order: found.order, column: found.plan.column, by: found.plan.by });
    },
  });
  // The question is left open while somebody else moves or finishes its order (DAN-211, text 62): it closes by itself,
  // and the board says so. Not while this tablet's own confirmed move is on its way.
  const askedNow = asking ? orders.find((entry) => entry.id === asking.order.id) : undefined;
  if (asking && !moving && (!askedNow || columnOf(board, askedNow)?.id !== columnOf(board, asking.order)?.id)) {
    setAsking(null);
    setCardError(t("dragSomeoneMoved").replace("{order}", orderLabel(asking.order.number, t("numberWaiting"))));
    setCardLost(false);
  }
  // `paid`: the answer to "Has it been paid?" for an order to collect that goes to Completed (DAN-211, text 71): marked paid first.
  const confirmMove = (paid = false) => {
    if (!asking) return;
    const { order, column, by } = asking;
    const done = guard.run(async () => {
      if (paid) await shop.markOrderPaid(order.id);
      return by === "owner" ? await shop.moveOrderTo(order, column.id) : (await shop.advanceOrder(order), order);
    }, order.id);
    if (!done) return;
    setMoving(true);
    // Carried out of New on a device set to print what it accepts: its ticket prints (DAN-107).
    const printing = shop.persisted.printOnAccept && isAccepting(board, order, column.id);
    void done
      .then((moved) => {
        if (printing) printAccepted(moved ?? order);
      })
      .catch((error: unknown) => sayError(errorWords(error, t), unanswered(error)))
      .finally(() => {
        setMoving(false);
        setAsking(null);
      });
  };

  return (
    <div>
      {cardError ? (
        <p className="mb-4 notice-bad text-sm" role="alert">
          {cardError}
        </p>
      ) : null}

      {/*
        A phone's tabs (RK, 21 Dec 2026, DAN-183): New, Preparing, Ready and
        Completed, every one always there, each with its count under its
        name. The bar stays at the top of the screen while the tickets scroll
        under it: below whatever band is stuck there (--band) and the corner
        tools (--corner-row). Paper is held behind the corner tools' row
        (fixed, so it takes no room and covers nothing in the page's own
        flow but what scrolls up there), so no ticket shows through beside
        the corner; the page's title is lifted over it.
      */}
      {/* (Only made on a phone: a count made while out of sight would have no size when it came into sight.) */}
      {wide ? null : (
        <div
          className="sticky top-[calc(var(--band,0px)+var(--corner-row,0px))] z-10 -mx-3 mb-3 bg-paper px-3 pt-1 pb-2 before:fixed before:inset-x-0 before:top-(--band,0px) before:h-[calc(var(--corner-row,0px)+1px)] before:bg-paper md:hidden"
          data-testid="orders-row"
        >
          <Segmented label={t("ordersTitle")} className="flex w-full">
            {columns.map((column) => (
              <Segment
                key={column.id}
                pressed={focus === column.id}
                className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5! leading-none"
                onClick={() => setFocus(column.id)}
                data-testid="column-tab"
                data-column={column.id}
              >
                {/* As large as the reading size asks, up to what lets four names stand side by side on the phone (DAN-190). */}
                <span className="max-w-full truncate text-[min(0.8125rem,3.9vw)] leading-tight">{columnName(column, locale)}</span>
                <span className="flex items-center gap-1 text-xs">
                  <span aria-hidden className="stage-dot size-1.5" style={{ "--stage": shown(column.colour) } as React.CSSProperties} />
                  <span className="tabular-nums" data-testid="tab-count">
                    <Roll>{String(inColumn(column.id).length)}</Roll>
                  </span>
                </span>
              </Segment>
            ))}
          </Segmented>
        </div>
      )}

      {/*
        A track per column, New one column like the rest (RK, 21 Dec 2026,
        DAN-183; it was split into To pay and Paid). Closer gaps below a wide
        screen. Never narrower than a docket can be read: it scrolls sideways
        instead. The completed column hidden, its track closes to a slim
        strip and the others widen into the room, all easing together
        (boardTracks).
      */}
      <div
        ref={columnsRef}
        className="relative md:grid md:grid-cols-(--tracks) md:overflow-x-auto md:transition-[grid-template-columns] md:duration-300 md:ease-travel md:[--board-gap:0.75rem] motion-reduce:transition-none xl:[--board-gap:1.5rem]"
        style={{ "--tracks": tracks.tracks } as React.CSSProperties}
        data-testid="board-columns"
        data-hide-completed={hideCompleted ? "true" : "false"}
        data-drag={wide ? "on" : "off"}
      >
        {board.columns.map((column) => {
          const list = inWaitingOrder(column.role, inColumn(column.id));
          const docket = (order: Order) => (
            <Docket
              key={order.id}
              order={order}
              board={board}
              colour={shown(column.colour)}
              now={now}
              rewardReady={customers.some((customer) => customer.id === phoneDigits(order.phone) && customer.stamps >= 10)}
              locked={locked}
              guard={guard}
              still={still}
              onError={sayError}
              stations={progress.get(order.id)}
              carried={drag.carried === order.id}
            />
          );
          const onShow = columns.includes(column);
          const completed = column.role === "completed";
          const shifting = shift.moving && completed;
          const place = tracks.places.get(column.id);
          return (
            <section
              key={column.id}
              // Not on show, it is a slim strip: only from a tablet up, as a phone has every column.
              // While a ticket is carried, the column it may be let go over is marked, as tall as the screen allows.
              className={`rounded-panel transition-[background-color] duration-150 md:relative md:col-(--at) data-[drop=true]:bg-tint-2 ${drag.carried ? "md:min-h-[60vh]" : ""} ${onShow ? (focus === column.id ? "" : "hidden md:block") : "hidden md:flex md:flex-col"} ${shifting ? "overflow-hidden" : ""}`}
              style={{ "--at": place } as React.CSSProperties}
              aria-label={columnName(column, locale)}
              data-column={column.id}
              data-shown={onShow ? "true" : "false"}
              data-drop={drag.over === column.id ? "true" : undefined}
            >
              {/* Its edge is drawn over its tickets, which fill the column from side to side (DAN-190). */}
              {drag.over === column.id ? (
                <span aria-hidden className="pointer-events-none absolute inset-0 z-10 rounded-panel border-2 border-dashed border-accent transition-opacity duration-150 starting:opacity-0" />
              ) : null}
              {!onShow ? <CompletedStrip column={column} /> : null}
              {/* Put away, the column fades as its track closes, then is gone; shown again, it fades in as its track opens. */}
              <div
                className={`md:transition-[opacity,display] md:transition-discrete md:duration-200 motion-reduce:transition-none ${onShow ? (shifting ? "md:delay-100 md:starting:opacity-0" : "") : "hidden opacity-0 md:absolute md:inset-x-0 md:top-0"}`}
                inert={!onShow || undefined}
              >
                {/*
                  Not on a phone: the tab above says the column and its count. The dot is the stage's, the same
                  one its tickets carry (RK, 22 Dec 2026, DAN-191). Exactly as high as one control, on one line
                  or two, so the first ticket of every column starts on the same line. Smaller in a narrow column, so
                  the longest name, its count (three figures on a busy day) and the eye stand side by side in the
                  narrowest (DAN-190): there the completed column's title goes without its dot.
                */}
                <div className="@container/title mb-1 hidden h-control items-center justify-between gap-1 px-0.5 md:flex">
                  <h2 className="flex min-w-0 items-baseline gap-1.5 type-sub text-base leading-tight @min-[12rem]/title:gap-2 @min-[12rem]/title:text-lg">
                    <span aria-hidden className={`stage-dot mb-px shrink-0 ${completed ? "@max-[10rem]/title:hidden" : ""}`} style={{ "--stage": shown(column.colour) } as React.CSSProperties} />
                    <span className="min-w-0">
                      {columnName(column, locale)}
                      <OtherName className="text-sm font-normal text-ink-soft">{columnGloss(column, locale)}</OtherName>
                    </span>
                  </h2>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="text-sm font-medium tabular-nums text-ink-soft" data-testid="column-count">
                      <Roll>{String(list.length)}</Roll>
                    </span>
                    {completed ? <CompletedEye /> : null}
                  </span>
                </div>
                {/* An empty column just stays empty (RK, 20 Dec 2026, DAN-175). */}
                {/* To pay and paid together; a ticket still to pay is drawn muted (RK, 21 Dec 2026, DAN-183). */}
                <div className="space-y-4">{list.map(docket)}</div>
              </div>
            </section>
          );
        })}
      </div>

      {asking ? (
        <Dialog
          open
          title={t("dragAsk").replace("{order}", orderLabel(asking.order.number, t("numberWaiting"))).replace("{column}", columnName(asking.column, locale))}
          onClose={() => {
            if (!moving) setAsking(null);
          }}
          data-testid="move-confirm"
        >
          <p className="text-ink-soft">{t("dragAskFrom").replace("{column}", columnName(columnOf(board, asking.order) ?? asking.column, locale))}</p>
          {/* Carried out of New before it is paid (DAN-239): it may go, and whoever carries it is told. */}
          {isToPay(asking.order) && isAccepting(board, asking.order, asking.column.id) ? (
            <p className="mt-1 font-medium text-warn-ink" data-testid="move-to-pay">
              {t("dragAskToPay").replace("{amount}", formatPence(asking.order.totalPence))}
            </p>
          ) : null}
          {/* To Completed while an order to collect is still to pay: the money is asked about here, in the box that asks about the move (DAN-211, text 71). */}
          {asking.column.role === "completed" && owesAtCollected(asking.order) ? (
            <div className="mt-1">
              <CollectedAsk order={asking.order} busy={moving} onAnswer={(paid) => confirmMove(paid)} onCancel={() => setAsking(null)} />
            </div>
          ) : (
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="neutral" disabled={moving} onClick={() => setAsking(null)} data-testid="move-cancel">
              {t("cancel")}
            </Button>
            {/*
              Move order is the button in hand when the popup opens: the carry was the ask. A popup puts its first
              button in hand unless one is marked `autofocus` in the page itself, which React's own autoFocus is not.
            */}
            <Button
              ref={(button) => {
                button?.setAttribute("autofocus", "");
              }}
              type="button"
              variant="accent"
              busy={moving}
              onClick={() => confirmMove()}
              data-testid="move-yes"
            >
              {t("dragConfirm")}
            </Button>
          </div>
          )}
        </Dialog>
      ) : null}
    </div>
  );
}

/** How long the board's columns take to widen or close up as the completed column is hidden or shown: the board's duration-300. */
const SHIFT_MS = 300;

/**
 * The board's completed column on this device, shown or hidden, kept with the
 * device's other choices, and how many orders it holds. Until someone
 * chooses, a tablet has it put away and a computer shows it (DAN-225).
 */
function useCompleted() {
  const shop = useShop();
  const tablet = useTablet();
  const hidden = shop.persisted.completed ? shop.persisted.completed === "hidden" : tablet;
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  return { hidden, count: completedCount(board, shop.snapshot?.orders ?? []), toggle: () => writePersisted({ completed: hidden ? "shown" : "hidden" }) };
}

/**
 * Hides the completed column: an eye with no words, in the column's own
 * title beside its count (RK, 20 Dec 2026, DAN-175). A narrow, quiet icon
 * with no fill until the pointer is on it (RK, 21 Dec 2026, DAN-183): it is
 * a tidy-up, not one of the board's actions.
 */
function CompletedEye() {
  const { t } = useI18n();
  const completed = useCompleted();
  const label = t("hideCompleted");
  return (
    // A full tap (DAN-78) around a narrow mark: the button is a control wide, reaching back towards the count (in a narrow title, under it: DAN-190) so it takes little more than a narrow icon's room, and only the narrow mark at its right shows under the pointer.
    <button type="button" aria-label={label} data-tip={label} className="group -ml-6 inline-grid size-control shrink-0 cursor-pointer items-center justify-items-end @min-[12rem]/title:-ml-2" onClick={completed.toggle} data-testid="toggle-completed" data-hidden="false">
      <span className={`${GHOST_MARK} h-control w-6 @min-[12rem]/title:w-8`} data-testid="toggle-completed-mark">
        <EyeOff className="size-[1.125rem] shrink-0" aria-hidden />
      </span>
    </button>
  );
}

/** A quiet button: no edge, and a fill only when the pointer is on it or it is pressed. */
const GHOST =
  "inline-grid cursor-pointer place-items-center rounded-control text-ink-soft transition-[background-color,color] duration-150 hover:bg-tint-2 hover:text-ink active:bg-tint-4 motion-reduce:transition-none";
/** The same, as the mark inside a button wider than it looks (the button is the `group`). */
const GHOST_MARK =
  "inline-grid place-items-center rounded-full text-ink-soft transition-[background-color,color] duration-150 group-hover:bg-tint-2 group-hover:text-ink group-active:bg-tint-4 motion-reduce:transition-none";

/**
 * The completed column put away (RK, 20 Dec 2026, DAN-175): a narrow strip,
 * the board's height, with the eye where it was in the title, the count in
 * strong ink, so what is out of sight is still plain, and the column's name
 * down its length. As quiet as the eye that put it away (DAN-183). The whole
 * strip brings the column back.
 */
function CompletedStrip({ column }: { column: BoardColumn }) {
  const { t, locale } = useI18n();
  const completed = useCompleted();
  const label = `${t("showCompleted")} (${completed.count})`;
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      className={`${GHOST} hidden min-h-40 w-full flex-1 content-start justify-items-center gap-3 bg-tint-1 py-3 md:grid md:starting:opacity-0`}
      onClick={completed.toggle}
      data-testid="completed-strip"
    >
      <Eye className="size-[1.125rem] shrink-0" aria-hidden />
      <span className="inline-grid min-w-6 place-items-center rounded-full bg-ink px-1.5 text-sm leading-6 font-medium tabular-nums text-paper" data-testid="completed-count">
        <Roll>{String(completed.count)}</Roll>
      </span>
      <span className="type-label [writing-mode:vertical-rl]" aria-hidden>
        {columnName(column, locale)}
      </span>
    </button>
  );
}

/** One order as a docket: on the board, and under its row in the list. */
function Slip({
  order,
  board,
  colour,
  now,
  rewardReady,
  locked,
  guard,
  still,
  onError,
  detailsLink = true,
  bill = false,
  onSettled,
  stations,
  carried = false,
}: {
  order: Order;
  board: Board;
  /** The column's colour: the docket's dot. */
  colour: string;
  now: number;
  rewardReady: boolean;
  /** In focus mode: where the food goes, big, at the top. */
  locked: boolean;
  guard: TapGuard;
  /** On a board, where tickets move: a tap counts only on a ticket that stands still, and why a button did not go through is said in the ticket (DAN-211, text 62). */
  still?: Still;
  /** `lost`: nobody answered the press, so the words go when the line is back (DAN-211, text 66). */
  onError: (message: string | null, lost?: boolean) => void;
  /** False on the order's own page: everywhere else a tap on the ticket opens it (DAN-172). */
  detailsLink?: boolean;
  /** The bill's charges and discounts above the total: on the order's own page. */
  bill?: boolean;
  /** Settled beside the difference on a changed, paid order (DAN-273): on the order's own page, for whoever may change it. */
  onSettled?: (order: Order) => void;
  /** The kitchen stations with something on the order, and which are done (DAN-133): on the board while it is in the kitchen. */
  stations?: KitchenPart[];
  /** Being carried to another column (DAN-186): it stays in its place, faded, until the move is confirmed. */
  carried?: boolean;
}) {
  const { t, locale } = useI18n();
  const shop = useShop();
  // A demo's visitor opens an order to look at it, not to change it (DAN-111).
  const visitor = isVisitor(shop.persisted.session);
  const router = useRouter();
  // The order's own page, where it is changed, printed and looked at in full (DAN-172).
  const details = detailsLink ? `/shop/orders/${order.id}` : null;
  const [busy, setBusy] = useState(false);
  // Why a button of this ticket did not go through, above its buttons; gone with the next press (DAN-211, text 62).
  const [said, setSaid] = useState<string | null>(null);
  const tell = (message: string | null, lost?: boolean) => (still ? setSaid(message) : onError(message, lost));
  const row = useStillRow<HTMLDivElement>(still);
  // Reject on a new ticket (DAN-131): asks once, saying what happens to the money.
  const [rejecting, setRejecting] = useState(false);
  const rejectable = canReject(order, shop.persisted.session);
  // Collected on an order to collect that is still to pay (DAN-211, text 71): asks once whether it was paid.
  const [askingPaid, setAskingPaid] = useState(false);
  // The step button's move; `paid` marks the order paid first.
  const stepOn = (paid: boolean) => {
    const done = guard.run(async () => {
      if (paid) await shop.markOrderPaid(order.id);
      return await shop.advanceOrder(order);
    }, order.id);
    if (!done) return;
    setBusy(true);
    tell(null);
    // Accepted on a device set to print what it accepts: its ticket prints (DAN-107).
    const printing = step?.kind === "accept" && shop.persisted.printOnAccept;
    void done
      .then((moved) => {
        // The order as the cloud answered it: one cancelled meanwhile prints nothing (DAN-211, text 38).
        if (printing) printAccepted(moved ?? order);
      })
      .catch((error: unknown) => {
        tell(cloudMessage(error, t), unanswered(error));
      })
      .finally(() => {
        setBusy(false);
        setAskingPaid(false);
      });
  };
  // Waiting in New to be paid (RK, 21 Dec 2026, DAN-183): the ticket is muted, flat on grey, until it is. Its buttons stay as they are.
  const held = waitsToPay(board, order, shop.snapshot?.ordering.tablePaysAtEnd ?? false);
  // Such a ticket has Mark paid and no Accept, but on the order's own page, where it can be accepted before it is paid (RK, 23 Dec 2026, DAN-239).
  const step = held && details ? null : nextStep(board, order);
  const next = step ? { label: stepLabel(step, order, t, locale) } : null;
  // Moving an order back is the owner's: the cloud refuses a visitor's (DAN-105).
  const back = visitor ? null : backStep(board, order);
  const problem = Boolean(order.courier?.problem);
  // Where the order is, as a dot in its column's colour (RK, 22 Dec 2026, DAN-191); a cancelled one is nowhere.
  const stage = order.status === "cancelled" ? null : columnOf(board, order);
  const badge = paymentBadge(order, t);
  const placed = placedAt(order.createdAt, now, locale);
  // Placed on another day: the day is with the time, which then needs more room.
  const dated = placed.length > 5;

  return (
    // A slip of paper: no border, a card's corners at the top, a soft shadow under its torn foot (DAN-113, DAN-191).
    <div className={`relative transition-opacity duration-150 ${held ? "" : "slip-shadow"} ${carried ? "opacity-40" : ""}`} data-travel={order.id} data-dragging={carried ? "true" : undefined}
      // A ticket that has just moved takes no tap and does not open its order (DAN-211, text 62).
      {...row}
    >
      <article
        className={`group/docket @container/docket torn rounded-t-panel px-4 pt-4 md:px-3 xl:px-4 transition-[background-color,color] delay-500 duration-300 ${held ? "bg-paper-deep text-ink-soft" : "bg-paper-raised"} ${details ? "cursor-pointer" : ""}`}
        data-order-id={order.id}
        data-to-pay={held ? "true" : "false"}
        // A tap anywhere that is not a button or a link opens the order (RK, 20 Dec 2026, DAN-172); not while text is being picked out.
        onClick={(event) => {
          if (!details || event.defaultPrevented) return;
          if ((event.target as HTMLElement).closest("a, button, input, select, textarea, label")) return;
          if (window.getSelection()?.toString()) return;
          router.push(details);
        }}
      >
        {locked ? (
          <div className="mb-2">
            <WhereStrip order={order} />
          </div>
        ) : null}
        {/*
          The number, then how it is paid as a badge beside it, with when it
          was placed at the top right and how long ago in brackets (RK, 20 Dec
          2026, DAN-172). The time floats, so that on a narrow column a long
          badge drops under the number and has the ticket's whole width.
          Narrower still, or with a date, the badge stays with the number and
          the time has a line of its own. The space after a badge runs into the
          ticket's own edge, so it never sends one down that would have fitted
          (DAN-190).
        */}
        <div className={`-mr-2 flow-root ${dated ? "@max-[17rem]:flex @max-[17rem]:flex-wrap @max-[17rem]:items-center" : "@max-[11rem]:flex @max-[11rem]:flex-wrap @max-[11rem]:items-center"}`} data-testid="docket-head">
          <h3 className="mr-2.5 inline align-middle type-number snug:mr-1.5 snug:text-[1.375rem]">
            {details ? (
              // The way to the order's own page for a keyboard or a screen reader; a tap anywhere on the ticket goes there too.
              <Link href={details} className="rounded-small decoration-2 underline-offset-4 group-hover/docket:underline" data-testid="docket-number" aria-label={`${t("orderTitle")} ${orderLabel(order.number, t("numberWaiting"))}`}>
                {orderLabel(order.number, t("numberWaiting"))}
              </Link>
            ) : (
              <span data-testid="docket-number">{orderLabel(order.number, t("numberWaiting"))}</span>
            )}
          </h3>
          <p
            className={`float-right mr-2 ml-1 pt-1 text-right type-hint whitespace-nowrap tabular-nums text-ink-soft snug:text-[0.8125rem] ${dated ? "@max-[17rem]:order-last @max-[17rem]:ml-0 @max-[17rem]:w-full @max-[17rem]:text-left @max-[17rem]:whitespace-normal" : "@max-[11rem]:order-last @max-[11rem]:ml-0 @max-[11rem]:w-full @max-[11rem]:text-left @max-[11rem]:whitespace-normal"}`}
            data-testid="docket-placed"
          >
            <time dateTime={order.createdAt}>{placed}</time> ({ago(order.createdAt, now, locale, t("justNow"))})
          </p>
          {/* To pay or Paid, and nothing more (RK, 21 Dec 2026, DAN-183): amber until it is paid, then green (DAN-191), wherever the ticket is. */}
          {badge ? (
            <Pill tone={badge.paid ? "ok" : "warn"} className="my-0.5 mr-2 align-middle last:mr-0 snug:mr-1 snug:px-2 snug:text-[0.8125rem]" data-testid="docket-payment" data-paid={badge.paid ? "true" : "false"}>
              {badge.text}
            </Pill>
          ) : null}
          {/* The owner changed it after it was placed: everyone can see that it was. */}
          {order.status === "cancelled" ? (
            <Pill tone="strong" className="my-0.5 mr-2 align-middle" data-testid="docket-cancelled">
              {t(order.rejected ? "statusRejected" : "statusCancelled")}
            </Pill>
          ) : order.editCount ? (
            <Pill className="my-0.5 mr-2 align-middle" data-testid="docket-changed">
              {t("changedMark")}
            </Pill>
          ) : null}
          {/* A demo's sample order, in this tab only (DAN-111). */}
          {isSample(order.id) ? (
            <Pill className="my-0.5 mr-2 align-middle" data-testid="docket-sample">
              {t("sampleOrder")}
            </Pill>
          ) : null}
        </div>
        <p className="mt-1.5 type-hint text-ink-soft">
          {/* The order's stage, in its column's colour (DAN-191). On the order's own page no column names it, so the word is beside it. */}
          {stage ? (
            <span
              aria-hidden
              className="stage-dot mr-1.5 align-[0.0625rem] delay-500"
              style={{ "--stage": problem ? "var(--color-accent)" : held ? "var(--color-warn)" : colour } as React.CSSProperties}
              data-testid="docket-stage"
            />
          ) : null}
          {stage && !details ? <span className="font-medium text-ink">{columnName(stage, locale)} · </span> : null}
          {t(order.source === "online" ? "sourceOnline" : order.source === "phone" ? "sourcePhone" : "sourceCounter")}
          {order.fulfilment === "eat_in" ? null : ` · ${fulfilmentLabel(order, t)}`}
        </p>
        {order.fulfilment === "eat_in" ? (
          <p data-testid="docket-table" className="type-sub leading-tight">
            {fulfilmentLabel(order, t)}
          </p>
        ) : null}
        {/* Something on it is only for people aged 18 or over (DAN-296): said to whoever hands it over, as on its printed tickets. */}
        {order.ageCheck && order.status !== "cancelled" ? (
          <p className="mt-2">
            <Pill tone="strong" wrap data-testid="docket-age">
              {t("ageCheck")}
            </Pill>
          </p>
        ) : null}
        {/* Each item: its number, its name, how many. The quantity takes no more than its digits, so the name has the rest; on the
            narrowest ticket, a tablet held upright, the number does the same, so a word like mushrooms stays whole (DAN-190). */}
        <ul className="mt-3.5 space-y-2 snug:mt-2.5 snug:space-y-1.5">
          {order.lines.map((line) => (
            <li key={lineSignature(line)} className="grid grid-cols-[minmax(1.75rem,auto)_minmax(0,1fr)_auto] gap-x-1.5 text-[0.9375rem] leading-snug snug:grid-cols-[minmax(1.5rem,auto)_minmax(0,1fr)_auto] snug:gap-x-1 snug:text-sm snug:@max-[9rem]/docket:grid-cols-[minmax(1.1875rem,auto)_minmax(0,1fr)_auto]">
              <span className={`font-display tabular-nums ${held ? "text-accent-deep" : "text-accent-ink"}`}>{line.number}</span>
              <span className="min-w-0 break-words">
                <span className={`font-medium ${held ? "" : "text-ink"}`}>{primaryName(line.nameEn, line.nameZh, locale)}</span>
                <OtherName>{secondaryName(line.nameEn, line.nameZh, locale)}</OtherName>
                <SetParts parts={line.components} className="text-ink-soft" />
                <LineDetails details={lineDetails(line)} className="text-ink-soft" />
                {/* On the order's own page: the board's small dockets have no room for them. */}
                {details ? null : <LineAllergens line={line} className="text-ink-soft" />}
              </span>
              <span className="text-right tabular-nums">×{line.qty}</span>
            </li>
          ))}
        </ul>
        {stations && stations.length > 0 ? (
          <p className="mt-3 flex flex-wrap gap-1.5" data-testid="docket-stations">
            {stations.map((part) => (
              <span
                key={part.stationId}
                className={`inline-flex items-center gap-1 rounded-small px-2.5 py-1 text-sm leading-5 font-medium transition-[background-color,color] duration-300 ${part.done ? "bg-ok-soft text-ok-ink" : "bg-tint-2 text-ink-soft"}`}
                data-testid="docket-station"
                data-done={part.done ? "true" : "false"}
              >
                {part.done ? <Check className="size-3.5" aria-hidden /> : null}
                {part.name}
                {part.done ? <span className="sr-only"> {t("kitchenStationDone")}</span> : null}
              </span>
            ))}
          </p>
        ) : null}
        {order.customerName || order.phone ? (
          <p className="mt-3.5 text-sm">
            {order.customerName}
            {order.phone ? <span className="text-ink-soft"> · {order.phone}</span> : null}
          </p>
        ) : null}
        {order.address ? <p className="type-hint text-ink-soft">{order.address}</p> : null}
        {/* As on paper, also while the ticket is drawn muted: an allergy may stand here (DAN-211, text 65). */}
        {order.notes ? (
          <p className="mt-1.5 text-[0.9375rem] leading-snug font-semibold wrap-anywhere text-ink" data-testid="docket-note">
            {t("docketNote")}
            {order.notes}
          </p>
        ) : null}
        {/* The bill's charges and discounts, then the promo code (DAN-67), each with what it came to, above the total. */}
        {bill && (order.addons?.length || order.promo) ? (
          <ul className="mt-3 space-y-0.5 text-sm" data-testid="docket-bill">
            {billLines(order).map((line) => (
              <li key={line.id} className="flex justify-between gap-3" data-testid={line.id.startsWith(PROMO_LINE) ? "docket-promo" : "docket-addon"}>
                <span className="min-w-0">
                  {primaryName(line.nameEn, line.nameZh, locale)}
                  {line.rate ? <span className="text-ink-soft"> {line.rate}</span> : null}
                </span>
                <span className="shrink-0 tabular-nums">{line.amount}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {/* A ticket without its bill still names every discount that is not a promo code, with what it took off (DAN-211, text 88): staff see that one was claimed. */}
        {!bill && discountLines(order).length > 0 ? (
          <ul className="mt-3 space-y-0.5 text-sm" data-testid="docket-discounts">
            {discountLines(order).map((line) => (
              <li key={line.id} className="flex justify-between gap-3" data-testid="docket-discount">
                <span className="min-w-0">{primaryName(line.nameEn, line.nameZh, locale)}</span>
                <span className="shrink-0 tabular-nums">{line.amount}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <PaidDifference order={order} settle={onSettled ? { guard, onSettled } : undefined} className="mt-2" />
        <SquareFirstNote order={order} className="mt-2" />
        <RefundNote order={order} className="mt-2" />
        {rejecting && rejectable ? (
          <RejectConfirm
            order={order}
            busy={busy}
            onKeep={() => setRejecting(false)}
            onReject={() => {
              const done = guard.run(() => shop.rejectOrder(order.id), order.id);
              if (!done) return;
              setBusy(true);
              tell(null);
              void done
                .then(() => setRejecting(false))
                .catch((error: unknown) => tell(cloudMessage(error, t), unanswered(error)))
                .finally(() => setBusy(false));
            }}
          />
        ) : null}
        {/*
          One row (RK, 20 Dec 2026, DAN-172): the total at the left, what the
          shop does to the order at the right, the main step furthest right.
          Edit and Print are on the order's own page, a tap on the ticket away.
          The buttons keep their order for a keyboard (the main step first)
          and are laid out from the right; on a narrow column they go under
          the total and share its width, and stack upwards if they must, so the
          main step stays in the ticket's bottom right corner.
        */}
        {said ? (
          <p className="mt-3 type-hint text-accent-ink" role="alert" data-testid="docket-error">
            {said}
          </p>
        ) : null}
        {/* Accepted here, and the browser did not open its print box (DAN-211, text 38). */}
        <NotPrinted order={order} />
        <div className="@container mt-4 snug:mt-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5" data-testid="docket-foot">
          {/* The order's number is the one big figure; the total is plain to read, not a second headline. */}
          <p className="shrink-0 type-amount" data-testid="docket-total">
            {formatPence(order.totalPence)}
            {order.deliveryFeePence ? (
              <span className="ml-2 font-body text-sm whitespace-nowrap text-ink-soft">
                {t("deliveryFeeShort")} {formatPence(order.deliveryFeePence)}
              </span>
            ) : null}
          </p>
          <div className="ml-auto flex flex-row-reverse flex-wrap-reverse items-center gap-2 empty:hidden @max-[17rem]:grow @max-[17rem]:*:grow @max-[17rem]:*:px-3.5 @max-[14.5rem]:*:px-3" data-testid="docket-actions">
          {rejecting && rejectable ? null : (
            <>
              {next ? (
                <Button
                  variant="accent"
                  disabled={busy}
                  onClick={() => {
                    // Collected on an order that is still to pay asks about the money once (DAN-211, text 71).
                    if (step?.column.role === "completed" && owesAtCollected(order)) setAskingPaid(true);
                    else stepOn(false);
                  }}
                >
                  {next.label}
                </Button>
              ) : null}
              {back ? (
                <Button
                  variant="neutral"
                  disabled={busy}
                  aria-label={`${t("sendBackTo")} ${columnName(back, locale)}`}
                  onClick={() => {
                    const done = guard.run(() => shop.sendBack(order), order.id);
                    if (!done) return;
                    setBusy(true);
                    tell(null);
                    void done.catch((error: unknown) => tell(cloudMessage(error, t), unanswered(error))).finally(() => setBusy(false));
                  }}
                >
                  <ArrowLeft className="size-4 shrink-0" aria-hidden />
                  {columnName(back, locale)}
                </Button>
              ) : null}
              {/* Still to pay in person: Mark paid, with one tap, on the card itself (DAN-91). */}
              {isToPay(order) ? (
                <Button
                  variant="ok"
                  disabled={busy}
                  data-testid="docket-paid"
                  onClick={() => {
                    // Through the ticket's guard, as its other buttons (DAN-211, text 62).
                    const done = guard.run(() => shop.markOrderPaid(order.id), order.id);
                    if (!done) return;
                    setBusy(true);
                    tell(null);
                    void done
                      .catch((error: unknown) => tell(cloudMessage(error, t), unanswered(error)))
                      .finally(() => setBusy(false));
                  }}
                >
                  {t("markPaid")}
                </Button>
              ) : null}
              {/* Turned down, last: the step forward comes first (DAN-131). */}
              {rejectable ? (
                <Button variant="neutral" disabled={busy} onClick={() => setRejecting(true)} data-testid="docket-reject">
                  {t("rejectOrder")}
                </Button>
              ) : null}
              {FEATURES.stamps && order.phone ? (
                rewardReady ? (
                  <Link href="/shop/loyalty" className={buttonClass("neutral")}>
                    {t("rewardWaiting")}
                  </Link>
                ) : (
                  <Button
                    variant="neutral"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      tell(null);
                      void shop.addStamp(order.phone).catch((error: unknown) => {
                        tell(cloudMessage(error, t), unanswered(error));
                      }).finally(() => setBusy(false));
                    }}
                  >
                    {t("stampThis")}
                  </Button>
                )
              ) : null}
            </>
          )}
          </div>
        </div>
        </div>
      </article>
      {askingPaid ? (
        <Dialog
          open
          title={`${orderLabel(order.number, t("numberWaiting"))} · ${next?.label ?? t("collected")}`}
          onClose={() => {
            if (!busy) setAskingPaid(false);
          }}
          data-testid="collected-confirm"
        >
          <CollectedAsk order={order} busy={busy} onAnswer={stepOn} onCancel={() => setAskingPaid(false)} />
        </Dialog>
      ) : null}
    </div>
  );
}

/**
 * One order's ticket, wherever it is drawn: on the board, under its row in
 * the list, on the order's own page. It is one thing: when the page changes
 * between two of those the browser carries the ticket across as one solid
 * card (a shared view transition, named for the order), it does not fade
 * away and come back (RK, 20 Dec 2026, DAN-179). Nothing else about it
 * animates this way: a move between columns is the board's own
 * (`useBoardTravel`).
 */
export function Docket(props: Parameters<typeof Slip>[0]) {
  return (
    <ViewTransition name={`ticket-${props.order.id}`} share="dan-ticket" default="none">
      <Slip {...props} />
    </ViewTransition>
  );
}

/**
 * Reject's one question (RK, 7 Dec 2026, DAN-131): what happens to the money
 * that was paid, that the customer is told, then Yes with the order and the refund
 * named, or Keep.
 */
function RejectConfirm({ order, busy, onReject, onKeep }: { order: Order; busy: boolean; onReject: () => void; onKeep: () => void }) {
  const { t } = useI18n();
  const plan = cancelPlan(order);
  return (
    <div className="-mx-2 mt-3 tile p-3 text-sm leading-snug" role="group" aria-label={t("rejectOrder")} data-testid="reject-confirm" data-refund={plan.kind}>
      {cancelLines(order, plan, t).map(({ key, line }) => (
        <p key={key}>{line}</p>
      ))}
      {courierBooked(order) ? <p>{t("cancelCallsOffCourier")}</p> : null}
      <p className="text-ink-soft">{t("rejectTold")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="danger" busy={busy} onClick={onReject} data-testid="reject-yes">
          {t("rejectYes")} {orderLabel(order.number, t("numberWaiting"))}
          {plan.kind === "card" ? ` ${t("cancelAndRefund")} ${formatPence(plan.pence)}` : ""}
        </Button>
        <Button variant="neutral" disabled={busy} onClick={onKeep} data-testid="reject-keep">
          {t("cancelKeep")}
        </Button>
      </div>
    </div>
  );
}

/** What a ticket's next-step button says. */
function stepLabel(step: NextStep, order: Order, t: (key: CopyKey) => string, locale: string): string {
  if (step.kind === "accept") return t("accept");
  if (step.kind === "ready") return t("markReady");
  if (step.kind === "done") return order.fulfilment === "delivery" ? t("delivered") : order.fulfilment === "eat_in" ? t("served") : t("collected");
  return `${t("moveTo")} ${columnName(step.column, locale)}`;
}
