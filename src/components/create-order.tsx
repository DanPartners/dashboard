"use client";

import { ArrowLeft, ArrowRight, Clock, Minus, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { amountLabel, signedPence } from "@/lib/addons";
import { formatPence, orderLabel, paymentLabel, primaryName, secondaryName } from "@/lib/format";
import { useI18n, type CopyKey } from "@/lib/i18n";
import { dishesFor, draftKey, mergeDraft, orderKinds, priceSlip, type Draft, type OrderStep } from "@/lib/create-order";
import { eatsIn, kindOf, tableFeatures } from "@/lib/flows";
import { DEFAULT_ORDERING } from "@/lib/ordering";
import { mayPayLater, type StaffPay } from "@/lib/paying";
import { lineTotal, offered } from "@/lib/pricing";
import { unanswered } from "@/lib/graphql-client";
import { sendKeyFor, type SentKeys } from "@/lib/send-key";
import { offSale, refusalWords } from "@/lib/short";
import { useShop } from "@/lib/shop-context";
import { stepAfter, stepBefore, stepPlace, useSteps } from "@/lib/steps";
import { useDock } from "@/lib/use-dock";
import { useTimedMenus } from "@/lib/use-timed-menus";
import { useWide } from "@/lib/use-wide";
import { lineDetails } from "@/lib/ticket";
import type { CreateOrderInput, MenuItem, OrderPayment } from "@/lib/types";
import { defaultChoice, DishChooser, type DishChoice } from "./dish-chooser";
import { sellable } from "@/lib/drafts";
import { keepSlip, keptSlip } from "@/lib/kept-slip";
import { featureState } from "@/lib/plans";
import { leftOf, shortOf } from "@/lib/stock";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { usePlan } from "./pro-feature";
import { DishPhoto } from "./dish-photo";
import { LineDetails } from "./line-details";
import { StepFrame } from "./step-frame";
import { Button, buttonClass, IconButton, Segment, Segmented, TextField, Toggle } from "./ui";
import { printOrder } from "./print-ticket";

/** The item being chosen: a new line, or (`editing`) one already on the slip. */
type Choosing = { item: MenuItem; editing: string | null; start?: DishChoice };

/**
 * Create order: the shop takes an order, one section a page (RK, 30 Nov 2026,
 * DAN-77). It is two pages: the items, then the bill and how it is paid.
 *
 * A manual order follows the shop's way of service (RK, 1 Dec 2026,
 * DAN-91): a table-service shop takes Eat in or Takeaway, the table asked
 * with the items and left empty if need be (DAN-78); a collection shop takes
 * Collection. No delivery and no phone order from here. A name, a number or
 * a note can be added on the bill, or skipped.
 *
 * Items are picked from the menu (by category, or searched by name or
 * number). There is no number keypad (DAN-91).
 *
 * Take payment now places the order as Paid. Pay later places it to pay,
 * where the shop's rule for this way of ordering allows paying in person
 * (DAN-75, DAN-91). Nothing asks cash or card machine.
 *
 * On a tablet or desktop it is one till screen, the whole screen (RK,
 * 1 Dec 2026, DAN-82): the menu as a grid of tiles on the left, the order on
 * the right with its total and the buttons that place it. Once placed, the
 * order's panel says so, and the next tile tapped starts the next order. A
 * phone keeps its pages.
 */
export function CreateOrder() {
  const shop = useShop();
  // From a table on the floor plan (DAN-81): an order to eat in at that table.
  const forTable = (useSearchParams()?.get("table") ?? "").trim().slice(0, 10);
  const shopId = shop.persisted.session?.shop.id ?? "";
  // Each table, and each shop, has an order of its own being made (DAN-211, text 25).
  return <Till key={`${shopId}:${forTable}`} shopId={shopId} forTable={forTable} />;
}

function Till({ shopId, forTable }: { shopId: string; forTable: string }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  // The order that was being made here, kept on this device until it is placed or emptied (DAN-211, text 25).
  const [kept] = useState(() => (typeof window === "undefined" || !shopId ? null : keptSlip(window.localStorage, shopId, forTable)));
  const router = useRouter();
  // The order bar along a phone's foot: the floating buttons ride above it (DAN-152).
  const dock = useDock<HTMLDivElement>();
  // Drafts are not for sale: the server refuses them, so the till never offers one.
  const items = useMemo(() => sellable(shop.snapshot?.items ?? []), [shop.snapshot?.items]);
  const [lines, setLines] = useState<Draft[]>(kept?.lines ?? []);
  // How many are left (DAN-138, Dan Pro): the slip takes no more than that. The cloud still decides.
  const counting = featureState(usePlan(), "STOCK_COUNTS") === "open";
  // The bill add-ons ticked. Null: nobody has touched them, so the ones ticked by default.
  const [billTicked, setBillTicked] = useState<string[] | null>(kept?.billTicked ?? null);
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  const allAddons = useMemo(() => shop.snapshot?.addons ?? [], [shop.snapshot?.addons]);
  // What a manual order is offered on an item: its own extras and its category's, for orders created here, not the online-only ones.
  const extrasFor = (item: MenuItem) => offered(allAddons, item, "local");
  const choosingExtras = useMemo(() => (choosing ? offered(allAddons, choosing.item, "local") : []), [allAddons, choosing]);
  const billAddons = useMemo(() => offered(allAddons, "bill", "local"), [allAddons]);
  // Null: nobody has chosen, so the kind a new order starts on.
  const [pickedKind, setFulfilment] = useState<"collection" | "eat_in" | null>(kept ? kept.kind : forTable ? "eat_in" : null);
  const [phone, setPhone] = useState(kept?.phone ?? "");
  const [name, setName] = useState(kept?.name ?? "");
  const [table, setTable] = useState(kept ? kept.table : forTable);
  const [notes, setNotes] = useState(kept?.notes ?? "");
  // The note, name and number on the bill: out of the way until wanted.
  const [extraOpen, setExtraOpen] = useState(Boolean(kept && (kept.notes || kept.name || kept.phone)));
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ id: string; number: number; totalPence: number; fulfilment: string; payment: OrderPayment | null } | null>(null);
  // Which of the two ways to pay is being sent: that button says it is at work.
  const [paying, setPaying] = useState<StaffPay | null>(null);
  const busy = paying !== null;
  // A press that nobody answered: the order may have arrived. Until the same button brings the answer, the slip stays as it was
  // sent, so that a changed slip cannot become a second order in the kitchen (DAN-211, text 66).
  const [held, setHeld] = useState<StaffPay | null>(null);
  const frozen = held !== null;
  const locked = shop.persisted.focus?.position === "till";
  const ordering = shop.snapshot?.ordering.settings ?? DEFAULT_ORDERING;
  // The kind of shop sets the kinds of order (DAN-143): Eat in or Takeaway for a cafe, a restaurant or table service, Collection otherwise.
  const eating = eatsIn(kindOf(shop.snapshot?.ordering.shopType, ordering), ordering);
  // A table to type in only with table service on: a cafe eats in at the counter, with no table codes.
  const tables = tableFeatures(ordering);
  const kinds = orderKinds(eating);
  const fulfilment = pickedKind && kinds.includes(pickedKind) ? pickedKind : kinds[0];
  const steps: OrderStep[] = ["items", "pay"];
  const [step, go] = useSteps<OrderStep>(steps);
  // A tablet or desktop shows the whole order on one till screen; a phone takes it a page at a time (DAN-82).
  const wide = useWide();
  // The till screen's order panel is as tall as the screen below where it
  // starts. That is measured, not assumed: the focus line or a notice above
  // moves it, and the buttons that place the order must stay on screen.
  const tillRow = useRef<HTMLDivElement>(null);
  const [panelTop, setPanelTop] = useState<number | null>(null);
  useEffect(() => {
    if (!wide || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const row = tillRow.current;
      if (row) setPanelTop(Math.round(row.getBoundingClientRect().top + window.scrollY));
    };
    // The observer calls once when it starts, and again whenever the page above changes height.
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [wide]);
  // A new line is added at the foot of the order: the panel follows it, so what was just tapped is seen.
  const slipScroll = useRef<HTMLDivElement>(null);
  const lineCount = lines.length;
  const seenLines = useRef(0);
  useEffect(() => {
    if (lineCount > seenLines.current) slipScroll.current?.scrollTo({ top: slipScroll.current.scrollHeight });
    seenLines.current = lineCount;
  }, [lineCount]);
  // What each slip was sent with, until it is answered: pressed again, it brings back the order the shop may already have, not a
  // second one (DAN-257). An empty slip is the next customer's, who may well have the same dishes.
  // A kept order comes back with its keys, in the same step as its lines (DAN-211, text 25): put back later, it would have lost them here.
  const sentKeys = useRef<SentKeys>(new Map(kept?.sent ?? []));
  const keepNow = () => {
    if (shopId) keepSlip(window.localStorage, shopId, forTable, { lines, billTicked, kind: pickedKind, phone, name, table, notes, sent: [...sentKeys.current] });
  };
  useEffect(() => {
    if (lineCount === 0) sentKeys.current.clear();
    // Kept as it stands at every change; placed or emptied, it is forgotten.
    if (shopId) keepSlip(window.localStorage, shopId, forTable, { lines, billTicked, kind: pickedKind, phone, name, table, notes, sent: [...sentKeys.current] });
  }, [lineCount, lines, billTicked, pickedKind, phone, name, table, notes, shopId, forTable]);
  const place = stepPlace(steps, step);
  // From the line that says where the order goes, to the box for the table (DAN-211, text 59). On a phone the box is on the page before.
  const tableBox = useRef<HTMLInputElement>(null);
  const toTable = useRef(false);
  function reachTable() {
    tableBox.current?.scrollIntoView({ block: "center" });
    tableBox.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (step === "items" && toTable.current) reachTable();
    toTable.current = false;
  }, [step]);
  function openTable() {
    if (wide || step === "items") return reachTable();
    toTable.current = true;
    go("items");
  }

  /** Adds an item as chosen; with nothing chosen, as it comes: the first of each "choose one", and the add-ons ticked by default. */
  function add(item: MenuItem, qty: number, choice?: Omit<DishChoice, "qty">) {
    setError(null);
    if (item.soldOut) {
      setError(`${item.number} ${primaryName(item.nameEn, item.nameZh, locale)} · ${t("tillSoldOut")}`);
      return;
    }
    const taken = choice ?? defaultChoice(item, extrasFor(item));
    const draft = { number: item.number, itemId: item.id, qty, options: taken.options, addons: taken.addons };
    if (tooMany(mergeDraft(lines, draft))) return;
    setLines((current) => mergeDraft(current, draft));
    setSent(null);
  }

  /** Says so when the slip would take more of a counted item than is left (DAN-138). */
  function tooMany(next: Draft[]): boolean {
    const short = shortOf(next, items, counting);
    if (!short) return false;
    const name = `${short.item.number} ${primaryName(short.item.nameEn, short.item.nameZh, locale)}`;
    setError(short.left === 0 ? `${name} · ${t("tillSoldOut")}` : t("tillOnlyLeft").replace("{count}", String(short.left)).replace("{name}", name));
    return true;
  }

  /**
   * An item with options, or with extras of its own or of its category, is
   * chosen first; any other goes straight on the slip. An extra on every
   * category does not stop the till: it is one tap away on the slip.
   */
  function pick(item: MenuItem, qty: number) {
    const ownExtras = extrasFor(item).some((addon) => addon.targets.length > 0 && !addon.required);
    if (!item.soldOut && ((item.options?.length ?? 0) > 0 || ownExtras)) {
      setError(null);
      setChoosing({ item, editing: null, start: { ...defaultChoice(item, extrasFor(item)), qty } });
      return;
    }
    add(item, qty);
  }

  function chosen(choice: DishChoice) {
    if (!choosing) return;
    const { item, editing } = choosing;
    setChoosing(null);
    if (editing === null) return add(item, choice.qty, choice);
    // A line changed on the slip: taken off as it was, put back as it is now.
    if (tooMany(mergeDraft(lines.filter((line) => draftKey(line) !== editing), { number: item.number, itemId: item.id, qty: choice.qty, options: choice.options, addons: choice.addons }))) return;
    setLines((current) => mergeDraft(current.filter((line) => draftKey(line) !== editing), { number: item.number, itemId: item.id, qty: choice.qty, options: choice.options, addons: choice.addons }));
  }

  // The slip priced by the cloud's own rule, so the bill shows before it is sent. The cloud still decides.
  const slip = useMemo(() => priceSlip(lines, billTicked, items, allAddons), [lines, billTicked, items, allAddons]);
  const total = slip.totalPence;
  const count = lines.reduce((sum, line) => sum + line.qty, 0);
  // Where the shop's rule for this way of ordering is pay first, the order cannot wait to be paid (DAN-75).
  const later = mayPayLater(ordering, fulfilment);

  /** Places the order, paid as the shop said: the one tap that ends the flow. */
  async function send(pay: StaffPay) {
    if (!lines.length) {
      setError(t("tillNeedLines"));
      return;
    }
    setPaying(pay);
    setError(null);
    try {
      const wants: CreateOrderInput = {
        source: "counter",
        fulfilment,
        // Whatever is typed is on the bill's page to be seen, so it is what is sent.
        phone,
        customerName: name,
        address: "",
        table: fulfilment === "eat_in" && table.trim() ? table : null,
        notes,
        ...slip.input,
        pay,
      };
      const sendKey = sendKeyFor(wants, sentKeys.current);
      // The key is on the device before the order leaves it: an answer lost with the page does not make a second order.
      keepNow();
      const order = await shop.placeOrder({ ...wants, sendKey });
      setHeld(null);
      // A new order is a new customer: nothing of this one is left in the form, nor its key.
      sentKeys.current.clear();
      setLines([]);
      setBillTicked(null);
      setNotes("");
      setExtraOpen(false);
      setPhone("");
      setName("");
      // Opened for a table, the next order is that table's too: what the guests ask for a minute later (DAN-211, text 59).
      setTable(forTable);
      if (forTable) setFulfilment("eat_in");
      setSent({ id: order.id, number: order.number, totalPence: order.totalPence, fulfilment: order.fulfilment, payment: order.payment ?? null });
      // Placed on a device set to print the orders it accepts: a manual order prints as it is placed (DAN-107).
      if (shop.persisted.printOnAccept) printOrder(order);
    } catch (caught) {
      // Nobody answered, too late or unreadable: the slip waits for the same button. The cloud's own refusal placed nothing, and leaves the slip free.
      const lost = unanswered(caught);
      setHeld(lost ? pay : null);
      // Which dish it is short of, and how many are left, in the owner's language (DAN-261).
      setError(lost ? t("newOrderNoAnswer") : refusalWords(caught, shop.snapshot?.items ?? [], t, locale));
    } finally {
      setPaying(null);
    }
  }

  /** The next customer: back to the items, on a clean slip. */
  function another() {
    setSent(null);
    setError(null);
    go("items");
  }

  const problem = error ? (
    <p className="mt-3 notice-bad text-sm" role="alert" data-testid="create-error">
      {error}
    </p>
  ) : null;
  const back = stepBefore(steps, step);
  const next = stepAfter(steps, step);
  // Placed: one page that says so, and one thing to do next.
  // The pieces of the screen. A phone places them on its pages, one at a time;
  // a tablet or desktop places them side by side, as one till screen (DAN-82).

  // What kind of order. Eating in, the table goes here too, and can be left empty.
  const kindRow = (
    <div className="flex flex-wrap items-center gap-2" data-testid="order-kind" data-kind={fulfilment}>
      <Segmented label={t("newOrderKind")}>
        {kinds.map((kind) => (
          <Segment key={kind} pressed={fulfilment === kind} onClick={() => setFulfilment(kind)} data-testid={`kind-${kind}`}>
            {t(kindLabel(kind, eating))}
          </Segment>
        ))}
      </Segmented>
      {fulfilment === "eat_in" && tables ? (
        // On a line of its own where the kinds leave it less than its hint takes (DAN-190).
        <label className="flex min-w-0 grow basis-40 items-center gap-2">
          <span className="shrink-0 type-label text-ink-soft">{t("newOrderTable")}</span>
          <input
            ref={tableBox}
            value={table}
            maxLength={10}
            enterKeyHint="done"
            placeholder={t("newOrderTableSkip")}
            onChange={(event) => setTable(event.target.value.slice(0, 10))}
            className="field min-w-16 max-w-40 placeholder:text-ink-soft/70"
            data-testid="order-table"
          />
        </label>
      ) : null}
    </div>
  );

  // Where the order goes, beside what sends it: the row above scrolls away with the menu, and a drink sent with no table is on nobody's
  // bill (DAN-211, text 59). Amber where a table may have been forgotten; a cafe has no tables to forget.
  const goesTo = table.trim();
  const kindWord = t(kindLabel(fulfilment, eating));
  const goesLine =
    fulfilment === "eat_in" && tables ? (
      <button
        type="button"
        onClick={openTable}
        className={`flex min-h-control w-full shrink-0 items-center justify-between gap-3 px-5 py-2 text-left font-semibold ${wide ? "border-b border-rule-faint" : "mt-3 rounded-control"} ${goesTo ? (wide ? "" : "bg-paper-raised") : "bg-warn-soft text-warn-ink"}`}
        data-testid="order-goes"
        data-table={goesTo}
      >
        <span className="min-w-0 break-words">
          {kindWord} · {goesTo ? t("newOrderAtTable").replace("{table}", () => goesTo) : t("newOrderNoTable")}
        </span>
        <Pencil className="size-4 shrink-0" aria-hidden />
      </button>
    ) : (
      <p className={`flex min-h-control shrink-0 items-center px-5 py-2 font-semibold ${wide ? "border-b border-rule-faint" : "mt-3 rounded-control bg-paper-raised"}`} data-testid="order-goes">
        {kindWord}
      </p>
    );

  // Where items are added: the menu to tap.
  const menuArea = (
    <>
      {/* On the till screen a problem is said beside the buttons that place the order. */}
      {wide ? null : problem}
      <MenuPicker items={items} lines={lines} onPick={(item) => pick(item, 1)} grid={wide} counting={counting} />
    </>
  );

  // The slip: what is on the order, the add-ons on the bill, and what it comes to.
  const slipLines = (
    <>
        <ul className="divide-y divide-rule-faint border-b border-rule-faint">
          {lines.length === 0 ? <li className="py-4 text-ink-soft">{t("tillEmpty")}</li> : null}
          {slip.rows.map(({ key, draft, item, line, problem: wrong }) => (
            <li key={key} className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 py-3" data-testid="slip-line" data-number={draft.number}>
              <span className="w-10 font-display text-xl text-accent-ink">{draft.number}</span>
              <span className="min-w-[7rem] flex-1">
                <span className="block">{item ? primaryName(item.nameEn, item.nameZh, locale) : t("tillUnknown")}</span>
                {item ? <span className="font-zh text-sm text-ink-soft">{secondaryName(item.nameEn, item.nameZh, locale)}</span> : null}
                {line ? <LineDetails details={lineDetails(line)} /> : null}
                {wrong ? (
                  <span className="block type-hint text-accent-deep" role="alert">
                    {refusalWords(wrong, shop.snapshot?.items ?? [], t, locale)}
                  </span>
                ) : null}
              </span>
              <span className="flex items-center gap-1">
                <IconButton label="−" onClick={() => changeQty(key, -1)}>
                  <Minus className="size-5" aria-hidden />
                </IconButton>
                <span className="w-6 text-center font-display tabular-nums" data-testid="slip-qty">
                  <Roll>{String(draft.qty)}</Roll>
                </span>
                <IconButton label="+" onClick={() => changeQty(key, 1)}>
                  <Plus className="size-5" aria-hidden />
                </IconButton>
              </span>
              <span className="w-16 text-right font-display tabular-nums" data-testid="slip-line-total">
                {line ? <Roll>{formatPence(lineTotal(line))}</Roll> : null}
              </span>
              {/* How the item is taken can be changed where it has options, or where the shop has add-ons for an item. */}
              {item && !wrong && ((item.options?.length ?? 0) > 0 || extrasFor(item).length > 0) ? (
                <Button
                  type="button"
                  variant="neutral"
                  size="sm"
                  onClick={() => setChoosing({ item, editing: key, start: { options: draft.options, addons: draft.addons, qty: draft.qty } })}
                  data-testid="slip-change"
                >
                  {t("slipChange")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {billAddons.length > 0 ? (
          <fieldset className="mt-3" data-testid="slip-addons">
            <legend className="type-label text-ink-soft">{t("slipBillAddons")}</legend>
            {billAddons.map((addon) => {
              const applied = slip.addons.find((entryAddon) => entryAddon.id === addon.id);
              return (
                <label key={addon.id} className={`flex min-h-control items-center gap-3 ${addon.required ? "" : "cursor-pointer"}`}>
                  <input
                    type="checkbox"
                    checked={slip.billIds.includes(addon.id)}
                    disabled={addon.required}
                    onChange={() => setBillTicked(slip.billIds.includes(addon.id) ? slip.billIds.filter((id) => id !== addon.id) : [...slip.billIds, addon.id])}
                    data-testid="slip-addon"
                    data-addon={addon.id}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="mr-2">{primaryName(addon.nameEn, addon.nameZh, locale)}</span>
                    {/* In one piece: beneath the name where there is no room beside it (DAN-190). */}
                    <span className="inline-block text-sm text-ink-soft">
                      {amountLabel(addon)}
                      {addon.required ? ` · ${t("chooseRequired")}` : ""}
                    </span>
                  </span>
                  <span className="min-w-14 text-right font-display tabular-nums" data-testid="slip-addon-amount">
                    {applied && lines.length > 0 ? signedPence(applied.amountPence) : ""}
                  </span>
                </label>
              );
            })}
          </fieldset>
        ) : null}
    </>
  );
  const slipTotal = (
    // The total goes beneath its label where there is no room beside it, and is never wider than a phone's slip (DAN-190).
    <div className={`flex flex-wrap items-baseline gap-x-3 ${wide ? "" : "mt-4"}`}>
      <span className="type-label text-ink-soft">{t("tillTotal")}</span>
      <span className={`ml-auto font-display tabular-nums ${wide ? "text-4xl" : "text-[min(3rem,15vw)] leading-none"}`} data-testid="slip-total">
        <Roll>{formatPence(total)}</Roll>
      </span>
    </div>
  );
  // A phone's bill: the whole slip, torn at the foot.
  const slipBlock = (
    <div className="torn-wrap">
      <section className="torn rounded-t-panel bg-paper-raised px-5 pt-3" data-testid="order-slip">
        {slipLines}
        {slipTotal}
      </section>
    </div>
  );

  // Nobody was asked for a note, a name or a number: they are one tap away, and out of the way until wanted.
  const extraBlock =
    extraOpen || notes || name || phone ? (
      <div className="mt-stack space-y-stack" data-testid="order-extra">
        <TextField id="order-notes" label={t("createNotes")} value={notes} onChange={(event) => setNotes(event.target.value)} data-testid="order-notes" />
        <div className="grid gap-stack sm:grid-cols-2">
          <TextField id="order-name" label={t("tillName")} value={name} onChange={(event) => setName(event.target.value)} data-testid="order-name" />
          <TextField id="order-phone" label={t("tillPhone")} value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" data-testid="order-phone" />
        </div>
      </div>
    ) : (
      <Button type="button" variant="neutral" className="mt-3" onClick={() => setExtraOpen(true)} data-testid="order-add-note">
        + {t("newOrderAddExtra")}
      </Button>
    );

  // Saying when it is paid places the order (DAN-75, DAN-91). Each button is
  // named after what its tap does, and Take payment now is first and the only
  // filled one, on the till screen and on a phone alike (RK, 23 Dec 2026, DAN-221).
  const payBlock = (
    <section className={wide ? "" : "mt-6"} aria-labelledby="pay-how" data-testid="order-pay" data-pay-later={later}>
      <h2 id="pay-how" className={wide ? "sr-only" : "type-section"}>
        {t("newOrderPayHow")}
      </h2>
      <p className={`type-hint text-ink-soft ${wide ? "" : "mt-1"}`}>{t(later ? "newOrderPayLaterHint" : "newOrderPayFirst")}</p>
      {wide ? null : <div inert={frozen}>{goesLine}</div>}
      <div className={`grid gap-2 ${wide ? "mt-2" : "mt-3 sm:grid-cols-2"}`}>
        <Button variant="accent" busy={paying === "paid"} disabled={(busy && paying !== "paid") || held === "later"} why={lines.length === 0 && t("tillNeedLines")} onClick={() => void send("paid")} data-testid="pay-paid">
          {t("newOrderTakeNow")}
        </Button>
        {later ? (
          <Button variant="neutral" busy={paying === "later"} disabled={(busy && paying !== "later") || held === "paid"} why={lines.length === 0 && t("tillNeedLines")} onClick={() => void send("later")} data-testid="pay-later">
            {t("newOrderLater")}
          </Button>
        ) : null}
      </div>
    </section>
  );

  // Placed: it says so, with one thing to do next.
  const sentPaid = sent ? paymentLabel({ payment: sent.payment, fulfilment: sent.fulfilment, totalPence: sent.totalPence }, t) : null;
  const SentNumber = wide ? "h2" : "h1";
  const sentBlock = sent ? (
    // Room at the top on a phone: the words are centred, and the corner tools are there.
    <section className={wide ? "card px-6 py-10 text-center" : "mx-auto w-full max-w-form pt-14 pb-6 text-center"} data-testid="order-sent" role="status">
      <p className="type-label text-ink-soft">{t("createPlaced")}</p>
      <SentNumber className="mt-2 font-display text-6xl leading-none">{orderLabel(sent.number, t("numberWaiting"))}</SentNumber>
      <p className="mt-4 type-figure">{formatPence(sent.totalPence)}</p>
      {sentPaid ? (
        <p className={`mt-3 inline-block rounded-small px-4 py-1.5 text-lg leading-snug font-semibold ${sentPaid.paid ? "bg-ok-soft text-ok-ink" : "bg-warn-soft text-warn-ink"}`} data-testid="order-sent-payment">
          {sentPaid.paid ? sentPaid.text : t("toPay")}
        </p>
      ) : null}
      <div className="mt-section grid gap-2">
        <Button className="w-full" onClick={another} data-testid="create-another">
          {t("newOrderAnother")}
        </Button>
        {locked ? null : (
          <Link href={`/shop/orders/${sent.id}`} className={buttonClass("neutral")} data-testid="order-sent-view">
            {t("viewTicket")}
          </Link>
        )}
      </div>
      {wide ? <p className="mt-4 type-hint text-ink-soft">{t("newOrderNextHint")}</p> : null}
    </section>
  ) : null;

  const chooser = choosing ? (
      <DishChooser
        key={`${choosing.item.id}:${choosing.editing ?? "new"}`}
        item={choosing.item}
        menu={items}
        dishAddons={choosingExtras}
        lockRequired
        start={choosing.start}
        confirmLabel={t(choosing.editing === null ? "chooseAdd" : "chooseUpdate")}
        onConfirm={chosen}
        onClose={() => setChoosing(null)}
      />
  ) : null;

  // A tablet or desktop: one till screen. The menu on the left, the order on
  // the right with what it comes to and the buttons that place it. The order
  // stays in view while the menu scrolls.
  if (wide) {
    return (
      <div data-layout="till" data-testid="create-order">
        <h1 className="sr-only">{t("createOrder")}</h1>
        {/* Clear of the corner tools, which sit at the right of this row. */}
        <div className="flex min-h-control flex-wrap items-center gap-x-5 gap-y-2 pr-[var(--corner,0px)]">
          {locked ? null : (
            <Link href="/shop/orders" className={buttonClass("neutral")} data-testid="till-back">
              <ArrowLeft className="size-4 shrink-0" aria-hidden />
              {t("createBack")}
            </Link>
          )}
          <div className="contents" inert={frozen}>{kindRow}</div>
        </div>
        <div ref={tillRow} className="mt-3 flex items-start gap-4 lg:gap-6">
          <div className="min-w-0 flex-1" data-testid="till-menu" inert={frozen}>
            {menuArea}
          </div>
          {/*
            As tall as the screen allows below where it starts, so the total and
            the buttons that place the order are always in sight and in the same
            spot, however long the order and whatever is above (DAN-83).
          */}
          <aside
            // Under whatever is stuck along the top (DAN-211, text 50): a locked tablet's header grows with the printers' strip and the line for new orders.
            className="sticky top-[max(3.75rem,calc(var(--band,0px)+0.5rem))] flex h-[calc(100dvh-5.5rem)] w-80 shrink-0 flex-col lg:w-96"
            style={panelTop === null ? undefined : { height: `calc(100dvh - ${panelTop + 16}px)` }}
            aria-label={t("newOrderBar")}
            data-testid="till-order"
          >
            {sentBlock ?? (
              <>
                {/* One card: where the order goes, what is on it, which scrolls, and what it comes to, which stays. */}
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden card" inert={frozen} data-held={frozen || undefined}>
                  {goesLine}
                  <div ref={slipScroll} className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-3" data-testid="order-slip">
                    {slipLines}
                    {extraBlock}
                  </div>
                  <div className="mx-2 mb-2 shrink-0 tile px-4 py-3">{slipTotal}</div>
                </div>
                <div className="shrink-0 pt-3">
                  {problem}
                  {payBlock}
                </div>
              </>
            )}
          </aside>
        </div>
        {chooser}
      </div>
    );
  }

  // A phone: one section a page (DAN-77). Placed, one page that says so.
  if (sent) {
    return (
      <div data-testid="create-order">
        {sentBlock}
      </div>
    );
  }

  return (
    <div data-testid="create-order">
      {step === "items" ? (
        // One title, not two: the step's own, with the way back to the orders where a step has its way back (DAN-78).
        <StepFrame
          step="items"
          n={place.n}
          total={place.total}
          title={t("newOrderItems")}
          onBack={locked ? undefined : () => router.push("/shop/orders")}
          backLabel={t("createBack")}
          className="max-w-list"
        >
          <div inert={frozen}>{kindRow}</div>
          <div className="mt-3" inert={frozen}>{menuArea}</div>
          {/*
            What is on the order so far, and the way on: always in reach.
            Along a phone's foot, with the floating buttons above it (DAN-152).
          */}
          <div
            ref={dock}
            className="fixed inset-x-0 bottom-0 z-20 bg-paper px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:sticky md:inset-x-auto md:bottom-3 md:z-10 md:mt-4 md:p-0"
            data-testid="order-bar"
          >
            <Button className="w-full flex-wrap justify-between gap-x-3 gap-y-1" why={lines.length === 0 && t("tillNeedLines")} onClick={() => next && go(next)} data-testid="step-next">
              <span className="whitespace-nowrap">
                {t("newOrderBar")} · ×<Roll>{String(count)}</Roll>
              </span>
              <span className="tabular-nums" data-testid="order-bar-total">
                <Roll>{formatPence(total)}</Roll>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                {t("newOrderToBill")}
                <ArrowRight className="size-4 shrink-0" aria-hidden />
              </span>
            </Button>
          </div>
        </StepFrame>
      ) : null}

      {step === "pay" ? (
        <StepFrame step="pay" n={place.n} total={place.total} title={t("newOrderBill")} onBack={() => back && go(back)}>
          <div inert={frozen} data-held={frozen || undefined}>
            {slipBlock}
            {extraBlock}
          </div>
          {problem}
          {payBlock}
        </StepFrame>
      ) : null}

      {chooser}
    </div>
  );

  /** One fewer or one more of a line; at none, the line goes. */
  function changeQty(key: string, delta: number) {
    if (delta > 0 && tooMany(lines.map((line) => (draftKey(line) === key ? { ...line, qty: line.qty + delta } : line)))) return;
    setError(null);
    setLines((current) =>
      current.flatMap((line) => {
        if (draftKey(line) !== key) return [line];
        const qty = line.qty + delta;
        if (qty <= 0) return [];
        return [{ ...line, qty: Math.min(99, qty) }];
      }),
    );
  }
}

/** The menu to pick from: a search by name or number, the categories, and the items. A tap adds one. */
function MenuPicker({ items, lines, onPick, grid = false, counting = false }: { items: MenuItem[]; lines: Draft[]; onPick: (item: MenuItem) => void; grid?: boolean; counting?: boolean }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const categories = useMemo(() => [...(shop.snapshot?.categories ?? [])].sort((a, b) => a.sort - b.sort), [shop.snapshot?.categories]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const shown = useMemo(() => dishesFor(items, categories, categoryId, search), [items, categories, categoryId, search]);
  const searching = search.trim() !== "";
  // Menus by time of day (DAN-166): what guests cannot order now is marked. Staff are not held to the hours, so it can still be added.
  const timed = useTimedMenus(usePlan()).menus;
  const notServed = useMemo(() => new Set(timed?.on ? timed.notServed : []), [timed]);
  // With one category chosen, a line above its items says so; among everything, each item does.
  const chosenNotServed = !searching && categoryId !== null && notServed.has(categoryId);
  const notNow = (item: MenuItem) => !chosenNotServed && notServed.has(item.categoryId);

  return (
    <section className="min-w-0" data-testid="menu-picker" data-shape={grid ? "grid" : "list"}>
      {/* The search says what it is inside the box: a label above it cost a phone a row. */}
      <div className="flex gap-2">
        <input
          type="search"
          value={search}
          maxLength={40}
          aria-label={t("createSearch")}
          placeholder={t("createSearch")}
          onChange={(event) => setSearch(event.target.value)}
          className="field min-w-0 flex-1 placeholder:text-ink-soft/70"
          data-testid="menu-picker-search"
        />
      </div>
      {categories.length > 1 ? (
        // The strip of categories. On the till screen it wraps, so none is out of sight.
        <div className={`-mx-1 mt-3 flex gap-2 pl-1 pb-1 ${grid ? "flex-wrap pr-1" : "scroll-fade"} ${searching ? "opacity-50" : ""}`} data-testid="menu-picker-categories">
          <CategoryChip pressed={categoryId === null} onClick={() => setCategoryId(null)} name={t("createAll")} gloss="" />
          {categories.map((category) => (
            <CategoryChip
              key={category.id}
              pressed={categoryId === category.id}
              onClick={() => {
                setCategoryId(category.id);
                setSearch("");
              }}
              name={primaryName(category.nameEn, category.nameZh, locale)}
              gloss={secondaryName(category.nameEn, category.nameZh, locale)}
              notNow={notServed.has(category.id) ? t("timedNotNow") : null}
            />
          ))}
        </div>
      ) : null}
      {chosenNotServed ? (
        <p className="mt-3 flex items-center gap-2 type-hint text-ink-soft" role="status" data-testid="menu-picker-not-served">
          <Clock aria-hidden className="size-4 shrink-0" />
          {t("timedNotNowStaff")}
        </p>
      ) : null}
      {items.length === 0 || shown.length === 0 ? <p className="mt-4 card px-6 py-10 text-center text-ink-soft">{t(items.length === 0 ? "createNoItems" : "createNoDishes")}</p> : null}
      {grid ? (
        // As many tiles to a row as fit, none narrower than a name needs.
        <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3" data-testid="menu-picker-tiles">
          {shown.map((item) => (
            <li key={item.id} className="flex">
              <DishTile item={item} inSlip={lines.filter((line) => line.number === item.number).reduce((sum, line) => sum + line.qty, 0)} onPick={onPick} left={leftOf(item, counting)} notNow={notNow(item)} soldOut={offSale(item, shop.snapshot?.shortSets)} />
            </li>
          ))}
        </ul>
      ) : (
      // Where the words are large for the phone, the name comes first: no photo, and less between the rest (DAN-190).
      <ul className="@container mt-3 list-card empty:hidden">
        {shown.map((item) => {
          const inSlip = lines.filter((line) => line.number === item.number).reduce((sum, line) => sum + line.qty, 0);
          const soldOut = offSale(item, shop.snapshot?.shortSets);
          return (
            <li key={item.id}>
              <button
                type="button"
                disabled={soldOut}
                onClick={() => onPick(item)}
                className="list-row flex min-h-control cursor-pointer items-center gap-2 py-2 text-left disabled:hover:bg-transparent disabled:cursor-not-allowed disabled:opacity-50 @min-[18rem]:gap-3"
                data-testid="menu-picker-dish"
                data-number={item.number}
              >
                <DishPhoto photo={item.photo} size="thumb" className="hidden size-control shrink-0 @min-[18rem]:block" />
                <span className="min-w-8 shrink-0 font-display text-xl text-accent-ink @min-[18rem]:w-10">{item.number}</span>
                {/* What is said of the item stands beside its name where both fit, else on a line under it: the name keeps its words whole (DAN-190). */}
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                  <span className="min-w-0 flex-[1_1_12rem] break-words">
                    <span className="block leading-tight">{primaryName(item.nameEn, item.nameZh, locale)}</span>
                    <span className="font-zh text-sm text-ink-soft">{secondaryName(item.nameEn, item.nameZh, locale)}</span>
                  </span>
                  <span className="flex flex-wrap gap-x-3 type-hint text-ink-soft empty:hidden">
                    {notNow(item) ? <span data-testid="dish-not-served">{t("timedNotNow")}</span> : null}
                    {!soldOut && leftOf(item, counting) !== null ? (
                      <span data-testid="dish-left">{t("menuLeft").replace("{count}", String(leftOf(item, counting)))}</span>
                    ) : null}
                  </span>
                </span>
                {/* How many are on the order, before the price; over it on the narrowest phone with the largest words. */}
                <span className="flex shrink-0 items-center gap-2 @max-[15rem]:flex-col @max-[15rem]:items-end @max-[15rem]:gap-0.5 @min-[18rem]:gap-3">
                  {inSlip > 0 ? (
                    <span className="rounded-[0.375rem] bg-ink px-2 py-0.5 font-display text-sm text-paper tabular-nums" aria-label={`${t("createInSlip")} ${inSlip}`}>
                      ×<Roll>{String(inSlip)}</Roll>
                    </span>
                  ) : null}
                  <span className="text-right font-display tabular-nums @min-[18rem]:w-16">{soldOut ? t("menuSoldOut") : formatPence(item.pricePence)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      )}
    </section>
  );
}

/**
 * One item on the till screen's grid: its number, its name in both
 * languages, its price, its photo when it has one, and how many are on the
 * order. A tap adds one.
 */
function DishTile({ item, inSlip, onPick, left, notNow = false, soldOut }: { item: MenuItem; inSlip: number; onPick: (item: MenuItem) => void; left: number | null; notNow?: boolean; soldOut: boolean }) {
  const { t, locale } = useI18n();
  return (
    <button
      type="button"
      disabled={soldOut}
      onClick={() => onPick(item)}
      className={`flex min-h-28 w-full cursor-pointer flex-col gap-1 rounded-tile bg-paper-raised p-3.5 text-left transition-[transform,background-color,box-shadow] duration-150 hover:bg-paper-raised-tint active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${inSlip > 0 ? "ring-2 ring-ink" : "shadow-card"}`}
      data-testid="menu-picker-dish"
      data-number={item.number}
    >
      {/*
        The photo is a thumb beside the number, not a band across the tile:
        more rows fit a screen, and the name keeps the tile's whole width,
        since the name is what the shop reads (DAN-83).
      */}
      <span className="flex items-start justify-between gap-2">
        <span className="font-display text-xl leading-none text-accent-ink">{item.number}</span>
        <DishPhoto photo={item.photo} size="thumb" className="size-10 shrink-0" />
      </span>
      <span className="line-clamp-2 leading-tight">{primaryName(item.nameEn, item.nameZh, locale)}</span>
      <span className="line-clamp-1 font-zh text-sm text-ink-soft">{secondaryName(item.nameEn, item.nameZh, locale)}</span>
      {notNow ? (
        <span className="type-hint text-ink-soft" data-testid="tile-not-served">
          {t("timedNotNow")}
        </span>
      ) : null}
      <span className="mt-auto flex items-baseline justify-between gap-2 pt-1">
        <span className="font-display">{soldOut ? t("menuSoldOut") : formatPence(item.pricePence)}</span>
        {!soldOut && left !== null ? (
          <span className="type-hint text-ink-soft" data-testid="tile-left">
            {t("menuLeft").replace("{count}", String(left))}
          </span>
        ) : null}
        {inSlip > 0 ? (
          <span className="rounded-[0.375rem] bg-ink px-2 py-1 font-display text-sm leading-none text-paper tabular-nums" aria-label={`${t("createInSlip")} ${inSlip}`} data-testid="tile-count">
            ×<Roll>{String(inSlip)}</Roll>
          </span>
        ) : null}
      </span>
    </button>
  );
}

/** A category to pick from. `notNow` is said when guests cannot order it now (DAN-166): staff still can. */
function CategoryChip({ pressed, onClick, name, gloss, notNow = null }: { pressed: boolean; onClick: () => void; name: string; gloss: string; notNow?: string | null }) {
  return (
    <Toggle pressed={pressed} onClick={onClick} className="shrink-0" data-not-served={notNow ? true : undefined}>
      {name}
      {gloss ? <span className="ml-1.5 font-zh text-sm">{gloss}</span> : null}
      {notNow ? (
        <>
          <Clock aria-hidden className="ml-1.5 inline-block size-4 align-[-0.15em] text-ink-soft" />
          <span className="sr-only">{notNow}</span>
        </>
      ) : null}
    </Toggle>
  );
}

/** What the shop calls a kind of order: a shop where customers eat in says Takeaway, any other Collection. */
function kindLabel(kind: "collection" | "eat_in", eating: boolean): CopyKey {
  if (kind === "eat_in") return "fulfilEatIn";
  return eating ? "fulfilTakeaway" : "fulfilCollection";
}
