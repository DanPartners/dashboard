"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { amountLabel, signedPence } from "@/lib/addons";
import { isDanError } from "@/lib/errors";
import { formatPence, orderLabel, paymentLabel, primaryName, secondaryName } from "@/lib/format";
import { messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { dishesFor, draftKey, hasKitchen, mergeDraft, needsDetails, orderKinds, orderSteps, priceSlip, servesTables, type Draft, type OrderStep } from "@/lib/create-order";
import { DEFAULT_ORDERING } from "@/lib/ordering";
import { mayPayLater, PAID_WITH, type StaffPay } from "@/lib/paying";
import { lineTotal, offered } from "@/lib/pricing";
import { useShop } from "@/lib/shop-context";
import { stepAfter, stepBefore, stepPlace, useSteps } from "@/lib/steps";
import { useWide } from "@/lib/use-wide";
import { writePersisted } from "@/lib/storage";
import { lineDetails } from "@/lib/ticket";
import type { MenuItem, OrderPayment } from "@/lib/types";
import { defaultChoice, DishChooser, type DishChoice } from "./dish-chooser";
import { sellable } from "@/lib/drafts";
import { DishPhoto } from "./dish-photo";
import { LineDetails } from "./line-details";
import { paidWithLabel } from "./pay-buttons";
import { StepFrame } from "./step-frame";
import { Button, PageTitle } from "./ui";

type Entry = { phase: "dish" | "qty"; qty: number; digits: string };
/** The dish being chosen: a new line, or (`editing`) one already on the slip. */
type Choosing = { item: MenuItem; editing: string | null; start?: DishChoice };

function entryReducer(state: Entry, action: "digit" | "back" | "clear" | "times" | string): Entry {
  if (action === "clear") return { phase: "dish", qty: 1, digits: "" };
  if (action === "back") {
    if (state.digits) return { ...state, digits: state.digits.slice(0, -1) };
    if (state.phase === "qty") return { phase: "dish", qty: 1, digits: String(state.qty) };
    return state;
  }
  if (action === "times") {
    const qty = Number(state.digits);
    if (state.phase === "dish" && qty >= 1 && qty <= 20) return { phase: "qty", qty, digits: "" };
    return state;
  }
  if (/^\d$/.test(action) && state.digits.length < 3) return { ...state, digits: state.digits + action };
  return state;
}

/**
 * Create order: staff take an order, one section a page (RK, 30 Nov 2026,
 * DAN-77). It is two pages: the items, then the bill and how it is paid.
 *
 * A shop that serves tables takes an order as Eat in or Takeaway, and
 * nothing else; the table is asked with the items and can be left empty.
 * A name, a number or a note can be added on the bill, or skipped (RK,
 * 1 Dec 2026, DAN-78). Any other shop takes Collection or Delivery, at the
 * counter or on the phone, and only a delivery or a phone order has a page
 * for the customer's details.
 *
 * Two ways to add items, chosen per device: picking from the menu (by
 * category, or searched by name or number), or the till's keypad, keyed by
 * number. A tablet locked to the till is always on the keypad.
 *
 * The order is placed by saying how it is paid (DAN-75): by cash, by card
 * machine, or later where the shop's rule for this way of ordering allows.
 *
 * On a tablet or desktop it is one till screen, the whole screen (RK,
 * 1 Dec 2026, DAN-82): the menu as a grid of tiles on the left, the order on
 * the right with its total and the buttons that place it. Once placed, the
 * order's panel says so, and the next tile tapped starts the next order. A
 * phone keeps its pages.
 */
export function CreateOrder() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const router = useRouter();
  // Drafts are not for sale: the server refuses them, so the till never offers one.
  const items = useMemo(() => sellable(shop.snapshot?.items ?? []), [shop.snapshot?.items]);
  const [entry, dispatch] = useReducer(entryReducer, { phase: "dish", qty: 1, digits: "" });
  const [lines, setLines] = useState<Draft[]>([]);
  // The bill add-ons ticked. Null: nobody has touched them, so the ones ticked by default.
  const [billTicked, setBillTicked] = useState<string[] | null>(null);
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  const allAddons = useMemo(() => shop.snapshot?.addons ?? [], [shop.snapshot?.addons]);
  // What staff are offered: the add-ons for orders created here, not the online-only ones.
  const dishAddons = useMemo(() => offered(allAddons, "item", "local"), [allAddons]);
  const billAddons = useMemo(() => offered(allAddons, "bill", "local"), [allAddons]);
  // Null: nobody has chosen, so the kind a new order starts on.
  const [pickedKind, setFulfilment] = useState<"collection" | "delivery" | "eat_in" | null>(null);
  const [pickedSource, setSource] = useState<"counter" | "phone">("counter");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [table, setTable] = useState("");
  const [notes, setNotes] = useState("");
  // The note, name and number on the bill: out of the way until wanted.
  const [extraOpen, setExtraOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ id: string; number: number; totalPence: number; fulfilment: string; payment: OrderPayment | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = shop.persisted.focus?.position === "till";
  const mode = locked ? "till" : shop.persisted.createMode;
  const views = shop.snapshot?.views ?? [];
  // A shop with no kitchen (no "make" view) places an order; it does not send one to a kitchen.
  const kitchen = hasKitchen(views);
  const ordering = shop.snapshot?.ordering.settings ?? DEFAULT_ORDERING;
  // A shop that serves tables takes Eat in or Takeaway, always at the counter (DAN-78).
  const tables = servesTables(kitchen, ordering.table);
  const kinds = orderKinds(tables);
  const fulfilment = pickedKind && kinds.includes(pickedKind) ? pickedKind : kinds[0];
  const source = tables ? "counter" : pickedSource;
  const detailed = needsDetails(source, fulfilment);
  const steps = orderSteps(source, fulfilment);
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
  const place = stepPlace(steps, step);

  const exact = items.find((item) => String(item.number) === entry.digits);

  /** Adds a dish as chosen; with nothing chosen, as it comes: the first of each "choose one", and the add-ons ticked by default. */
  function add(item: MenuItem, qty: number, choice?: Omit<DishChoice, "qty">) {
    setError(null);
    if (item.soldOut) {
      setError(`${item.number} ${primaryName(item.nameEn, item.nameZh, locale)} · ${t("tillSoldOut")}`);
      return;
    }
    const taken = choice ?? defaultChoice(item, dishAddons);
    setLines((current) => mergeDraft(current, { number: item.number, qty, options: taken.options, addons: taken.addons }));
    setSent(null);
  }

  /** A dish with options is chosen first; any other goes straight on the slip. */
  function pick(item: MenuItem, qty: number) {
    if (!item.soldOut && (item.options?.length ?? 0) > 0) {
      setError(null);
      setChoosing({ item, editing: null, start: { ...defaultChoice(item, dishAddons), qty } });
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
    setLines((current) => mergeDraft(current.filter((line) => draftKey(line) !== editing), { number: item.number, qty: choice.qty, options: choice.options, addons: choice.addons }));
  }

  function addKeyed() {
    setError(null);
    if (!entry.digits) return;
    const item = items.find((candidate) => String(candidate.number) === entry.digits);
    if (!item) {
      setError(t("tillUnknown"));
      return;
    }
    pick(item, entry.phase === "qty" ? entry.qty : 1);
    if (!item.soldOut) dispatch("clear");
  }

  useEffect(() => {
    // The keys are the keypad's: only in till mode, and only while the items are on screen.
    if (mode !== "till" || choosing || (!wide && step !== "items") || (!wide && sent)) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        dispatch(event.key);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        dispatch("back");
      } else if (event.key === "Escape") {
        event.preventDefault();
        dispatch("clear");
      } else if (event.key === "*") {
        event.preventDefault();
        dispatch("times");
      } else if (event.key === "Enter") {
        event.preventDefault();
        addKeyed();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The slip priced by the server's own rule, so staff see the bill before it is sent. The server still decides.
  const slip = useMemo(() => priceSlip(lines, billTicked, items, allAddons), [lines, billTicked, items, allAddons]);
  const total = slip.totalPence;
  const count = lines.reduce((sum, line) => sum + line.qty, 0);
  const display = entry.phase === "qty" ? `${entry.qty} × ${entry.digits || "—"}` : entry.digits || "—";
  // Where the shop's rule for this way of ordering is pay first, the order cannot wait to be paid (DAN-75).
  const later = mayPayLater(ordering, fulfilment);

  /** Places the order, paid as staff said: the one tap that ends the flow. */
  async function send(pay: StaffPay) {
    if (!lines.length) {
      setError(t("tillNeedLines"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const order = await shop.placeOrder({
        source,
        fulfilment,
        // Whatever is typed is on the bill's page to be seen, so it is what is sent.
        phone,
        customerName: name,
        address: fulfilment === "delivery" ? address : "",
        table: fulfilment === "eat_in" && table.trim() ? table : null,
        notes,
        ...slip.input,
        pay,
      });
      // A new order is a new customer: nothing of this one is left in the form.
      setLines([]);
      setBillTicked(null);
      setNotes("");
      setExtraOpen(false);
      setPhone("");
      setName("");
      setAddress("");
      setTable("");
      setSent({ id: order.id, number: order.number, totalPence: order.totalPence, fulfilment: order.fulfilment, payment: order.payment ?? null });
    } catch (caught) {
      const code = isDanError(caught) ? caught.code : undefined;
      setError(messageForError(code, t, caught instanceof Error ? caught.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  /** The next customer: back to the items, on a clean slip. */
  function another() {
    setSent(null);
    setError(null);
    dispatch("clear");
    go("items");
  }

  const title = locked ? null : (
    <>
      <PageTitle className="mb-4" title={t("createOrder")} gloss={locale === "zh-Hant" ? "Create order" : "開單"} />
      <p className="mb-5">
        <Link href="/shop/orders" className="inline-flex min-h-11 items-center font-display text-ink-soft underline">
          ← {t("createBack")}
        </Link>
      </p>
    </>
  );

  if (shop.snapshot && !shop.snapshot.ordering.settings.till) {
    return (
      <div>
        {title}
        <p className="max-w-xl border-l-2 border-accent pl-3" data-testid="till-off">
          {t("tillOff")}
        </p>
      </div>
    );
  }

  const problem = error ? (
    <p className="mt-3 border-l-2 border-accent pl-3 text-sm" role="alert" data-testid="create-error">
      {error}
    </p>
  ) : null;
  const back = stepBefore(steps, step);
  const next = stepAfter(steps, step);
  // Menu or keypad, chosen per device. It sits beside the search, not on a row of its own (DAN-78).
  const modeToggle = locked ? null : (
    <div className="flex shrink-0" role="group" aria-label={t("createMode")}>
      {(["menu", "till"] as const).map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={mode === choice}
          className={`min-h-11 cursor-pointer border px-3 font-display active:scale-[0.97] ${mode === choice ? "border-ink bg-ink text-paper" : "border-rule text-ink-soft hover:bg-paper-deep"}`}
          onClick={() => writePersisted({ createMode: choice })}
          data-testid={`create-mode-${choice}`}
        >
          {t(choice === "menu" ? "createModeMenu" : "createModeTill")}
        </button>
      ))}
    </div>
  );

  // Placed: one page that says so, and one thing to do next.
  // The pieces of the screen. A phone places them on its pages, one at a time;
  // a tablet or desktop places them side by side, as one till screen (DAN-82).

  // What kind of order. Eating in, the table goes here too, and can be left empty.
  const kindRow = (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("newOrderKind")} data-testid="order-kind" data-kind={fulfilment}>
      {tables ? null : (
        <>
          <Toggle pressed={source === "counter"} onClick={() => setSource("counter")} label={t("tillCounter")} />
          <Toggle pressed={source === "phone"} onClick={() => setSource("phone")} label={t("tillPhoneOrder")} />
          <span className="mx-1 w-px self-stretch bg-rule" aria-hidden />
        </>
      )}
      {kinds.map((kind) => (
        <Toggle key={kind} pressed={fulfilment === kind} onClick={() => setFulfilment(kind)} label={t(kindLabel(kind, tables))} testId={`kind-${kind}`} />
      ))}
      {fulfilment === "eat_in" ? (
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 font-display text-[0.72rem] tracking-[0.16em] text-ink-soft uppercase">{t("newOrderTable")}</span>
          <input
            value={table}
            maxLength={10}
            enterKeyHint="done"
            placeholder={t("newOrderTableSkip")}
            onChange={(event) => setTable(event.target.value.slice(0, 10))}
            className="min-h-11 w-full min-w-16 max-w-40 border border-rule bg-paper-raised px-3 text-base placeholder:text-ink-soft/70"
            data-testid="order-table"
          />
        </label>
      ) : null}
    </div>
  );

  // Where items are added: the menu to tap, or the till's keypad.
  const menuArea =
    mode === "till" ? (
      <section data-testid="till-keypad">
        {modeToggle ? <div className="mb-3 flex justify-end">{modeToggle}</div> : null}
        <div className="relative border border-rule bg-paper-raised px-4 py-3" aria-live="polite">
          {/* The dish being keyed, so the right one is added. */}
          <DishPhoto photo={exact?.photo} size="thumb" className="absolute top-3 right-3 size-20" alt="" />
          <p className="font-display text-[0.72rem] tracking-[0.18em] text-ink-soft uppercase">{t("tillLede")}</p>
          <p className="font-display text-5xl leading-none tabular-nums">{display}</p>
          <p className="mt-2 min-h-6 font-zh text-ink-soft">{previewText(exact, locale)}</p>
        </div>
        {problem}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "times", "0", "back"].map((key) => (
            <button
              key={key}
              type="button"
              className="min-h-11 cursor-pointer border border-rule bg-paper-raised font-display text-xl active:bg-paper-deep"
              onClick={() => dispatch(key === "times" ? "times" : key === "back" ? "back" : key)}
              aria-label={key === "times" ? t("tillTimes") : key === "back" ? t("tillBackspace") : key}
            >
              {key === "times" ? "×" : key === "back" ? "⌫" : key}
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Button variant="line" onClick={() => dispatch("clear")}>
            {t("tillClear")}
          </Button>
          <Button variant="accent" className="col-span-2" onClick={addKeyed}>
            {t("tillAdd")}
          </Button>
        </div>
      </section>
    ) : (
      <>
        {/* On the till screen a problem is said beside the buttons that place the order. */}
        {wide ? null : problem}
        <MenuPicker items={items} lines={lines} onPick={(item) => pick(item, 1)} aside={modeToggle} grid={wide} />
      </>
    );

  // The slip: what is on the order, the add-ons on the bill, and what it comes to.
  const slipLines = (
    <>
        <ul className="divide-y divide-rule border-b border-rule">
          {lines.length === 0 ? <li className="py-4 text-ink-soft">{t("tillEmpty")}</li> : null}
          {slip.rows.map(({ key, draft, item, line, problem: wrong }) => (
            <li key={key} className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 py-3" data-testid="slip-line" data-number={draft.number}>
              <span className="w-10 font-display text-xl text-accent-ink">{draft.number}</span>
              <span className="min-w-[7rem] flex-1">
                <span className="block">{item ? primaryName(item.nameEn, item.nameZh, locale) : t("tillUnknown")}</span>
                {item ? <span className="font-zh text-sm text-ink-soft">{secondaryName(item.nameEn, item.nameZh, locale)}</span> : null}
                {line ? <LineDetails details={lineDetails(line)} /> : null}
                {wrong ? (
                  <span className="block text-sm text-accent-ink" role="alert">
                    {messageForError(wrong.code, t, wrong.message)}
                  </span>
                ) : null}
              </span>
              <span className="flex items-center gap-1">
                <IconButton label="−" onClick={() => changeQty(key, -1)} />
                <span className="w-6 text-center font-display" data-testid="slip-qty">
                  {draft.qty}
                </span>
                <IconButton label="+" onClick={() => changeQty(key, 1)} />
              </span>
              <span className="w-16 text-right font-display" data-testid="slip-line-total">
                {line ? formatPence(lineTotal(line)) : "—"}
              </span>
              {/* How the dish is taken can be changed where it has options, or where the shop has add-ons for a dish. */}
              {item && !wrong && ((item.options?.length ?? 0) > 0 || dishAddons.length > 0) ? (
                <button
                  type="button"
                  className="min-h-11 min-w-11 cursor-pointer px-1 text-sm text-ink-soft underline active:text-ink"
                  onClick={() => setChoosing({ item, editing: key, start: { options: draft.options, addons: draft.addons, qty: draft.qty } })}
                  data-testid="slip-change"
                >
                  {t("slipChange")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {billAddons.length > 0 ? (
          <fieldset className="mt-3" data-testid="slip-addons">
            <legend className="font-display text-[0.72rem] tracking-[0.16em] text-ink-soft uppercase">{t("slipBillAddons")}</legend>
            {billAddons.map((addon) => {
              const applied = slip.addons.find((entryAddon) => entryAddon.id === addon.id);
              return (
                <label key={addon.id} className={`flex min-h-11 items-center gap-3 ${addon.required ? "" : "cursor-pointer"}`}>
                  <input
                    type="checkbox"
                    checked={slip.billIds.includes(addon.id)}
                    disabled={addon.required}
                    onChange={() => setBillTicked(slip.billIds.includes(addon.id) ? slip.billIds.filter((id) => id !== addon.id) : [...slip.billIds, addon.id])}
                    data-testid="slip-addon"
                    data-addon={addon.id}
                  />
                  <span className="min-w-0 flex-1">
                    {primaryName(addon.nameEn, addon.nameZh, locale)}
                    <span className="ml-2 text-sm text-ink-soft">{amountLabel(addon)}</span>
                    {addon.required ? <span className="ml-2 text-sm text-ink-soft">· {t("chooseRequired")}</span> : null}
                  </span>
                  <span className="w-20 text-right font-display" data-testid="slip-addon-amount">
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
    <div className={`flex items-baseline justify-between ${wide ? "" : "mt-4"}`}>
      <span className="font-display text-[0.72rem] tracking-[0.18em] text-ink-soft uppercase">{t("tillTotal")}</span>
      <span className={`font-display ${wide ? "text-4xl" : "text-5xl"}`} data-testid="slip-total">
        {formatPence(total)}
      </span>
    </div>
  );
  // A phone's bill: the whole slip, torn at the foot.
  const slipBlock = (
    <div className="torn-wrap">
      <section className="torn border border-b-0 border-rule bg-paper-raised p-4" data-testid="order-slip">
        {slipLines}
        {slipTotal}
      </section>
    </div>
  );

  // The customer's details, for an order that cannot be done without them: a delivery, a phone order.
  const detailsFields = (
    <>
      <Field label={t("tillName")} value={name} onChange={setName} testId="order-name" />
      <Field label={t("tillPhone")} value={phone} onChange={setPhone} inputMode="tel" testId="order-phone" />
      {fulfilment === "delivery" ? <Field label={t("tillAddress")} value={address} onChange={setAddress} testId="order-address" /> : null}
      <Field label={t(kitchen ? "tillNotes" : "createNotes")} value={notes} onChange={setNotes} testId="order-notes" />
    </>
  );

  // Nobody was asked for a note, a name or a number: they are one tap away, and out of the way until wanted.
  const extraBlock =
    detailed ? null : extraOpen || notes || name || phone ? (
      <div className="mt-4 space-y-3" data-testid="order-extra">
        <Field label={t(kitchen ? "tillNotes" : "createNotes")} value={notes} onChange={setNotes} testId="order-notes" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("tillName")} value={name} onChange={setName} testId="order-name" />
          <Field label={t("tillPhone")} value={phone} onChange={setPhone} inputMode="tel" testId="order-phone" />
        </div>
      </div>
    ) : (
      <button type="button" className="mt-3 min-h-11 cursor-pointer font-display text-ink-soft underline active:text-ink" onClick={() => setExtraOpen(true)} data-testid="order-add-note">
        + {t("newOrderAddExtra")}
      </button>
    );

  // Saying how it is paid places the order (DAN-75). The till screen stacks
  // the buttons, with Pay later first where it is offered: a table that
  // pays at the end is its commonest order.
  const payLaterButton = later ? (
    <Button variant={wide ? "ink" : "line"} className={wide ? "min-h-11" : "min-h-11 sm:col-span-2"} disabled={busy || lines.length === 0} onClick={() => void send("later")} data-testid="pay-later">
      {t("payLater")}
    </Button>
  ) : null;
  const payBlock = (
    <section className={wide ? "" : "mt-6"} aria-labelledby="pay-how" data-testid="order-pay" data-pay-later={later}>
      <h2 id="pay-how" className={wide ? "sr-only" : "font-display text-xl"}>
        {t("newOrderPayHow")}
      </h2>
      <p className={`text-sm text-ink-soft ${wide ? "" : "mt-1"}`}>{t(later ? "newOrderPayLaterHint" : "newOrderPayFirst")}</p>
      <div className={`grid gap-2 ${wide ? "mt-2" : "mt-3 sm:grid-cols-2"}`}>
        {wide ? payLaterButton : null}
        {PAID_WITH.map((paidWith) => (
          <Button
            key={paidWith}
            variant={paidWith === "cash" && !(wide && later) ? "ink" : "line"}
            className="min-h-11"
            disabled={busy || lines.length === 0}
            onClick={() => void send(paidWith)}
            data-testid={`pay-${paidWith}`}
          >
            {t(paidWithLabel(paidWith))}
          </Button>
        ))}
        {wide ? null : payLaterButton}
      </div>
    </section>
  );

  // Placed: it says so, with one thing to do next.
  const sentPaid = sent ? paymentLabel({ payment: sent.payment, fulfilment: sent.fulfilment, totalPence: sent.totalPence }, t) : null;
  const SentNumber = wide ? "h2" : "h1";
  const sentBlock = sent ? (
    // Room at the top on a phone: the words are centred, and the corner tools are there.
    <section className={wide ? "border border-rule bg-paper-raised px-4 py-8 text-center" : "mx-auto w-full max-w-xl pt-14 pb-6 text-center"} data-testid="order-sent" role="status">
      <p className="font-display text-[0.72rem] tracking-[0.18em] text-ink-soft uppercase">{t(kitchen ? "tillSent" : "createPlaced")}</p>
      <SentNumber className="mt-2 font-display text-6xl leading-none">{orderLabel(sent.number, t("numberWaiting"))}</SentNumber>
      <p className="mt-4 font-display text-3xl">{formatPence(sent.totalPence)}</p>
      {sentPaid ? (
        <p className={`mt-3 inline-block px-3 py-1 font-display text-lg ${sentPaid.paid ? "bg-ink text-paper" : "border-2 border-accent text-accent-ink"}`} data-testid="order-sent-payment">
          {sentPaid.paid ? sentPaid.text : t("toPay")}
        </p>
      ) : null}
      <div className="mt-8 grid gap-2">
        <Button variant="ink" className="min-h-11 w-full" onClick={another} data-testid="create-another">
          {t("newOrderAnother")}
        </Button>
        {locked ? null : (
          <Link href={`/shop/ticket?order=${sent.id}`} className="inline-flex min-h-11 items-center justify-center font-display text-accent-ink underline">
            {t("viewTicket")}
          </Link>
        )}
      </div>
      {wide ? <p className="mt-4 text-sm text-ink-soft">{t("newOrderNextHint")}</p> : null}
    </section>
  ) : null;

  const chooser = choosing ? (
      <DishChooser
        key={`${choosing.item.id}:${choosing.editing ?? "new"}`}
        item={choosing.item}
        menu={items}
        dishAddons={dishAddons}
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
      <div data-create-mode={mode} data-layout="till" data-testid="create-order">
        <h1 className="sr-only">{t("createOrder")}</h1>
        {/* Clear of the corner tools, which sit at the right of this row. */}
        <div className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-2 pr-[var(--corner,0px)]">
          {locked ? null : (
            <Link href="/shop/orders" className="inline-flex min-h-11 items-center font-display text-ink-soft underline" data-testid="till-back">
              ← {t("createBack")}
            </Link>
          )}
          {kindRow}
        </div>
        <div ref={tillRow} className="mt-3 flex items-start gap-4 lg:gap-6">
          <div className="min-w-0 flex-1" data-testid="till-menu">
            {menuArea}
          </div>
          {/*
            As tall as the screen allows below where it starts, so the total and
            the buttons that place the order are always in sight and in the same
            spot, however long the order and whatever is above (DAN-83).
          */}
          <aside
            className="sticky top-[3.75rem] flex h-[calc(100dvh-5.5rem)] w-80 shrink-0 flex-col lg:w-96"
            style={panelTop === null ? undefined : { height: `calc(100dvh - ${panelTop + 16}px)` }}
            aria-label={t("newOrderBar")}
            data-testid="till-order"
          >
            {sentBlock ?? (
              <>
                <div ref={slipScroll} className="min-h-0 flex-1 overflow-y-auto border border-rule bg-paper-raised px-4 pb-2" data-testid="order-slip">
                  {slipLines}
                  {detailed ? (
                    <div className="mt-4 space-y-3 pb-2" data-testid="order-details">
                      {detailsFields}
                    </div>
                  ) : (
                    extraBlock
                  )}
                </div>
                <div className="shrink-0 border-x border-b border-rule bg-paper-raised px-4 py-3">{slipTotal}</div>
                <div className="shrink-0 pt-3">
                  {mode === "till" ? null : problem}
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
      <div data-create-mode={mode} data-testid="create-order">
        {sentBlock}
      </div>
    );
  }

  return (
    <div data-create-mode={mode} data-testid="create-order">
      {step === "items" ? (
        // One title, not two: the step's own, with the way back to the orders where a step has its way back (DAN-78).
        <StepFrame
          step="items"
          n={place.n}
          total={place.total}
          title={t("newOrderItems")}
          onBack={locked ? undefined : () => router.push("/shop/orders")}
          backLabel={t("createBack")}
          className={mode === "till" ? "max-w-md" : "max-w-3xl"}
        >
          {kindRow}
          <div className="mt-3">{menuArea}</div>
          {/* What is on the order so far, and the way on: always in reach, above the menu bar on a phone. */}
          <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 mt-4 bg-paper md:bottom-3" data-testid="order-bar">
            <Button variant="ink" className="flex min-h-11 w-full items-center justify-between gap-3 px-3" disabled={lines.length === 0} onClick={() => next && go(next)} data-testid="step-next">
              <span>
                {t("newOrderBar")} · ×{count}
              </span>
              <span className="tabular-nums" data-testid="order-bar-total">
                {formatPence(total)}
              </span>
              <span>{t(next === "details" ? "newOrderToDetails" : "newOrderToBill")} →</span>
            </Button>
          </div>
        </StepFrame>
      ) : null}

      {step === "details" ? (
        <StepFrame step="details" n={place.n} total={place.total} title={t("newOrderDetails")} onBack={() => back && go(back)}>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (next) go(next);
            }}
          >
            {detailsFields}
            <Button type="submit" variant="ink" className="min-h-11 w-full" data-testid="step-next">
              {t("newOrderToBill")} →
            </Button>
          </form>
        </StepFrame>
      ) : null}

      {step === "pay" ? (
        <StepFrame step="pay" n={place.n} total={place.total} title={t("newOrderBill")} onBack={() => back && go(back)}>
          {slipBlock}
          {extraBlock}
          {problem}
          {payBlock}
        </StepFrame>
      ) : null}

      {chooser}
    </div>
  );

  /** One fewer or one more of a line; at none, the line goes. */
  function changeQty(key: string, delta: number) {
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

/** The menu to pick from: a search by name or number, the categories, and the dishes. A tap adds one. */
function MenuPicker({ items, lines, onPick, aside, grid = false }: { items: MenuItem[]; lines: Draft[]; onPick: (item: MenuItem) => void; aside?: React.ReactNode; grid?: boolean }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const categories = useMemo(() => [...(shop.snapshot?.categories ?? [])].sort((a, b) => a.sort - b.sort), [shop.snapshot?.categories]);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const shown = useMemo(() => dishesFor(items, categories, categoryId, search), [items, categories, categoryId, search]);
  const searching = search.trim() !== "";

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
          className="min-h-11 w-full min-w-0 flex-1 border border-rule bg-paper-raised px-3 text-base placeholder:text-ink-soft/70"
          data-testid="menu-picker-search"
        />
        {aside}
      </div>
      {categories.length > 1 ? (
        // The strip of categories. On the till screen it wraps, so none is out of sight.
        <div className={`-mx-1 mt-3 flex gap-2 px-1 pb-1 ${grid ? "flex-wrap" : "overflow-x-auto"} ${searching ? "opacity-50" : ""}`} data-testid="menu-picker-categories">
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
            />
          ))}
        </div>
      ) : null}
      {items.length === 0 ? <p className="mt-4 text-ink-soft">{t("menuEmptyCounter")}</p> : shown.length === 0 ? <p className="mt-4 text-ink-soft">{t("createNoDishes")}</p> : null}
      {grid ? (
        // As many tiles to a row as fit, none narrower than a name needs.
        <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2" data-testid="menu-picker-tiles">
          {shown.map((item) => (
            <li key={item.id} className="flex">
              <DishTile item={item} inSlip={lines.filter((line) => line.number === item.number).reduce((sum, line) => sum + line.qty, 0)} onPick={onPick} />
            </li>
          ))}
        </ul>
      ) : (
      <ul className="mt-3 divide-y divide-rule border-y border-rule">
        {shown.map((item) => {
          const inSlip = lines.filter((line) => line.number === item.number).reduce((sum, line) => sum + line.qty, 0);
          return (
            <li key={item.id}>
              <button
                type="button"
                disabled={item.soldOut}
                onClick={() => onPick(item)}
                className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-1 py-2 text-left active:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
                data-testid="menu-picker-dish"
                data-number={item.number}
              >
                <DishPhoto photo={item.photo} size="thumb" className="size-11 shrink-0" />
                <span className="w-10 shrink-0 font-display text-xl text-accent-ink">{item.number}</span>
                <span className="min-w-0 flex-1">
                  <span className="block leading-tight">{primaryName(item.nameEn, item.nameZh, locale)}</span>
                  <span className="font-zh text-sm text-ink-soft">{secondaryName(item.nameEn, item.nameZh, locale)}</span>
                </span>
                {inSlip > 0 ? (
                  <span className="bg-ink px-1.5 py-0.5 font-display text-sm text-paper" aria-label={`${t("createInSlip")} ${inSlip}`}>
                    ×{inSlip}
                  </span>
                ) : null}
                <span className="w-16 shrink-0 text-right font-display">{item.soldOut ? t("menuSoldOut") : formatPence(item.pricePence)}</span>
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
function DishTile({ item, inSlip, onPick }: { item: MenuItem; inSlip: number; onPick: (item: MenuItem) => void }) {
  const { t, locale } = useI18n();
  return (
    <button
      type="button"
      disabled={item.soldOut}
      onClick={() => onPick(item)}
      className={`flex min-h-28 w-full cursor-pointer flex-col gap-1 border bg-paper-raised p-2.5 text-left transition-transform duration-75 active:scale-[0.98] active:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50 ${inSlip > 0 ? "border-ink" : "border-rule"}`}
      data-testid="menu-picker-dish"
      data-number={item.number}
    >
      {/*
        The photo is a thumb beside the number, not a band across the tile:
        more rows fit a screen, and the name keeps the tile's whole width,
        since the name is what staff read (DAN-83).
      */}
      <span className="flex items-start justify-between gap-2">
        <span className="font-display text-xl leading-none text-accent-ink">{item.number}</span>
        <DishPhoto photo={item.photo} size="thumb" className="size-10 shrink-0" />
      </span>
      <span className="line-clamp-2 leading-tight">{primaryName(item.nameEn, item.nameZh, locale)}</span>
      <span className="line-clamp-1 font-zh text-sm text-ink-soft">{secondaryName(item.nameEn, item.nameZh, locale)}</span>
      <span className="mt-auto flex items-baseline justify-between gap-2 pt-1">
        <span className="font-display">{item.soldOut ? t("menuSoldOut") : formatPence(item.pricePence)}</span>
        {inSlip > 0 ? (
          <span className="bg-ink px-1.5 py-0.5 font-display text-sm leading-none text-paper" aria-label={`${t("createInSlip")} ${inSlip}`} data-testid="tile-count">
            ×{inSlip}
          </span>
        ) : null}
      </span>
    </button>
  );
}

function CategoryChip({ pressed, onClick, name, gloss }: { pressed: boolean; onClick: () => void; name: string; gloss: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-11 shrink-0 cursor-pointer border px-3 ${pressed ? "border-ink bg-ink text-paper" : "border-rule text-ink-soft hover:bg-paper-deep"}`}
    >
      <span className="font-display">{name}</span>
      {gloss ? <span className="ml-1.5 font-zh text-sm">{gloss}</span> : null}
    </button>
  );
}

function previewText(item: MenuItem | undefined, locale: string) {
  if (!item) return "";
  const name = primaryName(item.nameEn, item.nameZh, locale);
  const other = secondaryName(item.nameEn, item.nameZh, locale);
  return other ? `${name} · ${other}` : name;
}

/** What staff call a kind of order: a shop that serves tables says Takeaway, any other Collection. */
function kindLabel(kind: "collection" | "delivery" | "eat_in", tables: boolean): CopyKey {
  if (kind === "eat_in") return "fulfilEatIn";
  if (kind === "delivery") return "fulfilDelivery";
  return tables ? "fulfilTakeaway" : "fulfilCollection";
}

function Toggle({ pressed, onClick, label, testId }: { pressed: boolean; onClick: () => void; label: string; testId?: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      data-testid={testId}
      className={`min-h-11 cursor-pointer border px-3 font-display active:scale-[0.97] ${pressed ? "border-ink bg-ink text-paper" : "border-rule text-ink-soft active:bg-paper-deep"}`}
    >
      {label}
    </button>
  );
}

function Field({
  label,
  value,
  onChange,
  inputMode,
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  testId?: string;
}) {
  return (
    <label className="block">
      <span className="font-display text-[0.72rem] tracking-[0.16em] text-ink-soft uppercase">{label}</span>
      <input
        value={value}
        inputMode={inputMode}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full min-h-11 border border-rule bg-paper-raised px-3 text-base"
        data-testid={testId}
      />
    </label>
  );
}

function IconButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="min-h-11 min-w-11 cursor-pointer border border-rule font-display text-lg active:bg-paper-deep">
      {label}
    </button>
  );
}
