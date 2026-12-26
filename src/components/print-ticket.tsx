"use client";

import { Printer, PrinterX } from "lucide-react";
import { useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { formatPence, formatStamp, fulfilmentLabel, orderLabel, paymentLabel, primaryName, secondaryName } from "@/lib/format";
import { copyFor, useI18n } from "@/lib/i18n";
import { allergensOnPaper, askOnPaper } from "@/lib/kept-allergens";
import { billTotals, onPrintingChange, ordersNotPrinted, printedOrder, printingBill, printingOrder, setNotPrinted, setPrintingBill, setPrintingOrder, type TableBill } from "@/lib/printing";
import { useShop } from "@/lib/shop-context";
import { writePersisted } from "@/lib/storage";
import type { Order } from "@/lib/types";
import { IconTurn } from "./icon-turn";
import { buttonClass, IconButton } from "./ui";

/** Takes the last ticket out of the page, if one is still there. */
let clearTicket: (() => void) | null = null;

/**
 * Prints `order` (RK, 2 Dec 2026, DAN-107): its ticket goes into the page,
 * then the browser's own print dialog opens with only the ticket on the
 * paper, for whatever printer this device uses. On most devices the dialog
 * asks once more; a computer set up for kiosk printing prints at once.
 *
 * The ticket stays in the page, hidden, until the device is used again (a
 * tap, a click or a key) or the next ticket replaces it. Not on the browser's
 * "printed" event: a tablet can fire that while its print sheet is still
 * open, and changing the printer there would then lay out a page without it.
 */
export function printOrder(order: Order) {
  setNotPrinted(order.id, false);
  printThrough(() => setPrintingOrder(order), () => setPrintingOrder(null));
}

/** How long the browser has to say that its print box opened. */
const PRINT_BOX_MS = 1500;

/**
 * Prints the ticket of an order this device has just accepted (DAN-211,
 * text 38). The press was a while ago by the time the cloud answers, and a
 * tablet may then not open its print box, without saying so. The browser
 * says "beforeprint" when it does open: without it the ticket on the board
 * says "Not printed", and a press there prints it. Not for an order that
 * was cancelled meanwhile.
 */
export function printAccepted(order: Order) {
  if (typeof window === "undefined" || order.status === "cancelled") return;
  let opened = false;
  const heard = () => {
    opened = true;
  };
  window.addEventListener("beforeprint", heard, { once: true });
  printOrder(order);
  window.setTimeout(() => {
    window.removeEventListener("beforeprint", heard);
    if (!opened) setNotPrinted(order.id, true);
  }, PRINT_BOX_MS);
}

/** On an order's ticket on the board, while its ticket did not print on this device: a press prints it. */
export function NotPrinted({ order }: { order: Order }) {
  const { t } = useI18n();
  const waiting = useSyncExternalStore(onPrintingChange, ordersNotPrinted, ordersNotPrinted);
  if (!waiting.includes(order.id)) return null;
  return (
    <button type="button" className="mt-2 notice-bad w-full min-h-11 text-left type-hint font-medium" onClick={() => printOrder(order)} data-testid="order-not-printed">
      {t("printNotPrinted")}
    </button>
  );
}

/** Prints a table's bill on this device (DAN-81), as `printOrder` prints an order. */
export function printBill(bill: TableBill) {
  printThrough(() => setPrintingBill(bill), () => setPrintingBill(null));
}

function printThrough(show: () => void, clear: () => void) {
  if (typeof window === "undefined") return;
  clearTicket?.();
  const root = document.documentElement;
  const done = () => {
    window.removeEventListener("pointerdown", done, true);
    window.removeEventListener("keydown", done, true);
    root.classList.remove("printing-ticket");
    clear();
    if (clearTicket === done) clearTicket = null;
  };
  clearTicket = done;
  // Printing never stands in the way of the order itself: a failure here only means no ticket.
  try {
    flushSync(show);
    root.classList.add("printing-ticket");
    window.print();
  } catch {
    done();
    return;
  }
  window.addEventListener("pointerdown", done, true);
  window.addEventListener("keydown", done, true);
}

/** Holds the ticket being printed. Use it once, beside the shop's pages: it shows nothing on screen. */
export function PrintHost() {
  const order = useSyncExternalStore(onPrintingChange, printingOrder, () => null);
  const bill = useSyncExternalStore(onPrintingChange, printingBill, () => null);
  if (!order && !bill) return null;
  return createPortal(
    <div id="print-ticket" data-testid="print-ticket" data-order={order?.id} data-bill={bill?.table}>
      {/* Only while a ticket prints: narrow margins, on whatever paper the printer has. */}
      <style>{"@page { margin: 3mm; }"}</style>
      {order ? <TicketSlip order={order} /> : bill ? <BillSlip bill={bill} /> : null}
    </div>,
    document.body,
  );
}

/** A table's bill as it prints (DAN-81): each open order with its lines, then the total, what was paid and what is to pay. */
function BillSlip({ bill }: { bill: TableBill }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const info = shop.snapshot?.shop;
  const name = (en: string, zh: string) => primaryName(en, zh, locale);
  const other = (en: string, zh: string) => secondaryName(en, zh, locale);
  const totals = billTotals(bill);
  return (
    <article className="ticket">
      {info?.name || info?.nameZh ? (
        <header className="ticket-head">
          <p className="ticket-shop">{info.name || info.nameZh}</p>
          {info.name && info.nameZh ? <p>{info.nameZh}</p> : null}
        </header>
      ) : null}
      <p className="ticket-row ticket-big">
        <span>{t("floorBill")}</span>
        <span className="ticket-end" data-testid="ticket-table">
          {t("table")} {bill.table}
        </span>
      </p>
      <p className="ticket-row">
        <span>{formatStamp(new Date())}</span>
      </p>
      {bill.orders.map((order) => {
        const printed = printedOrder(order);
        return (
          <section key={order.id} data-testid="ticket-order" data-order={order.id}>
            <hr />
            <p className="ticket-row">
              <span className="font-semibold">{orderLabel(order.number, t("numberWaiting"))}</span>
              <span className="ticket-end">{formatStamp(new Date(order.createdAt))}</span>
            </p>
            <ul className="ticket-lines">
              {printed.lines.map((line) => (
                <li key={line.key} className="ticket-line" data-testid="ticket-line">
                  <span className="ticket-num">{line.number}</span>
                  <span>
                    {name(line.nameEn, line.nameZh)}
                    {other(line.nameEn, line.nameZh) ? <span className="ticket-other"> {other(line.nameEn, line.nameZh)}</span> : null}
                  </span>
                  <span className="ticket-qty">×{line.qty}</span>
                  <span className="ticket-end">{formatPence(line.totalPence)}</span>
                </li>
              ))}
            </ul>
            {printed.charges.map((charge) => (
              <p key={charge.id} className="ticket-row">
                <span>
                  {name(charge.nameEn, charge.nameZh)}
                  {charge.rate ? ` ${charge.rate}` : ""}
                </span>
                <span className="ticket-end">{charge.amount}</span>
              </p>
            ))}
            <p className="ticket-row">
              <span>{t("floorSubtotal")}</span>
              <span className="ticket-end">{formatPence(order.totalPence)}</span>
            </p>
          </section>
        );
      })}
      <hr />
      <p className="ticket-row ticket-total">
        <span>{t("tillTotal")}</span>
        <span className="ticket-end" data-testid="ticket-total">
          {formatPence(totals.totalPence)}
        </span>
      </p>
      {totals.paidPence > 0 ? (
        <p className="ticket-row" data-testid="ticket-bill-paid">
          <span>{t("floorPaid")}</span>
          <span className="ticket-end">{formatPence(totals.paidPence)}</span>
        </p>
      ) : null}
      <p className="ticket-row ticket-total" data-testid="ticket-to-pay">
        <span>{t("floorToPay")}</span>
        <span className="ticket-end">{formatPence(totals.toPayPence)}</span>
      </p>
    </article>
  );
}

/** The order as it prints: with prices, for the kitchen and the counter alike. */
function TicketSlip({ order }: { order: Order }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const info = shop.snapshot?.shop;
  const printed = printedOrder(order);
  const payment = paymentLabel(order, t);
  const name = (en: string, zh: string) => primaryName(en, zh, locale);
  const other = (en: string, zh: string) => secondaryName(en, zh, locale);

  return (
    <article className="ticket">
      {info?.name || info?.nameZh ? (
        <header className="ticket-head">
          <p className="ticket-shop">{info.name || info.nameZh}</p>
          {info.name && info.nameZh ? <p>{info.nameZh}</p> : null}
        </header>
      ) : null}
      {/* A cancelled order prints for the shop's records: both languages, so nobody makes it. */}
      {printed.cancelled ? (
        <p className="ticket-cancelled" data-testid="ticket-cancelled">
          {copyFor("en", "statusCancelled")} · {copyFor("zh-Hant", "statusCancelled")}
        </p>
      ) : null}
      <p className="ticket-row ticket-big">
        <span data-testid="ticket-number">{orderLabel(order.number, t("numberWaiting"))}</span>
        <span className="ticket-end" data-testid="ticket-fulfilment">
          {fulfilmentLabel(order, t)}
        </span>
      </p>
      {/* Something on it is only for people aged 18 or over (DAN-296): both languages, for whoever hands it over. */}
      {order.ageCheck && !printed.cancelled ? (
        <p className="ticket-age" data-testid="ticket-age">
          {copyFor("en", "ageCheck")} · {copyFor("zh-Hant", "ageCheck")}
        </p>
      ) : null}
      <p className="ticket-row">
        <span>{formatStamp(new Date(order.createdAt))}</span>
        <span className="ticket-end">{t(order.source === "online" ? "sourceOnline" : order.source === "phone" ? "sourcePhone" : "sourceCounter")}</span>
      </p>
      {order.customerName ? (
        <p className="ticket-name" data-testid="ticket-name">
          {order.customerName}
        </p>
      ) : null}
      {printed.address ? <p data-testid="ticket-address">{printed.address}</p> : null}
      {printed.phone ? <p data-testid="ticket-phone">{printed.phone}</p> : null}
      <hr />
      <ul className="ticket-lines">
        {printed.lines.map((line) => (
          <li key={line.key} className="ticket-line" data-testid="ticket-line">
            <span className="ticket-num">{line.number}</span>
            <span>
              {name(line.nameEn, line.nameZh)}
              {other(line.nameEn, line.nameZh) ? <span className="ticket-other"> {other(line.nameEn, line.nameZh)}</span> : null}
            </span>
            <span className="ticket-qty">×{line.qty}</span>
            <span className="ticket-end">{formatPence(line.totalPence)}</span>
            {line.parts.map((part, index) => (
              <span key={`p${index}`} className="ticket-sub">
                · {part.qty > 1 ? `${part.qty}× ` : ""}
                {name(part.nameEn, part.nameZh)}
              </span>
            ))}
            {line.details.map((detail, index) => (
              <span key={`d${index}`} className="ticket-sub">
                {detail.addon ? "+ " : "· "}
                {name(detail.nameEn, detail.nameZh)}
              </span>
            ))}
            {/* The allergens the order kept for it (DAN-308): the ticket goes with the food. */}
            {allergensOnPaper(line, locale).map((row) => (
              <span key={row} className={`ticket-sub ${line.allergens?.notGivenFor.length ? "ticket-note" : ""}`} data-testid="ticket-allergens">
                {row}
              </span>
            ))}
          </li>
        ))}
      </ul>
      {order.notes ? (
        <>
          <hr />
          <p className="ticket-note" data-testid="ticket-note">
            {t("editNote")}: {order.notes}
          </p>
        </>
      ) : null}
      <hr />
      {printed.charges.map((charge) => (
        <p key={charge.id} className="ticket-row">
          <span>
            {name(charge.nameEn, charge.nameZh)}
            {charge.rate ? ` ${charge.rate}` : ""}
          </span>
          <span className="ticket-end">{charge.amount}</span>
        </p>
      ))}
      {printed.deliveryFeePence ? (
        <p className="ticket-row">
          <span>{t("printDeliveryFee")}</span>
          <span className="ticket-end">{formatPence(printed.deliveryFeePence)}</span>
        </p>
      ) : null}
      <p className="ticket-row ticket-total">
        <span>{t("tillTotal")}</span>
        <span className="ticket-end" data-testid="ticket-total">
          {formatPence(printed.totalPence)}
        </span>
      </p>
      {printed.paid === null ? null : (
        <p className="ticket-paid" data-testid="ticket-paid" data-paid={printed.paid ? "true" : "false"}>
          {printed.paid ? payment?.text : printed.cashOnDelivery ? `${t("newOrderNotPaid")} · ${t("paymentCashOnDelivery")}` : t("newOrderNotPaid")}
        </p>
      )}
      {/* Whom to ask of what is not given, once. Nobody eats a cancelled order. */}
      {(printed.cancelled ? [] : askOnPaper(printed.lines, { table: order.fulfilment === "eat_in", phone: info?.phone ?? "" }, locale)).map((row) => (
        <p key={row} className="ticket-note" data-testid="ticket-ask">
          {row}
        </p>
      ))}
    </article>
  );
}

/** Print, on an order's own page (RK, 20 Dec 2026, DAN-172: no longer on its ticket). */
export function PrintButton({ order, className = "" }: { order: Order; className?: string }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className={`${buttonClass("neutral")} ${className}`}
      onClick={() => printOrder(order)}
      data-testid="order-print"
    >
      <Printer className="size-4 shrink-0" aria-hidden />
      {t("print")}
    </button>
  );
}

/**
 * This device prints the orders accepted on it, or stops: beside the
 * new-order sound's mute on the Orders page, and like it, kept on the device.
 */
export function PrintOnAcceptToggle({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const shop = useShop();
  const on = shop.persisted.printOnAccept;
  return (
    <IconButton
      label={t(on ? "printOnAcceptTurnOff" : "printOnAcceptTurnOn")}
      aria-pressed={on}
      className={`shrink-0 ${className}`}
      onClick={() => writePersisted({ printOnAccept: !on })}
      data-testid="print-on-accept"
      data-on={on ? "true" : "false"}
    >
      <IconTurn on={!on} from={<Printer className="size-5" />} to={<PrinterX className="size-5" />} />
    </IconButton>
  );
}
