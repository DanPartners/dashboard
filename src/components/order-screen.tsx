"use client";

import { ArrowLeft, ChevronRight, Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useEffectEvent, useMemo, useState, ViewTransition } from "react";
import { settledWords } from "@/lib/activity-details";
import { columnName, columnOf, DEFAULT_BOARD, waitsToPay } from "@/lib/board";
import { amountLabel, isOn, signedPence } from "@/lib/addons";
import { dishesFor, draftKey } from "@/lib/create-order";
import { draftOnto, type EditDraft } from "@/lib/edit-draft";
import { same } from "@/lib/own-changes";
import { askLeave } from "@/lib/unsaved";
import { sellable } from "@/lib/drafts";
import { isDanError } from "@/lib/errors";
import { formatPence, orderLabel, primaryName, secondaryName } from "@/lib/format";
import { listTime } from "@/lib/history";
import { cloudMessage, messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { getPrinting, onPrinting, printOrderAgain, type PrinterStatus } from "@/lib/printers";
import { applyEdit, cancelPlan, courierBooked, editedBy, newLines, paidDifference, type OrderEdit, type OrderEditInput } from "@/lib/order-edit";
import { isPaidInPerson, isToPay, owesAtCollected } from "@/lib/paying";
import { chosen, lineSignature, lineTotal, optionsFor } from "@/lib/pricing";
import { isAccepting } from "@/lib/printing";
import { lineDetails } from "@/lib/ticket";
import { offSale, refusalWords } from "@/lib/short";
import { useShop } from "@/lib/shop-context";
import { useSteps } from "@/lib/steps";
import { useTapGuard } from "@/lib/tap-guard";
import { useBoardColour } from "@/lib/use-board-colour";
import type { Addon, CreateOrderLine, MenuItem, Order } from "@/lib/types";
import { isVisitor } from "@/lib/visitor";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { useUnsaved } from "./leave-guard";
import { BackOnSale } from "./back-on-sale";
import { DishChooser, type DishChoice } from "./dish-chooser";
import { LineDetails } from "./line-details";
import { Docket } from "./orders-board";
import { PaidDifference } from "./paid-difference";
import { cancelLines } from "./refund-note";
import { WithReference } from "./with-reference";
import { PayButtons } from "./pay-buttons";
import { PrintButton, printAccepted } from "./print-ticket";
import { CollectedAsk } from "./collected-ask";
import { Button, buttonClass, CornerSpace, Dialog, IconButton, OtherName, PageTitle } from "./ui";

/**
 * The pages of one order (RK, 30 Nov 2026, DAN-77): the order itself first,
 * and each thing the owner can do with it on a page of its own.
 */
const SECTIONS = ["order", "details", "items", "move", "cancel", "record"] as const;
type Section = (typeof SECTIONS)[number];
/** What the owner can do, in the order the order's page offers it. */
const ACTIONS: { section: Exclude<Section, "order">; label: CopyKey; hint: CopyKey; live: boolean }[] = [
  { section: "items", label: "orderDoItems", hint: "orderDoItemsHint", live: true },
  { section: "details", label: "orderDoDetails", hint: "orderDoDetailsHint", live: true },
  { section: "move", label: "moveTitle", hint: "orderDoMoveHint", live: true },
  { section: "cancel", label: "cancelTitle", hint: "orderDoCancelHint", live: true },
  { section: "record", label: "recordTitle", hint: "orderDoRecordHint", live: false },
];

type Draft = EditDraft;

const draftOf = (order: Order): Draft => ({
  customerName: order.customerName,
  phone: order.phone,
  address: order.address,
  table: order.table ?? "",
  notes: order.notes,
  lines: order.lines.map((line) => ({
    key: lineSignature(line),
    number: line.number,
    qty: line.qty,
    options: (line.options ?? []).map((option) => option.choiceId),
    addons: (line.addons ?? []).map((addon) => addon.id),
  })),
  addons: (order.addons ?? []).map((addon) => addon.id),
});

/**
 * The draft's lines. `explicit`: the shop has options or add-ons, or the
 * order carries some, so each line says exactly how it is taken. Otherwise a
 * line is an item and how many, as the cloud has always understood.
 */
const linesOf = (draft: Draft, explicit: boolean): CreateOrderLine[] =>
  draft.lines.map((line) => (explicit ? { number: line.number, qty: line.qty, options: line.options, addons: line.addons } : { number: line.number, qty: line.qty }));

/**
 * What the owner's draft asks for: only what was changed on this screen
 * (DAN-211, text 87), so a note touches no dish, no name and no phone number,
 * and only what an order of that kind has. `began` is the order the draft
 * was begun from. `explicit` as for the lines (`linesOf`).
 */
function inputOf(order: Order, began: Draft, draft: Draft, explicit: boolean): OrderEditInput {
  const sold = began.addons;
  const sameAddons = sold.length === draft.addons.length && sold.every((id) => draft.addons.includes(id));
  const changed = (field: "customerName" | "phone" | "notes" | "address" | "table") => draft[field] !== began[field];
  return {
    ...(changed("customerName") ? { customerName: draft.customerName } : {}),
    ...(changed("phone") ? { phone: draft.phone } : {}),
    ...(changed("notes") ? { notes: draft.notes } : {}),
    ...(changed("address") ? { address: draft.address } : {}),
    ...(order.fulfilment === "eat_in" && changed("table") ? { table: draft.table } : {}),
    ...(same(began.lines, draft.lines) ? {} : { lines: linesOf(draft, explicit) }),
    // The bill's add-ons are named only when the owner has changed them.
    ...(sameAddons ? {} : { addons: draft.addons }),
  };
}

const FIELD_LABEL: Record<string, CopyKey> = { customerName: "editName", phone: "editPhone", address: "editAddress", notes: "editNote", table: "table", column: "moveColumn", addons: "editAddons" };

/** The way back to the orders, and beside it what the page offers for the whole order (Print, DAN-172). */
function BackToOrders({ children }: { children?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <Link href="/shop/orders" className={buttonClass("neutral")} data-testid="order-to-orders">
        <ArrowLeft className="size-4 shrink-0" aria-hidden />
        {t("createBack")}
      </Link>
      {children}
    </div>
  );
}

/**
 * The order page before its order is here: its title, the way back, and what
 * is happening. It is also the page while its address is read, so opening an
 * order never shows an empty page (DAN-113).
 */
export function OrderWaiting({ children }: { children?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div data-testid="order-waiting">
      <PageTitle className="mb-4" title={t("orderTitle")} />
      <BackToOrders />
      {children ?? <p className="text-ink-soft">{t("orderLoading")}</p>}
    </div>
  );
}

/**
 * The order the address names: the whole of the order's page. The address is
 * read here, in the browser, and not by the page on the server: when the
 * page is opened from the board the address is already known, so the order
 * is there in the same moment as the page, one page change and no "Loading"
 * on the way (RK, 20 Dec 2026, DAN-179).
 *
 * The boundary is in here, with the page's code, on purpose. Only a page
 * opened cold (a reload, a link from outside) waits inside it, showing its
 * title and "Loading", never nothing, and the order fades in over that as a
 * page change does (DAN-113). If it were the page's, outside this file, it
 * would also show "Loading" whenever this file's code was still on its way
 * (a tap before the browser had fetched it): now the board simply stays
 * until the code is here.
 */
export function OrderByAddress() {
  return (
    <Suspense
      fallback={
        <ViewTransition exit="dan-page" default="none">
          <OrderWaiting />
        </ViewTransition>
      }
    >
      <ViewTransition enter="dan-page" default="none">
        <OrderAtAddress />
      </ViewTransition>
    </Suspense>
  );
}

function OrderAtAddress() {
  const { id } = useParams<{ id: string }>();
  return <OrderScreen id={id} />;
}

/**
 * One order on its own page. The owner can change its details and items and
 * move the ticket to any column; every change is recorded, and the record is
 * shown here.
 */
export function OrderScreen({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const shown = useBoardColour();
  const guard = useTapGuard();
  const live = shop.snapshot?.orders.find((entry) => entry.id === id);
  // An order older than the board's: asked for by itself.
  const [fetched, setFetched] = useState<{ id: string; order: Order | null; error: string | null } | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [recordKey, setRecordKey] = useState(0);
  // Which saved state of the order the owner has just made: its editor says so.
  const [savedCount, setSavedCount] = useState<number | null>(null);
  // The change that was just saved prints a new ticket in the kitchen (DAN-211, text 38).
  const [newTicket, setNewTicket] = useState(false);
  // One section on the page at a time; the browser's back button returns to the order.
  const [section, open] = useSteps<Section>(SECTIONS);
  const [unpaying, setUnpaying] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const fail = (error: unknown) => messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined);
  const load = useEffectEvent(() => shop.loadOrder(id));
  const known = Boolean(live);
  const ready = Boolean(shop.snapshot);
  useEffect(() => {
    if (known || !ready) return;
    let stale = false;
    load().then(
      (order) => !stale && setFetched({ id, order, error: null }),
      (error: unknown) => !stale && setFetched({ id, order: null, error: isDanError(error) && error.code === "not_found" ? "" : fail(error) }),
    );
    return () => {
      stale = true;
    };
    // `fail` only words the error.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, known, ready]);

  const mine = fetched?.id === id ? fetched : null;
  const order = live ?? mine?.order ?? null;

  if (!order) {
    return mine ? (
      <OrderWaiting>
        <p className="notice-bad" role="alert" data-testid="order-missing">
          {mine.error || t("orderMissing")}
        </p>
      </OrderWaiting>
    ) : (
      <OrderWaiting />
    );
  }

  const column = order.status === "cancelled" ? null : columnOf(board, order);
  const changed = (next: Order) => {
    // An order the board does not have is kept here; the board's own follow by themselves.
    if (!live) setFetched({ id, order: next, error: null });
    setRecordKey((key) => key + 1);
  };
  const saved = (next: Order) => {
    setSavedCount(next.editCount ?? 0);
    setNewTicket(Boolean(next.newTicketPrinting));
    changed(next);
  };

  // A cancelled order has nothing left to change: its record is all the owner can open.
  const cancelled = order.status === "cancelled";
  // A demo's visitor looks at an order and may mark it Paid; changing, moving and cancelling it, and its record, are the owner's (DAN-111).
  const visitor = isVisitor(shop.persisted.session);
  const actions = visitor ? [] : ACTIONS.filter((action) => !cancelled || !action.live);
  const title = `${t("orderTitle")} ${orderLabel(order.number, t("numberWaiting"))}`;

  // Last on every page of the order, outside the one that is open: it is there, empty, before a cancel turns the page, so its words are read out (DAN-211, text 39).
  const backOnSale = <BackOnSale />;

  // One of the owner's sections, as the whole page, with the way back to the order.
  if (section !== "order" && actions.some((action) => action.section === section)) {
    return (
      <>
        <div data-testid="order-screen" data-order={order.id} data-section={section}>
          <div className="mb-4 flow-root">
            <CornerSpace />
            <Button
              type="button"
              variant="neutral"
              onClick={() =>
                // A note, a name or a dish typed and not saved is asked about first (DAN-211, text 25).
                void askLeave().then((yes) => {
                  if (yes) open("order");
                })
              }
              data-testid="order-back"
            >
              <ArrowLeft className="size-4 shrink-0" aria-hidden />
              {title}
            </Button>
          </div>
          <div className="max-w-read">
            {section === "details" || section === "items" ? (
              // A new editor for each saved state of the order, so the form always starts from what is saved.
              <OrderEditor key={`${order.id}:${section}`} part={section} order={order} justSaved={savedCount === (order.editCount ?? 0)} newTicket={newTicket} onSaved={saved} />
            ) : section === "move" ? (
              <MoveTicket order={order} onMoved={changed} />
            ) : section === "cancel" ? (
              <CancelOrder order={order} onCancelled={changed} />
            ) : (
              <Record orderId={order.id} recordKey={`${recordKey}:${order.editCount ?? 0}:${order.column ?? ""}:${order.status}`} now={now} />
            )}
          </div>
        </div>
        {backOnSale}
      </>
    );
  }

  return (
    <>
      <div className="@container" data-testid="order-screen" data-order={order.id} data-section="order">
        {/* The number is shown once, on the ticket below (DAN-113); the heading still says it to a screen reader. */}
        <PageTitle className="mb-4" title={t("orderTitle")} spoken={orderLabel(order.number, t("numberWaiting"))} gloss={locale === "zh-Hant" ? "Order" : "訂單"} />
        {/* Print is here, not on the ticket (RK, 20 Dec 2026, DAN-172): this device's own print dialog (DAN-107), a cancelled order too. */}
        <BackToOrders>
          <PrintButton order={order} />
        </BackToOrders>
        {cardError ? (
          <p className="mb-4 notice-bad text-sm" role="alert">
            {cardError}
          </p>
        ) : null}
        {/* What can be done sits beside the ticket where the page has room for both, the menu and the reading size counted (DAN-190). */}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 @min-[40rem]:grid-cols-[22rem_minmax(0,1fr)]">
          <div>
            <Docket
              order={order}
              board={board}
              colour={column ? shown(column.colour) : "var(--color-rule)"}
              now={now}
              rewardReady={false}
              locked={false}
              guard={guard}
              onError={setCardError}
              detailsLink={false}
              bill
              onSettled={visitor ? undefined : changed}
            />
          </div>
          <div className="min-w-0 space-y-6">
            {/* To pay in person: anyone signed in takes the money (DAN-75). */}
            {isToPay(order) ? (
              <section className="card p-card" aria-labelledby="pay-title" data-testid="order-to-pay">
                <h2 id="pay-title" className="flex items-baseline justify-between gap-3 type-section">
                  <span>{t("toPay")}</span>
                  <span className="tabular-nums">{formatPence(order.totalPence)}</span>
                </h2>
                {/* The board offers Mark paid alone on it: that it can be accepted first is said here, beside its ticket's Accept (DAN-239). */}
                {waitsToPay(board, order, shop.snapshot?.ordering.tablePaysAtEnd ?? false) ? (
                  <p className="mt-1 type-hint text-ink-soft" data-testid="order-accept-now">
                    {t("toPayAcceptNow")}
                  </p>
                ) : null}
                <div className="mt-3">
                  <PayButtons order={order} onPaid={changed} onError={setCardError} />
                </div>
              </section>
            ) : null}
            {!visitor && !cancelled && order.status !== "new" ? <PrintAgain order={order} /> : null}
            {/* The reference it was paid with (DAN-272): to find the payment in the bank, or to send it back. Cancelled, the docket says it with the sum. */}
            {order.bankReference && !cancelled ? (
              <p data-testid="order-bank-reference">
                <WithReference words={t("bankPaidRef")} reference={order.bankReference} />
              </p>
            ) : null}
            {/* The owner's correction for a payment in person marked by mistake. */}
            {isPaidInPerson(order) && !cancelled && !visitor ? (
              <p data-testid="order-paid-in-person">
                <Button
                  type="button"
                  variant="neutral"
                  size="sm"
                  disabled={unpaying}
                  onClick={() => {
                    setUnpaying(true);
                    setCardError(null);
                    shop
                      .markOrderUnpaid(order.id)
                      .then(changed)
                      .catch((error: unknown) => setCardError(fail(error)))
                      .finally(() => setUnpaying(false));
                  }}
                  data-testid="order-unpaid"
                >
                  {t("notPaidAfterAll")}
                </Button>
              </p>
            ) : null}
            {/* Who took it (DAN-44): the owner, Dan support, a member of staff on an old order, or Online. */}
            {order.takenBy || order.source === "online" ? (
              <p className="font-display" data-testid="order-taken-by">
                <span className="text-ink-soft">{t("orderTakenBy")}</span> {order.takenBy?.name ?? t("orderTakenOnline")}
              </p>
            ) : null}
            {cancelled ? (
              // Where its money stands is on the docket beside this.
              <p className="notice" data-testid="order-cancelled-note">
                {order.rejected ? `${t("orderRejectedNote")} ` : ""}
                {t("orderCancelledNote")}
              </p>
            ) : null}
            {/* Each thing the owner can do opens as a page of its own. */}
            {actions.length > 0 ? (
              <nav aria-label={t("orderDo")} data-testid="order-actions">
                <ul className="list-card">
                  {actions.map((action) => (
                    <li key={action.section}>
                      <button
                        type="button"
                        className="list-row flex min-h-control cursor-pointer items-center justify-between gap-4 py-3 text-left"
                        onClick={() => open(action.section)}
                        data-testid={`order-open-${action.section}`}
                      >
                        <span className="min-w-0">
                          <span className="block type-sub leading-tight">{t(action.label)}</span>
                          <span className="block type-hint text-ink-soft">{t(action.hint)}</span>
                        </span>
                        <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
            ) : null}
          </div>
        </div>
      </div>
      {backOnSale}
    </>
  );
}

/**
 * The owner changes an order, one part a page (DAN-77): `details`, the
 * customer's details and the note, or `items`, what is on the order and the
 * add-ons on its bill. A save sends what was changed here and says which
 * state of the order it was changed from (DAN-211, text 87). What is typed
 * stays when somebody else changes the order meanwhile: a change to
 * something else is taken in under it, and a change to the same thing puts
 * Save off, with a button that shows the order as it is now.
 */
function OrderEditor({ order, part, justSaved, newTicket, onSaved }: { order: Order; part: "details" | "items"; justSaved: boolean; newTicket: boolean; onSaved: (order: Order) => void }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const items = useMemo(() => shop.snapshot?.items ?? [], [shop.snapshot?.items]);
  const categories = useMemo(() => shop.snapshot?.categories ?? [], [shop.snapshot?.categories]);
  const [draft, setDraft] = useState<Draft>(() => draftOf(order));
  // The order this draft was begun from; the page's order is the order as it is now.
  const [base, setBase] = useState(order);
  const began = useMemo(() => draftOf(base), [base]);
  let clash = false;
  if (order !== base) {
    const next = draftOnto(draft, began, draftOf(order));
    if (next.clash) clash = true;
    else {
      setBase(order);
      if (!same(next.draft, draft)) setDraft(next.draft);
    }
  }
  // Leaving with a change typed asks first (DAN-211, text 25): the way back to the order, a link, the browser's Back.
  useUnsaved(!same(draft, began));
  const showNow = () => {
    setBase(order);
    setDraft(draftOf(order));
    setMessage(null);
  };
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  // "Saved" stays until the owner starts another change.
  const [touched, setTouched] = useState(false);
  const message = problem ?? (justSaved && !touched ? { text: t("editSaved"), failed: false } : null);
  const locked = courierBooked(order);

  const edit = (change: Partial<Draft>) => {
    setMessage(null);
    setTouched(true);
    setDraft((current) => ({ ...current, ...change }));
  };
  const allAddons = useMemo(() => shop.snapshot?.addons ?? [], [shop.snapshot?.addons]);
  const [choosing, setChoosing] = useState<MenuItem | null>(null);
  // The owner may put on any extra the item has, whatever kind of order it is offered for.
  const extrasFor = (item: MenuItem) => allAddons.filter((addon) => isOn(addon, item));
  const choosingExtras = useMemo(() => (choosing ? allAddons.filter((addon) => isOn(addon, choosing)) : []), [allAddons, choosing]);
  const explicit =
    allAddons.length > 0 ||
    items.some((item) => (item.options?.length ?? 0) > 0) ||
    (order.addons?.length ?? 0) > 0 ||
    order.lines.some((line) => (line.options?.length ?? 0) > 0 || (line.addons?.length ?? 0) > 0);
  const input = useMemo(() => inputOf(order, began, draft, explicit), [order, began, draft, explicit]);

  const setQty = (key: string, delta: number) =>
    edit({ lines: draft.lines.flatMap((line) => (line.key !== key ? [line] : line.qty + delta <= 0 ? [] : [{ ...line, qty: Math.min(99, line.qty + delta) }])) });
  /** Puts an item on the draft as chosen: more of a line taken the same way, or a new line. */
  const addLine = (item: MenuItem, choice: DishChoice) => {
    const key = draftKey({ number: item.number, options: choice.options, addons: choice.addons });
    if (draft.lines.some((line) => line.key === key)) return setQty(key, choice.qty);
    edit({ lines: [...draft.lines, { key, number: item.number, qty: choice.qty, options: choice.options, addons: choice.addons }] });
  };
  const addDish = (item: MenuItem) => {
    setSearch("");
    // An item with options, or a shop with add-ons for an item: the owner says how it is taken.
    if ((item.options?.length ?? 0) > 0 || extrasFor(item).length > 0) return setChoosing(item);
    addLine(item, { options: [], addons: [], qty: 1 });
  };
  /** What a new line starts with: the first of each "choose one", and the add-ons ticked by default for this kind of order. */
  const startFor = (item: MenuItem): DishChoice => ({
    options: optionsFor(item, []).map((option) => option.choiceId),
    addons: chosen(allAddons, item, order.source === "online" ? "online" : "local").map((addon) => addon.id),
    qty: 1,
  });

  // What saving would do, worked out by the server's own rules; or why it would be refused.
  const preview = useMemo(() => {
    try {
      return { applied: applyEdit(order, input, items, allAddons, locked), problem: null };
    } catch (error) {
      const text =
        draft.lines.length === 0
          ? t("editNeedsDish")
          : order.fulfilment === "delivery" && !draft.address.trim()
            ? t("editNeedsAddress")
            : refusalWords(error, items, t, locale);
      return { applied: null, problem: text };
    }
  }, [order, input, draft, items, allAddons, locked, t, locale]);
  // The draft's lines priced: one already on the order as it was sold, a new one from the menu now. All of them, also
  // while none is changed: what is sent names only what was (DAN-211, text 87).
  const shown = useMemo(() => {
    try {
      return draft.lines.length > 0 ? newLines(order, linesOf(draft, explicit), items, allAddons) : [];
    } catch {
      return null;
    }
  }, [order, draft, explicit, items, allAddons]);
  const dirty = Boolean(preview.problem) || Boolean(preview.applied && (preview.applied.changes.length > 0 || preview.applied.lines.length > 0));
  const total = preview.applied?.order.totalPence ?? order.totalPence;
  const difference = preview.applied ? paidDifference(preview.applied.order) : null;
  const matches = search.trim() ? dishesFor(sellable(items), categories, null, search).slice(0, 6) : [];
  // The add-ons the bill can carry: the ones on it (as they were sold), then the shop's others.
  const onBill = order.addons ?? [];
  const billChoices: { id: string; nameEn: string; nameZh: string; kind: Addon["kind"]; value: number; sold: boolean }[] = [
    ...onBill.map((addon) => ({ ...addon, sold: true })),
    ...allAddons.filter((addon) => addon.level === "bill" && !onBill.some((sold) => sold.id === addon.id)).map((addon) => ({ ...addon, sold: false })),
  ];
  const billNow = preview.applied?.order.addons ?? onBill;
  // The promo code typed at checkout (DAN-67) stays on the order, worked out again on the bill as it would be.
  const promoNow = preview.applied?.order.promo ?? order.promo ?? null;

  const save = () => {
    if (preview.problem) return setMessage({ text: preview.problem, failed: true });
    setBusy(true);
    setMessage(null);
    shop
      // The count the change was begun from: null and 0 both mean an order nobody had changed.
      .editOrder(order.id, { ...input, editCount: base.editCount ?? null })
      // The editor starts again from the saved order, and says it was saved.
      .then((saved) => {
        setBase(saved);
        setDraft(draftOf(saved));
        setTouched(false);
        onSaved(saved);
      })
      .catch((error: unknown) => setMessage({ text: refusalWords(error, items, t, locale), failed: true }))
      .finally(() => setBusy(false));
  };

  const field = "mt-1 field disabled:opacity-60";
  const label = "block type-label text-ink-soft";

  return (
    <section aria-labelledby="edit-title" data-testid="order-editor">
      <h2 id="edit-title" className="type-section">
        {t(part === "details" ? "orderDoDetails" : "orderDoItems")}
      </h2>
      <p className="mt-1 mb-4 type-hint text-ink-soft">{t(part === "details" ? "orderDoDetailsHint" : "orderDoItemsHint")}</p>
      <div className={part === "details" ? "grid gap-3 sm:grid-cols-2" : "hidden"}>
        <label>
          <span className={label}>{t("editName")}</span>
          <input value={draft.customerName} maxLength={120} onChange={(event) => edit({ customerName: event.target.value })} className={field} name="edit-name" />
        </label>
        <label>
          <span className={label}>{t("editPhone")}</span>
          <input value={draft.phone} maxLength={40} inputMode="tel" onChange={(event) => edit({ phone: event.target.value })} className={field} name="edit-phone" />
        </label>
        {order.fulfilment === "delivery" || order.address ? (
          <label className="sm:col-span-2">
            <span className={label}>{t("editAddress")}</span>
            <input value={draft.address} maxLength={400} disabled={locked} onChange={(event) => edit({ address: event.target.value })} className={field} name="edit-address" />
            {locked ? (
              <span className="mt-1 block type-hint text-ink-soft" data-testid="address-locked">
                {t("editAddressLocked")}
              </span>
            ) : null}
          </label>
        ) : null}
        {order.fulfilment === "eat_in" ? (
          <label>
            <span className={label}>{t("table")}</span>
            <input value={draft.table} maxLength={10} onChange={(event) => edit({ table: event.target.value })} className={field} name="edit-table" />
          </label>
        ) : null}
        <label className="sm:col-span-2">
          <span className={label}>{t("editNote")}</span>
          <input value={draft.notes} maxLength={400} onChange={(event) => edit({ notes: event.target.value })} className={field} name="edit-notes" />
        </label>
      </div>

      <div className={part === "items" ? "" : "hidden"}>
      <ul className="mt-2 list-card">
        {draft.lines.length === 0 ? <li className="py-4 text-ink-soft">{t("tillEmpty")}</li> : null}
        {draft.lines.map((line, at) => {
          const priced = shown?.[at];
          const item = items.find((entry) => entry.number === line.number);
          const named = priced ?? order.lines.find((sold) => lineSignature(sold) === line.key) ?? item;
          return (
            <li key={line.key} className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 py-2" data-testid="edit-line" data-number={line.number}>
              <span className="w-10 font-display text-xl text-accent-ink">{line.number}</span>
              <span className="min-w-[7rem] flex-1">
                <span className="block leading-tight">{named ? primaryName(named.nameEn, named.nameZh, locale) : ""}</span>
                <span className="font-zh text-sm text-ink-soft">{named ? secondaryName(named.nameEn, named.nameZh, locale) : ""}</span>
                {priced ? <LineDetails details={lineDetails(priced)} /> : null}
              </span>
              <span className="flex items-center gap-1">
                <IconButton label={`${t("editDishes")} ${line.number} −`} onClick={() => setQty(line.key, -1)}>
                  <Minus className="size-5" aria-hidden />
                </IconButton>
                <span className="w-6 text-center font-display tabular-nums" data-testid="edit-qty">
                  <Roll>{String(line.qty)}</Roll>
                </span>
                <IconButton label={`${t("editDishes")} ${line.number} +`} onClick={() => setQty(line.key, 1)}>
                  <Plus className="size-5" aria-hidden />
                </IconButton>
              </span>
              <span className="w-16 text-right font-display tabular-nums" data-testid="edit-line-total">
                {priced ? <Roll>{formatPence(lineTotal(priced))}</Roll> : null}
              </span>
              <Button type="button" variant="neutral" size="sm" onClick={() => edit({ lines: draft.lines.filter((entry) => entry.key !== line.key) })}>
                {t("tillRemove")}
              </Button>
            </li>
          );
        })}
      </ul>
      <label className="mt-3 block">
        <span className={label}>{t("editAddDish")}</span>
        <input type="search" value={search} maxLength={40} onChange={(event) => setSearch(event.target.value)} className={field} data-testid="edit-add-search" />
      </label>
      {matches.length > 0 ? (
        <ul className="mt-2 list-card" data-testid="edit-add-list">
          {matches.map((item) => {
            const soldOut = offSale(item, shop.snapshot?.shortSets);
            return (
            <li key={item.id}>
              <button
                type="button"
                disabled={soldOut && !order.lines.some((line) => line.number === item.number)}
                onClick={() => addDish(item)}
                className="list-row flex min-h-control cursor-pointer items-center gap-3 py-1 text-left disabled:hover:bg-transparent disabled:cursor-not-allowed disabled:opacity-50"
                data-testid="edit-add-dish"
                data-number={item.number}
              >
                <span className="w-10 shrink-0 font-display text-lg text-accent-ink">{item.number}</span>
                <span className="min-w-0 flex-1">
                  {primaryName(item.nameEn, item.nameZh, locale)}
                  <OtherName>{secondaryName(item.nameEn, item.nameZh, locale)}</OtherName>
                </span>
                <span className="shrink-0 font-display tabular-nums">{soldOut ? t("menuSoldOut") : formatPence(item.pricePence)}</span>
              </button>
            </li>
            );
          })}
        </ul>
      ) : null}

      {billChoices.length > 0 ? (
        <fieldset className="mt-6 min-w-0" data-testid="edit-addons">
          <legend className="type-sub">{t("editAddons")}</legend>
          <p className="type-hint text-ink-soft">{t("editAddonsNote")}</p>
          <div className="mt-2 list-card">
            {billChoices.map((addon) => {
              const ticked = draft.addons.includes(addon.id);
              const applied = billNow.find((entry) => entry.id === addon.id);
              return (
                <label key={addon.id} className="flex min-h-control cursor-pointer items-center gap-3 py-1">
                  <input
                    type="checkbox"
                    checked={ticked}
                    onChange={() => edit({ addons: ticked ? draft.addons.filter((id) => id !== addon.id) : [...draft.addons, addon.id] })}
                    data-testid="edit-addon"
                    data-addon={addon.id}
                  />
                  <span className="min-w-0 flex-1">
                    {primaryName(addon.nameEn, addon.nameZh, locale)}
                    <span className="ml-2 text-sm text-ink-soft">
                      {amountLabel(addon)}
                      {addon.sold ? ` · ${t("editAsSold")}` : ""}
                    </span>
                  </span>
                  <span className="min-w-14 text-right font-display tabular-nums" data-testid="edit-addon-amount">
                    {ticked && applied ? signedPence(applied.amountPence) : ""}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      </div>

      {promoNow ? (
        <p className={`mt-6 tile flex items-baseline justify-between gap-3 px-5 py-3 ${part === "items" ? "" : "hidden"}`} data-testid="edit-promo">
          <span className="min-w-0">
            {t("promoCode")} {promoNow.code}
            <span className="ml-2 text-sm text-ink-soft">{t("editPromoNote")}</span>
          </span>
          <span className="w-20 shrink-0 text-right font-display tabular-nums">{signedPence(promoNow.amountPence)}</span>
        </p>
      ) : null}

      <div className={`mt-6 flex items-baseline justify-between px-5 ${part === "items" ? "" : "hidden"}`}>
        <span className="type-label text-ink-soft">{t("editBill")}</span>
        <span className="type-number" data-testid="edit-total">
          {total !== order.totalPence ? <span className="mr-3 type-amount text-ink-soft line-through">{formatPence(order.totalPence)}</span> : null}
          <Roll>{formatPence(total)}</Roll>
        </span>
      </div>
      {difference && preview.applied ? <PaidDifference order={preview.applied.order} className="mt-2" /> : null}
      {/* The customer agrees first, and the difference is the owner's to settle (RK, 24 Dec 2026, DAN-273). */}
      {order.payment?.status === "paid" ? (
        <p className="mt-4" data-testid="edit-paid-ask">
          {t("editPaidAsk").replace("{pos}", order.paidOnSquare ? "Square" : "Stripe")}
        </p>
      ) : null}

      {clash ? (
        <div className="mt-4 notice-bad" role="alert" data-testid="edit-clash">
          <p>{t("errEditConflict")}</p>
          <Button variant="neutral" className="mt-2" disabled={busy} onClick={showNow} data-testid="edit-show-now">
            {t("editShowNow")}
          </Button>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="accent" busy={busy} disabled={clash} why={!clash && !dirty && t("whyNoChange")} onClick={save}>
          {t("editSave")}
        </Button>
        <Button variant="neutral" disabled={busy} why={!clash && !dirty && t("whyNoChange")} onClick={showNow}>
          {t("editUndo")}
        </Button>
        {message ? (
          <p className={`type-hint ${message.failed ? "text-accent-ink" : "text-ink-soft"}`} role={message.failed ? "alert" : "status"} data-testid="edit-status">
            {message.text}
            {/* The cook goes by the paper (DAN-211, text 38). */}
            {!message.failed && !problem && newTicket ? (
              <span className="block" data-testid="edit-new-ticket">
                {t("editNewTicket")}
              </span>
            ) : null}
          </p>
        ) : null}
      </div>
      <p className="mt-2 type-hint text-ink-soft">{t("editRecorded")}</p>
      {choosing ? (
        <DishChooser
          key={choosing.id}
          item={choosing}
          menu={items}
          dishAddons={choosingExtras}
          lockRequired={false}
          start={startFor(choosing)}
          confirmLabel={t("chooseAdd")}
          onConfirm={(choice) => {
            addLine(choosing, choice);
            setChoosing(null);
          }}
          onClose={() => setChoosing(null)}
        />
      ) : null}
    </section>
  );
}

/**
 * "Print again" for each kitchen printer that is switched on (DAN-211,
 * text 38), from Preparing on: the cook's paper is lost, or the order was
 * changed. Nothing shows in a shop without such a printer. Which categories a
 * printer takes is the owner's to see, so staff are told by the cloud's
 * answer when a printer takes nothing of this order.
 */
function PrintAgain({ order }: { order: Order }) {
  const { t } = useI18n();
  const session = useShop().persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const [printers, setPrinters] = useState<PrinterStatus[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let gone = false;
    const load = () =>
      void getPrinting(cloudUrl, cloudToken)
        .then((printing) => {
          if (!gone) setPrinters(printing.printers.filter((printer) => printer.enabled));
        })
        // Not knowing the printers is no trouble of the order's: the buttons are just not there.
        .catch(() => undefined);
    load();
    const stop = onPrinting(load);
    return () => {
      gone = true;
      stop();
    };
  }, [cloudUrl, cloudToken]);

  if (!cloudUrl || !cloudToken || printers.length === 0) return null;
  const print = (printer: PrinterStatus) => {
    setBusy(printer.printerId);
    setMessage(null);
    printOrderAgain(cloudUrl, cloudToken, order.id, printer.printerId)
      .then(() => setMessage({ text: t("floorPrintSent").replace("{printer}", () => printer.name), failed: false }))
      .catch((error: unknown) => setMessage({ text: cloudMessage(error, t), failed: true }))
      .finally(() => setBusy(null));
  };
  return (
    <section aria-labelledby="print-again-title" data-testid="order-print-again">
      <h2 id="print-again-title" className="type-section">
        {t("printAgainTitle")}
      </h2>
      <p className="mt-1 mb-3 type-hint text-ink-soft">{t("printAgainLede")}</p>
      <div className="flex flex-wrap items-center gap-3">
        {printers.map((printer) => (
          <Button key={printer.printerId} type="button" variant="neutral" disabled={busy !== null} busy={busy === printer.printerId} onClick={() => print(printer)} data-testid="print-again" data-printer={printer.printerId}>
            {t("printAgainOn").replace("{printer}", () => printer.name)}
          </Button>
        ))}
      </div>
      {message ? (
        <p className={`mt-2 type-hint ${message.failed ? "text-accent-ink" : "text-ink-soft"}`} role={message.failed ? "alert" : "status"} data-testid="print-again-status">
          {message.text}
        </p>
      ) : null}
    </section>
  );
}

/** The owner's own move: to any column of the board, back included. */
function MoveTicket({ order, onMoved }: { order: Order; onMoved: (order: Order) => void }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;
  const here = columnOf(board, order)?.id ?? "";
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const to = chosen && chosen !== here ? chosen : "";

  // To Completed while an order to collect is still to pay: the money is asked about once (DAN-211, text 71).
  const [askingPaid, setAskingPaid] = useState(false);
  const owes = board.columns.find((column) => column.id === to)?.role === "completed" && owesAtCollected(order);
  const move = (paid = false) => {
    if (!to) return;
    setBusy(true);
    setMessage(null);
    // Moving a New order on accepts it: on a device set to print what it accepts, its ticket prints (DAN-107).
    const printing = shop.persisted.printOnAccept && isAccepting(board, order, to);
    (paid ? shop.markOrderPaid(order.id) : Promise.resolve(order))
      .then((now) => {
        // Paid, whatever becomes of the move: the page shows it.
        if (paid) onMoved(now);
        return shop.moveOrderTo(now, to);
      })
      .then((moved) => {
        setAskingPaid(false);
        setChosen("");
        setMessage({ text: t("moveDone"), failed: false });
        onMoved(moved);
        if (printing) printAccepted(moved);
      })
      .catch((error: unknown) => setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined), failed: true }))
      .finally(() => {
        setBusy(false);
        setAskingPaid(false);
      });
  };

  return (
    <section aria-labelledby="move-title" data-testid="order-move">
      <h2 id="move-title" className="type-section">
        {t("moveTitle")}
      </h2>
      <p className="mt-1 mb-3 type-hint text-ink-soft">{t("moveLede")}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label>
          <span className="block type-label text-ink-soft">{t("moveColumn")}</span>
          <select value={to || here} onChange={(event) => setChosen(event.target.value)} className="mt-1 field w-auto" data-testid="move-column">
            {board.columns.map((column) => (
              <option key={column.id} value={column.id}>
                {columnName(column, locale)}
                {column.id === here ? ` (${t("moveHere")})` : ""}
              </option>
            ))}
          </select>
        </label>
        <Button variant="neutral" busy={busy} why={!to && t("whyMoveTo")} onClick={() => (owes ? setAskingPaid(true) : move())}>
          {t("moveGo")}
        </Button>
        {askingPaid && owes ? (
          <Dialog
            open
            title={`${orderLabel(order.number, t("numberWaiting"))} · ${t("moveGo")}`}
            onClose={() => {
              if (!busy) setAskingPaid(false);
            }}
            data-testid="collected-confirm"
          >
            <CollectedAsk order={order} busy={busy} onAnswer={(paid) => move(paid)} onCancel={() => setAskingPaid(false)} />
          </Dialog>
        ) : null}
        {message ? (
          <p className={`type-hint ${message.failed ? "text-accent-ink" : "text-ink-soft"}`} role={message.failed ? "alert" : "status"} data-testid="move-status">
            {message.text}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/**
 * The owner calls an order off for good. What will happen to money already
 * paid is said first; the second tap names the order and the refund.
 */
function CancelOrder({ order, onCancelled }: { order: Order; onCancelled: (order: Order) => void }) {
  const { t } = useI18n();
  const shop = useShop();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = cancelPlan(order);
  const number = orderLabel(order.number, t("numberWaiting"));

  const cancel = () => {
    setBusy(true);
    setError(null);
    shop
      .cancelOrder(order.id)
      .then(onCancelled)
      .catch((caught: unknown) => {
        setError(messageForError(isDanError(caught) ? caught.code : undefined, t, caught instanceof Error ? caught.message : undefined));
        setBusy(false);
      });
  };

  return (
    <section aria-labelledby="cancel-title" data-testid="order-cancel">
      <h2 id="cancel-title" className="type-section">
        {t("cancelTitle")}
      </h2>
      <p className="mt-1 type-hint text-ink-soft">{t("cancelLede")}</p>
      <ul className="mt-3 space-y-1" data-testid="cancel-plan" data-refund={plan.kind}>
        {cancelLines(order, plan, t).map(({ key, line }) => (
          <li key={key}>{line}</li>
        ))}
        {courierBooked(order) ? <li>{t("cancelCallsOffCourier")}</li> : null}
        {/* Still new: a cancel turns it down (DAN-131). */}
        {order.status === "new" ? <li data-testid="cancel-rejects">{t("rejectNewNote")}</li> : null}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {asking ? (
          <>
            <Button variant="danger" busy={busy} onClick={cancel} data-testid="cancel-confirm">
              {t("cancelYes")} {number}
              {plan.kind === "card" ? ` ${t("cancelAndRefund")} ${formatPence(plan.pence)}` : ""}
            </Button>
            <Button variant="neutral" disabled={busy} onClick={() => setAsking(false)}>
              {t("cancelKeep")}
            </Button>
          </>
        ) : (
          <Button variant="neutral" onClick={() => setAsking(true)} data-testid="cancel-start">
            {t("cancelOrder")}
          </Button>
        )}
        {error ? (
          <p className="type-hint text-accent-ink" role="alert" data-testid="cancel-error">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** The record of the owner's changes to one order, newest first. */
function Record({ orderId, recordKey, now }: { orderId: string; recordKey: string; now: number }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const [loaded, setLoaded] = useState<{ key: string; edits: OrderEdit[]; error: string | null } | null>(null);
  const load = useEffectEvent(() => shop.loadOrderEdits(orderId));
  const key = `${orderId}:${recordKey}`;

  useEffect(() => {
    let stale = false;
    load().then(
      (edits) => !stale && setLoaded({ key, edits, error: null }),
      (error: unknown) => !stale && setLoaded({ key, edits: [], error: error instanceof Error ? error.message : "" }),
    );
    return () => {
      stale = true;
    };
  }, [key]);

  // The last list stays on screen while a newer one is fetched.
  const edits = loaded && loaded.key.startsWith(`${orderId}:`) ? loaded.edits : null;
  const empty = (value: string) => value || `(${t("recordEmpty")})`;

  return (
    <section aria-labelledby="record-title" data-testid="order-record">
      <h2 id="record-title" className="type-section">
        {t("recordTitle")}
      </h2>
      {loaded?.error ? (
        <p className="mt-2 notice-bad text-sm" role="alert">
          {messageForError(undefined, t, loaded.error)}
        </p>
      ) : edits === null ? (
        <p className="mt-2 text-ink-soft">{t("orderLoading")}</p>
      ) : edits.length === 0 ? (
        <p className="mt-2 text-ink-soft" data-testid="record-none">
          {t("recordNone")}
        </p>
      ) : (
        <ol className="mt-3 list-card">
          {[...edits].reverse().map((edit) => (
            <li key={edit.id} className="py-3" data-testid="record-entry" data-kind={edit.kind}>
              <p className="type-hint font-medium text-ink-soft">
                {listTime(edit.at, new Date(now), locale)} · <span data-testid="record-by">{editedBy(edit, t("activityOnline"))}</span>
              </p>
              <ul className="mt-1 space-y-0.5">
                {edit.kind === "settle" && edit.settledPence ? <li>{settledWords(formatPence(Math.abs(edit.settledPence)), edit.settledPence > 0, t)}</li> : null}
                {edit.changes.map((change) => (
                  <li key={change.field}>
                    {edit.kind === "cancel" || edit.kind === "reject" ? (
                      change.field === "refund" ? (
                        <>
                          {t("recordRefund")}: {formatPence(Number(change.after) || 0)}
                        </>
                      ) : (
                        <>
                          {t(edit.kind === "reject" ? "statusRejected" : "recordCancelled")}
                          {change.before ? ` (${t("recordWasIn")} ${change.before})` : ""}
                        </>
                      )
                    ) : edit.kind === "move" ? (
                      <>
                        {t("recordMoved")}: {empty(change.before)} → {change.after}
                      </>
                    ) : (
                      <>
                        {t(FIELD_LABEL[change.field] ?? "editNote")}: {empty(change.before)} → {empty(change.after)}
                      </>
                    )}
                  </li>
                ))}
                {edit.lines.map((line) => {
                  const delta = line.afterQty - line.beforeQty;
                  return (
                    <li key={`${line.number}:${line.detail ?? ""}`}>
                      <span className="font-display">
                        {delta > 0 ? "+" : "−"}
                        {Math.abs(delta)} ×
                      </span>{" "}
                      <span className="font-display text-accent-ink">{line.number}</span> {primaryName(line.nameEn, line.nameZh, locale)}
                      {/* Which line of the item: the one taken this way. */}
                      {line.detail ? <span data-testid="record-detail"> ({line.detail})</span> : null}{" "}
                      <span className="text-sm text-ink-soft">({line.afterQty === 0 ? t("recordRemoved") : `${t("recordNow")} ${line.afterQty}`})</span>
                    </li>
                  );
                })}
                {edit.totalBeforePence !== edit.totalAfterPence ? (
                  <li>
                    {t("editBill")}: {formatPence(edit.totalBeforePence)} → {formatPence(edit.totalAfterPence)}
                  </li>
                ) : null}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
