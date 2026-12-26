"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { sameAddress } from "@/lib/domain";
import { isDanError } from "@/lib/errors";
import { FLOOR_ROUTE, cardsOf, getFloorPlan, getTableCodes, onFloorPlan, type FloorPlan, type TableCode } from "@/lib/floor";
import { kindOf, tableFeatures } from "@/lib/flows";
import { messageForError, useI18n } from "@/lib/i18n";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { writePersisted } from "@/lib/storage";
import { normalizeOrderingAddress, shopAddressOf, tableCardLink } from "@/lib/tables";
import type { Shop } from "@/lib/types";
import { QrCode, qrModules } from "./qr-code";
import { Button, TextField } from "./ui";

/** Settings, QR codes: the skip-the-queue card and table cards, to print or download. */
export function TablesSettings() {
  return (
    <div>
      {/* Printing from this page is the A4 card sheet. */}
      <style>{"@page { size: A4; margin: 10mm; }"}</style>
      <TableQrCodes />
    </div>
  );
}

/**
 * The shop's QR codes (DAN-89): every shop's "skip the queue" card for its
 * address, for the counter or the window, and for a shop that offers table
 * service a card for each table on the floor plan (DAN-130), with the
 * table's own code: the card opens `<address>/t/<code>`.
 */
function TableQrCodes() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  // Table cards only with table service on: a takeaway or a cafe has none (DAN-143).
  const tableService = tableFeatures(shop.snapshot?.ordering.settings ?? { table: false });
  const kind = kindOf(shop.snapshot?.ordering.shopType, shop.snapshot?.ordering.settings ?? { table: false });
  const tablesHint = !shop.snapshot || tableService ? null : kind === "cafe" ? "qrCafeTables" : kind === "restaurant" ? "qrTablesOff" : null;
  const suggested = shopAddressOf(session);
  const [address, setAddress] = useState(() => shop.persisted.orderingAddress ?? suggested);
  // The floor plan's tables and their codes (DAN-130): the owner's only.
  const [tables, setTables] = useState<{ plan: FloorPlan; codes: TableCode[] } | null>(null);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  useEffect(() => {
    if (!tableService || !cloudUrl || !cloudToken) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const cloud = { url: cloudUrl, token: cloudToken };
        const [plan, codes] = await Promise.all([getFloorPlan(cloud), getTableCodes(cloud)]);
        if (!cancelled) {
          setTables({ plan, codes });
          setTablesError(null);
        }
      } catch (error) {
        if (!cancelled) setTablesError(isDanError(error) && error.code === "demo_read_only" ? "owner" : "failed");
      }
    };
    void tick();
    // A table added on the floor plan, on any device, gets its card here.
    const stop = onFloorPlan(() => void tick());
    return () => {
      cancelled = true;
      stop();
    };
  }, [tableService, cloudUrl, cloudToken]);
  // The shop's main address changed (Settings, Domain): follow it, unless the owner typed their own.
  const [seen, setSeen] = useState(suggested);
  if (seen !== suggested) {
    setSeen(suggested);
    if (sameAddress(address, seen)) setAddress(suggested);
  }

  let addressError: string | null = null;
  let origin = "";
  if (address.trim()) {
    try {
      origin = normalizeOrderingAddress(address);
    } catch (error) {
      // In the owner's language (DAN-300): what is wrong with it, or an address to go by.
      addressError = isDanError(error) && error.code !== "invalid_url" ? messageForError(error.code, t) : t("qrAddressMissing");
    }
  }
  const cards = tableService && tables ? cardsOf(tables.plan, tables.codes) : [];
  const ready = Boolean(origin) && session;

  return (
    // The page is the QR codes' own: its title says what this is.
    <section aria-label={t("qrTitle")}>
      <div className="no-print max-w-list">
        <p className="text-ink-soft">{t("qrShopLede")}</p>
        {tableService ? <p className="mt-1 text-ink-soft">{t("qrLede")}</p> : null}
        <div className="mb-4" />
        <TextField
          name="ordering-address"
          label={t("qrAddress")}
          value={address}
          inputMode="url"
          autoComplete="off"
          placeholder="https://order.dan.partners/yourshop"
          hint={address.trim() ? t("qrAddressHint") : t("qrAddressMissing")}
          error={addressError ?? undefined}
          onChange={(event) => setAddress(event.target.value)}
          onBlur={() => {
            if (origin) {
              setAddress(origin);
              writePersisted({ orderingAddress: origin });
            }
          }}
        />
        {/* A shop without table service is told how to get a card for each table (DAN-211, text 92): a cafe has to become a restaurant first. Not printed. */}
        {tablesHint ? (
          <p className="mt-3 text-ink-soft" data-testid="qr-want-tables" data-kind={kind}>
            {t(tablesHint)}{" "}
            <Link href={settingsRoute("ordering")} className="underline underline-offset-2">
              {t("bookingsOpenOrdering")}
            </Link>
          </p>
        ) : null}
        {tableService && tables && tables.plan.tables.length === 0 ? (
          <p className="mt-3 text-ink-soft" data-testid="qr-no-tables">
            {t("qrNoTables")}{" "}
            <Link href={FLOOR_ROUTE} className="underline underline-offset-2">
              {t("navFloor")}
            </Link>
          </p>
        ) : null}
        {tableService && tablesError ? (
          <p className="mt-3 text-ink-soft" data-testid="qr-tables-error">
            {t(tablesError === "owner" ? "qrOwnerOnly" : "qrTablesFailed")}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant="accent"
            why={!ready && t("whyNoAddress")}
            onClick={() => {
              writePersisted({ orderingAddress: origin });
              window.print();
            }}
          >
            {t("qrPrint")}
          </Button>
          {ready ? (
            <span className="text-ink-soft" data-testid="qr-count">
              {cards.length + 1} {t(cards.length === 0 ? "qrCard" : "qrCards")}
            </span>
          ) : null}
        </div>
      </div>

      {ready ? (
        <div className="qr-sheet mt-6" data-testid="qr-sheet">
          <TableCard shopInfo={session.shop} table={null} link={origin} />
          {cards.map(({ table, code }) => (
            <TableCard key={table.id} shopInfo={session.shop} table={table.name} link={tableCardLink(origin, code)} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/**
 * One card to cut out: a table's, to stand on that table, or with no table
 * the shop's own "skip the queue" card (DAN-89), for the counter or the
 * window. Black on white, whatever the theme.
 */
function TableCard({ shopInfo, table, link }: { shopInfo: Shop; table: string | null; link: string }) {
  const { t } = useI18n();
  const card = useRef<HTMLDivElement>(null);
  return (
    <div ref={card} className="qr-card" data-testid={table === null ? "qr-shop-card" : "qr-card"} data-table={table ?? undefined}>
      <p className="font-display text-lg leading-tight">
        {shopInfo.name} <span className="font-zh">{shopInfo.nameZh}</span>
      </p>
      <p className="mt-1 font-display text-sm tracking-[0.18em] uppercase">{table === null ? SKIP_QUEUE : TABLE}</p>
      {table === null ? (
        <p className="font-display text-2xl leading-tight text-balance">{ORDER_AND_PAY}</p>
      ) : (
        <p className="qr-table font-display leading-none" style={{ "--letters": lettersOf(table) } as React.CSSProperties}>
          {table}
        </p>
      )}
      <QrCode text={link} className="qr-image" label={`${table === null ? SKIP_QUEUE : `${t("table")} ${table}`}: ${link}`} />
      <p className="font-display text-lg leading-tight">
        Scan to order · <span className="inline-block font-zh">掃碼點餐</span>
      </p>
      <p className="qr-link text-[0.7rem] break-all">{link}</p>
      <Button type="button" variant="neutral" className="no-print mt-2" onClick={() => downloadCard(card.current, shopInfo, table, link)}>
        {t("qrDownload")} · {table === null ? t("qrShopCard") : `${t("table")} ${table}`}
      </Button>
    </div>
  );
}

/** How long a table's name is, in letters: a Chinese character takes the room of two. */
const lettersOf = (name: string) => Math.max(1, name.length + (name.match(/\p{Script=Han}/gu)?.length ?? 0));

/** What the cards say, in both languages whichever the dashboard is in: a guest reads them. */
const TABLE = "Table · 枱號";
const SKIP_QUEUE = "Skip the queue · 免排隊";
const ORDER_AND_PAY = "Order and pay on your phone · 手機落單付款";

/** The card as a PNG, for a print shop: drawn on a canvas in the page's own fonts. */
function downloadCard(element: HTMLElement | null, shopInfo: Shop, table: string | null, link: string) {
  if (!element) return;
  const family = getComputedStyle(element.querySelector(".font-display") ?? element).fontFamily;
  const zh = getComputedStyle(element.querySelector(".font-zh") ?? element).fontFamily;
  const width = 1200;
  const height = 1600;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#000";
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.font = `56px ${family}, ${zh}`;
  context.fillText(`${shopInfo.name} ${shopInfo.nameZh}`.trim(), width / 2, 130, width - 120);
  context.font = `40px ${family}, ${zh}`;
  context.fillText((table === null ? SKIP_QUEUE : TABLE).toUpperCase(), width / 2, 220);
  if (table === null) {
    context.font = `64px ${family}, ${zh}`;
    context.fillText(ORDER_AND_PAY, width / 2, 400, width - 120);
  } else {
    context.font = `240px ${family}`;
    context.fillText(table, width / 2, 450, width - 120);
  }
  const rows = qrModules(link);
  const quiet = 4;
  const cell = Math.floor(760 / (rows.length + quiet * 2));
  const side = cell * (rows.length + quiet * 2);
  const left = Math.round((width - side) / 2);
  const top = 520;
  rows.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) context.fillRect(left + (x + quiet) * cell, top + (y + quiet) * cell, cell, cell);
    }),
  );
  context.font = `56px ${family}, ${zh}`;
  context.fillText("Scan to order · 掃碼點餐", width / 2, top + side + 90);
  context.font = `30px ${family}`;
  context.fillText(link, width / 2, top + side + 150, width - 120);
  const anchor = document.createElement("a");
  anchor.download = table === null ? "skip-the-queue.png" : `table-${table}.png`;
  anchor.href = canvas.toDataURL("image/png");
  anchor.click();
}
