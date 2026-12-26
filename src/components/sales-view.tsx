"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";
import { columnName, DEFAULT_BOARD, type Board, type ColumnRole } from "@/lib/board";
import type { Link } from "@/lib/cloud-light";
import { useCountUp, useRise } from "@/lib/count-up";
import { formatChange, formatClock, formatCount, formatDay, formatDayRange, formatHour, formatPence, formatPercent, primaryName, secondaryName } from "@/lib/format";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { againstLastWeek, dayIndex, PAYMENT_SHARES, percentages, periodAfter, periodWindow, ringArcs, SALES_PERIODS, STATUS_SHARES, type LiveSales, type PaymentShare, type SalesPeriod, type StatusShare, type TakingsBar } from "@/lib/sales";
import { useShop } from "@/lib/shop-context";
import type { SalesLastWeek, SalesRange } from "@/lib/types";
import { useLastWeek, useLiveSales } from "@/lib/use-live-sales";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { CouldNotLoad } from "./could-not-load";
import { OtherName, PageTitle, Segment, Segmented } from "./ui";
import { useVisitor } from "./visitor-view";

type T = (key: CopyKey) => string;

/** How a chart's parts travel to their new size: the board's travel curve. */
const GROW = "duration-700 ease-travel motion-reduce:transition-none";

/**
 * A chart's part is drawn once from nothing (DAN-304): a bar from the baseline, a ring's share from its
 * place. False for its first frame only. After that every change moves it from where it is. With reduced
 * motion nothing travels, so it is simply there.
 */
function useDrawn(): boolean {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return drawn;
}

/** How far apart the bars set off the first time, in reading order, and the longest any of them waits. */
const STAGGER_MS = 40;
const STAGGER_MOST_MS = 240;

/**
 * One bar of the takings. It grows from the baseline once, in its turn, and afterwards only moves from the
 * height it has (DAN-304): a change of range or of day never starts it from nothing again.
 */
function Bar({ height, tone, index }: { height: number; tone: string; index: number }) {
  const drawn = useDrawn();
  // Its turn in the first wave is kept only for that wave: a later change starts at once.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), STAGGER_MOST_MS + 700);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <span
      aria-hidden
      className={`block min-h-1 w-full rounded-[0.375rem] transition-[height,background-color] ${GROW} ${tone}`}
      style={{ height: `${drawn ? height : 0}%`, transitionDelay: settled ? undefined : `${Math.min(index * STAGGER_MS, STAGGER_MOST_MS)}ms` }}
    />
  );
}

export function SalesView() {
  const { t, locale } = useI18n();
  const shop = useShop();
  // What is chosen, and when that was last right: when the day changes on an open page it stays on what it showed (DAN-211, text 58).
  const [choice, setChoice] = useState<{ period: SalesPeriod; since: Date }>(() => ({ period: "today", since: new Date() }));
  const { period } = choice;
  const { sales, failed, error, again, updatedAt, now } = useLiveSales(period);
  useEffect(() => {
    const timer = window.setTimeout(() => setChoice((before) => ({ period: periodAfter(before.period, before.since, now), since: now })), 0);
    return () => window.clearTimeout(timer);
  }, [now]);
  const { range, past } = periodWindow(period, now);
  const compared = useLastWeek(range);
  // A day or a week that has ended is compared with nothing: the cloud knows last week's figures only up to now.
  const lastWeek = past ? PAST : compared;
  const choose = (next: SalesPeriod) => setChoice({ period: next, since: new Date() });
  const board = shop.snapshot?.board ?? DEFAULT_BOARD;

  // The page answers in the order an owner asks (DAN-224): what the shop took and whether that is up or down,
  // the busiest hour, what sold, then the detail. It takes the whole of the content's width (RK, 20 Dec 2026,
  // DAN-174), as a main column and a rail (RK, 21 Dec 2026, DAN-185), like the Menu page: the rail is Best
  // sellers, at the top beside the figures where the page itself has 56rem to give the two, whatever the side
  // menu is doing. Below that it is one column, and Best sellers comes between the figures and the detail.
  const placed = sales && sales.placed > 0 ? sales : null;
  const sellers = placed && placed.summary.topItems.length > 0 ? placed.summary.topItems : null;
  return (
    <div className="@container" data-testid="sales-page">
      <PageTitle title={t("salesTitle")} gloss={locale === "zh-Hant" ? "Sales" : "營業"} />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {/* Four choices: on a phone, and where the largest words leave no room for a row, two rows of two, each as tall as any control, so all stay in reach at 320 pixels. */}
        <Segmented label={t("salesTitle")} className="max-sm:grid max-sm:w-full max-sm:grid-cols-2 @max-[26rem]:grid @max-[26rem]:w-full @max-[26rem]:grid-cols-2">
          {SALES_PERIODS.map((each) => (
            <Segment key={each} pressed={period === each} className="min-w-20 max-sm:px-2" onClick={() => choose(each)} data-testid={`sales-period-${each}`}>
              {t(PERIOD_WORDS[each])}
            </Segment>
          ))}
        </Segmented>
        <LiveLight link={shop.cloud} updatedAt={updatedAt} t={t} />
      </div>
      {failed ? <CouldNotLoad className="mt-4" message={cloudMessage(error, t)} again={again} testId="sales-load-failed" /> : null}
      {!sales && !failed ? <p className="mt-5 text-ink-soft">{t("salesLoading")}</p> : null}
      {sales ? (
        <div className={`mt-5 grid gap-4 ${sellers ? "@4xl:grid-cols-[minmax(0,1fr)_22rem] @4xl:grid-rows-[auto_1fr] @4xl:items-start @6xl:grid-cols-[minmax(0,1fr)_26rem]" : ""}`}>
          <div className="@container/main min-w-0" data-testid="sales-lead">
            <Figures sales={sales} range={range} scope={period} lastWeek={lastWeek} t={t} />
          </div>
          {sellers ? (
            <aside aria-label={t("salesTop")} className="min-w-0 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1" data-testid="sales-rail">
              <BestSellers items={sellers} locale={locale} t={t} />
            </aside>
          ) : null}
          {placed ? (
            <div className="@container/main min-w-0" data-testid="sales-main">
              <Detail sales={placed} range={range} board={board} t={t} locale={locale} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The figures an owner opens the page for (DAN-224): the takings with last week's beside them, across the
 * column, then the orders, the average bill and the busiest hour. With no order yet there is only the first,
 * which says so and what last week had by now.
 */
function Figures({ sales, range, scope, lastWeek, t }: { sales: LiveSales; range: SalesRange; scope: SalesPeriod; lastWeek: LastWeek; t: T }) {
  const { summary, busiest } = sales;
  const weekday = busiest ? t("salesWeekdays").split(" ")[dayIndex(busiest.day)] : "";
  const hour = busiest ? formatHour(busiest.hour) : "";
  return (
    // Three cards in a row where the column has room for them, whatever the menu and the reading size take (DAN-190); with less, two and the busiest hour under them; on a phone with the words enlarged, one under another.
    <dl className={`grid gap-4 @min-[18.25rem]/main:grid-cols-2 ${busiest ? "@min-[36rem]/main:grid-cols-3" : ""}`} data-testid="sales-figures">
      <LiveStat big label={t("salesTakings")} value={summary.totalPence} show={formatPence} showRise={formatChange} scope={scope} testId="sales-takings">
        <Answer key={scope} sales={sales} range={range} lastWeek={lastWeek} t={t} />
      </LiveStat>
      {sales.placed > 0 ? (
        <>
          <LiveStat label={t("salesOrders")} value={summary.orderCount} show={formatCount} scope={scope} note={`${formatCount(summary.openCount)}\u00a0${t("salesOpen")}`} />
          <LiveStat label={t("salesAverage")} value={summary.averagePence} show={formatPence} scope={scope} rises={false} />
        </>
      ) : null}
      {busiest ? (
        <div className="card p-card @min-[18.25rem]/main:col-span-2 @min-[36rem]/main:col-span-1" data-testid="sales-busiest">
          <dt className="type-label text-ink-soft">{t("salesBusiest")}</dt>
          <dd className="mt-2 type-number">
            <Roll>{range === "today" ? hour : `${weekday} ${hour}`}</Roll>
          </dd>
          <dd className="mt-1 type-hint text-ink-soft tabular-nums">
            {busiest.orders === 1 ? t("floorOneOrder") : t("floorOrders").replace("{n}", formatCount(busiest.orders))} · {formatPence(busiest.pence)}
          </dd>
        </div>
      ) : null}
    </dl>
  );
}

/** A day or a week that has ended (DAN-211, text 58): nothing to compare it with. */
const PAST = "past" as const;

/** What last week had taken by now: null when the shop had taken no order by then, undefined while it is not known. */
type LastWeek = SalesLastWeek | null | undefined | typeof PAST;

const PERIOD_WORDS: Record<SalesPeriod, CopyKey> = { today: "salesToday", yesterday: "salesYesterday", week: "salesWeek", last_week: "salesWeekBefore" };

/**
 * Up or down on last week, beside the takings (DAN-224): the same day last week up to this time of the day,
 * or last week up to this moment. The words say which way, so nothing rests on the colour: green for a rise,
 * quiet ink for a fall. A first week, and a week that had no order by now, say so rather than a rise from
 * nothing. While the cloud is asked, its place is kept, so the page does not jump when it answers.
 */
function Answer({ sales, range, lastWeek, t }: { sales: LiveSales; range: SalesRange; lastWeek: LastWeek; t: T }) {
  const visitor = useVisitor();
  const { totalPence } = sales.summary;
  const when = range === "today" ? t("salesLastDays").split(",")[sales.weekday - 1] : t("salesLastWeek");
  const say = (key: CopyKey, amount = 0) => t(key).replace("{amount}", formatPence(amount)).replace("{when}", when);
  const quiet = "type-hint text-ink-soft";
  const head = "flex items-center gap-2 type-sub";
  if (lastWeek === PAST) return sales.placed === 0 ? <p className={head}>{t(range === "today" ? "salesNoneThatDay" : "salesNoneThatWeek")}</p> : null;
  const none = sales.placed === 0 ? t(range === "today" ? "salesNoneToday" : "salesNoneWeek") : null;
  const against = lastWeek === undefined ? null : againstLastWeek(totalPence, lastWeek);
  if (visitor) return none ? <p className={head}>{none}</p> : <p className={quiet}>{t("salesCompareDemo")}</p>;
  if (none) {
    return (
      <>
        <p className={head}>{none}</p>
        {against?.kind === "none_then" ? <p className={quiet}>{say("salesNoneByThen")}</p> : null}
        {against && "thenPence" in against ? <p className={quiet}>{say("salesByThen", against.thenPence)}</p> : null}
      </>
    );
  }
  if (!against) return null;
  if (against.kind === "first_week") return <p className={quiet}>{t("salesFirstWeek")}</p>;
  if (against.kind === "none_then") return <p className={quiet}>{say("salesNoneByThen")}</p>;
  return (
    <>
      <p className={head}>
        {against.kind === "same" ? (
          say("salesSame")
        ) : (
          <>
            <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full ${against.kind === "up" ? "bg-ok-soft text-ok-ink" : "bg-tint-2 text-ink-soft"}`}>
              {against.kind === "up" ? <ArrowUp className="size-4" strokeWidth={2.5} /> : <ArrowDown className="size-4" strokeWidth={2.5} />}
            </span>
            <span>
              <Roll>{say(against.kind === "up" ? "salesUp" : "salesDown", against.byPence)}</Roll>
            </span>
          </>
        )}
      </p>
      <p className={`${quiet} tabular-nums`}>{say("salesByThen", against.thenPence)}</p>
    </>
  );
}

/** The detail under the answers: the takings over the range, where the orders stand, how they were paid and how they went out. */
function Detail({ sales, range, board, t, locale }: { sales: LiveSales; range: SalesRange; board: Board; t: T; locale: string }) {
  const { summary } = sales;
  return (
    <div className="flex flex-col gap-4">
      <TakingsChart bars={sales.bars} range={range} t={t} locale={locale} />
      {/* The rings are side by side where the main column itself has room for two, and one under the other below that. */}
      <div className="grid gap-4 @[54rem]/main:grid-cols-2">
        <PaymentPie totals={sales.payment} takings={summary.totalPence} t={t} />
        <StatusPie counts={sales.status} total={sales.placed} board={board} t={t} locale={locale} />
        <section className="card p-card @[54rem]/main:col-span-2" data-testid="sales-split">
          <h2 className="type-section">{t("salesSplit")}</h2>
          {/* Quiet shares of one neutral family (DAN-113): the accent is kept for what needs a look. */}
          <div className="mt-3 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-tint-1" aria-hidden>
            {[
              { tone: "bg-ink-soft", count: summary.collectionCount },
              { tone: "bg-tint-5", count: summary.deliveryCount },
              { tone: "bg-tint-3", count: summary.eatInCount },
            ]
              .filter((share) => share.count > 0)
              .map((share) => (
                <span
                  key={share.tone}
                  className={`${share.tone} transition-[flex-basis] ${GROW}`}
                  style={{ flex: `0 1 ${summary.orderCount ? (share.count / summary.orderCount) * 100 : 0}%` }}
                />
              ))}
          </div>
          <p className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm tabular-nums">
            <Share tone="bg-ink-soft" label={t("fulfilCollection")} count={summary.collectionCount} />
            <Share tone="bg-tint-5" label={t("fulfilDelivery")} count={summary.deliveryCount} />
            <Share tone="bg-tint-3" label={t("fulfilEatIn")} count={summary.eatInCount} />
          </p>
        </section>
      </div>
    </div>
  );
}

/** Best sellers, the rail (DAN-185): the items sold most in the range, each with how many and what they took. */
function BestSellers({ items, locale, t }: { items: LiveSales["summary"]["topItems"]; locale: string; t: T }) {
  const maxQty = items[0]?.qty ?? 1;
  return (
    <section className="card p-card" data-testid="sales-top">
      <h2 className="type-section">{t("salesTop")}</h2>
      <ol className="mt-1 divide-y divide-rule-faint">
        {items.map((item) => (
          <li key={item.number} className="py-3 last:pb-0">
            <div className="flex items-baseline gap-3">
              <span className="w-10 font-display text-accent-ink tabular-nums">{item.number}</span>
              <span className="min-w-0 flex-1">
                {primaryName(item.nameEn, item.nameZh, locale)}
                <OtherName>{secondaryName(item.nameEn, item.nameZh, locale)}</OtherName>
              </span>
              <span className="font-display tabular-nums">
                ×<Roll>{formatCount(item.qty)}</Roll>
              </span>
            </div>
            <div className="mt-2 ml-[3.25rem]">
              <div className={`h-1.5 rounded-full bg-tint-5 transition-[width] ${GROW}`} style={{ width: `${Math.max(8, (item.qty / maxQty) * 100)}%` }} />
            </div>
            <p className="mt-1 ml-[3.25rem] type-hint text-ink-soft tabular-nums">{formatPence(item.totalPence)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const LIGHT: Record<Link, string> = {
  checking: "bg-warn",
  connected: "bg-ok",
  reconnecting: "bg-warn",
  offline: "bg-bad",
};

/**
 * Whether the figures are live: the shop's live channel to the Dan cloud,
 * the same light as the corner's, with when they last changed. While it is
 * down they hold still, and say so.
 */
function LiveLight({ link, updatedAt, t }: { link: Link; updatedAt: Date | null; t: T }) {
  const live = link === "connected";
  const words = live ? t("salesLive") : link === "offline" ? t("salesLivePaused") : t(link === "checking" ? "statusConnecting" : "statusReconnecting");
  return (
    <p role="status" data-testid="sales-live" data-live={live ? "true" : "false"} title={t("salesLiveNote")} className="inline-flex min-h-8 items-center gap-2 rounded-small bg-tint-2 px-3 text-sm">
      <span aria-hidden className="relative inline-flex size-2.5 shrink-0">
        {live ? <span className="sales-live-ring absolute inset-0 rounded-full bg-ok" /> : null}
        <span className={`relative inline-block size-2.5 rounded-full ${LIGHT[link]}`} />
      </span>
      <span className="type-tag text-ink">{words}</span>
      {live && updatedAt ? (
        <span className="text-ink-soft tabular-nums">
          {/* The word and its time never part at a line's end (DAN-304). */}
          {`${t("salesLiveUpdated")}\u00a0${formatClock(updatedAt)}`}
        </span>
      ) : null}
      <span className="sr-only">{t("salesLiveNote")}</span>
    </p>
  );
}

/**
 * One figure, counting to each new value. One that goes up glows for a
 * moment and says by how much. Only the takings is big (DAN-113): across the
 * column, with what it means beside it where there is room (DAN-224).
 */
function LiveStat({
  label,
  value,
  show,
  showRise = (delta) => `+${show(delta)}`,
  scope,
  note,
  big = false,
  rises = true,
  testId,
  children,
}: {
  label: string;
  value: number;
  show: (value: number) => string;
  /** How a rise is written, with its sign. Left out, a plus before the figure. */
  showRise?: (delta: number) => string;
  scope: string;
  note?: string;
  big?: boolean;
  rises?: boolean;
  testId?: string;
  children?: React.ReactNode;
}) {
  const shown = useCountUp(value);
  const rise = useRise(value, scope);
  const glowing = rises && rise !== null;
  return (
    <div
      className={`relative overflow-hidden card p-card ${big ? "col-span-full @min-[36rem]/main:grid @min-[36rem]/main:grid-cols-[auto_minmax(0,1fr)] @min-[36rem]/main:gap-x-8" : ""}`}
      data-rising={glowing ? "true" : undefined}
    >
      {/* The glow and the "+" note sit in the label, placed against the whole card. */}
      <dt className="type-label text-ink-soft">
        {glowing ? (
          <span key={rise.id} aria-hidden className="sales-glow pointer-events-none absolute inset-0 bg-ok-soft" />
        ) : null}
        <span className="relative">{label}</span>
        {glowing ? (
          <span key={`+${rise.id}`} aria-hidden className="sales-delta absolute top-5 right-5 text-sm leading-5 font-medium text-ok-ink tabular-nums">
            {showRise(rise.delta)}
          </span>
        ) : null}
      </dt>
      <dd className={`relative mt-2 ${big ? "type-figure" : "type-number"}`} data-testid={testId}>
        {show(shown)}
      </dd>
      {note ? <dd className="relative mt-1 type-hint text-ink-soft tabular-nums">{note}</dd> : null}
      {children ? <dd className="relative mt-3 min-h-[3.125rem] space-y-1 @min-[36rem]/main:col-start-2 @min-[36rem]/main:row-span-2 @min-[36rem]/main:row-start-1 @min-[36rem]/main:mt-0 @min-[36rem]/main:self-end">{children}</dd> : null}
    </div>
  );
}

/**
 * The takings over the range: today hour by hour, or the week day by day. One
 * bar is in the accent and has its figure read out above: now, until another
 * is pointed at, touched or reached with the arrow keys (DAN-191). The chart
 * is one control, so a finger need not find a narrow bar.
 */
function TakingsChart({ bars, range, t, locale }: { bars: TakingsBar[]; range: SalesRange; t: T; locale: string }) {
  const top = Math.max(1, ...bars.map((bar) => bar.pence));
  const weekdays = t("salesWeekdays").split(" ");
  const title = t(range === "today" ? "salesByHour" : "salesByDay");
  const labelOf = (bar: TakingsBar, index: number) => (range === "today" ? bar.key.padStart(2, "0") : weekdays[index] ?? bar.key);
  // Which year is this one is today's bar's to say: the week's days are of the shop's calendar, not the reader's.
  const today = new Date(`${bars.find((bar) => bar.current)?.key ?? bars[bars.length - 1]?.key}T12:00:00Z`);
  const dayOf = (bar: TakingsBar) => formatDay(new Date(`${bar.key}T12:00:00Z`), locale, today);
  const spokenOf = (bar: TakingsBar, index: number) => (range === "today" ? formatHour(Number(bar.key)) : `${weekdays[index] ?? ""}\u00a0${dayOf(bar)}`.trim());
  // The week's days, said once under the title (DAN-304): "21–27 Dec".
  const span = range === "week" && bars.length > 1 ? formatDayRange(new Date(`${bars[0].key}T12:00:00Z`), new Date(`${bars[bars.length - 1].key}T12:00:00Z`), locale, today) : null;
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = bars.findIndex((bar) => bar.key === picked);
  const at = chosen >= 0 ? chosen : Math.max(0, bars.findIndex((bar) => bar.current));
  const pick = (index: number) => {
    if (bars[index] && !bars[index].ahead) setPicked(bars[index].key);
  };
  const pickUnder = (event: React.PointerEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    pick(Math.min(bars.length - 1, Math.max(0, Math.floor(((event.clientX - left) / width) * bars.length))));
  };
  const read = bars[at] ? { when: spokenOf(bars[at], at), takings: formatPence(bars[at].pence) } : null;
  return (
    <section className="card p-card" data-testid="sales-chart">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="type-section">{title}</h2>
          {span ? (
            <p className="type-hint text-ink-soft tabular-nums" data-testid="sales-chart-span">
              {span}
            </p>
          ) : null}
        </div>
        {read ? (
          <p className="text-right" aria-hidden data-testid="sales-chart-read">
            <span className="block type-amount">
              <Roll>{read.takings}</Roll>
            </span>
            <span className="block type-hint text-ink-soft tabular-nums">{read.when}</span>
          </p>
        ) : null}
      </div>
      <div className="relative mt-4">
        <ol aria-label={title} className="flex h-40 items-stretch gap-1 sm:gap-2">
          {bars.map((bar, index) => (
            // A bar is its place in the row, not its hour or its day: on a change of range it moves from the height it had.
            <li key={index} className="grid min-w-0 flex-1 grid-rows-[1fr_auto] justify-items-center gap-2" data-current={bar.current ? "true" : undefined} data-read={index === at ? "true" : undefined}>
              <span className="flex w-full max-w-6 items-end">
                {/* An hour with nothing taken keeps a low mark, so the row of hours reads as one. */}
                <Bar index={index} height={bar.pence > 0 ? Math.max(5, (bar.pence / top) * 100) : 0} tone={index === at ? "bg-accent" : bar.pence > 0 ? "bg-ink-soft/45" : "bg-tint-3"} />
              </span>
              {/* A label that changes (an hour to a day) fades in where the old one stood; one that stays is not drawn again. */}
              <span key={labelOf(bar, index)} aria-hidden className={`sales-label text-[0.6875rem] leading-4 tabular-nums sm:text-xs ${index === at ? "font-semibold text-ink" : "text-ink-soft"}`}>
                {labelOf(bar, index)}
              </span>
              <span className="sr-only">{`${spokenOf(bar, index)}: ${formatPence(bar.pence)}, ${formatCount(bar.orders)} ${t("salesStatusCentre")}`}</span>
            </li>
          ))}
        </ol>
        {read ? (
          <div
            role="slider"
            tabIndex={0}
            aria-label={title}
            aria-valuemin={0}
            aria-valuemax={bars.length - 1}
            aria-valuenow={at}
            aria-valuetext={`${read.when}: ${read.takings}`}
            className="absolute -inset-1 cursor-pointer touch-pan-y rounded-small"
            onPointerDown={pickUnder}
            onPointerMove={pickUnder}
            // A mouse that leaves gives the figure back to now; a finger that lifts leaves its bar chosen.
            onPointerLeave={(event) => (event.pointerType === "mouse" ? setPicked(null) : undefined)}
            onKeyDown={(event) => {
              const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
              if (!by) return;
              event.preventDefault();
              pick(at + by);
            }}
            data-testid="sales-chart-scrub"
          />
        ) : null}
      </div>
    </section>
  );
}

type Slice = { id: string; label: string; value: number; colour: string; shown: string };

const RADIUS = 52;
const STROKE = 16;
const SIZE = (RADIUS + STROKE / 2) * 2 + 4;
const ROUND = 2 * Math.PI * RADIUS;
/** The paper between two slices, along the ring. */
const GAP = 2.5;

/**
 * A ring of slices that travel to their new sizes as the figures change.
 * Every slice is drawn, an empty one at nothing, so a share that appears
 * grows out of its place rather than popping in.
 */
function Donut({ slices, centre, centreLabel, label }: { slices: Slice[]; centre: string; centreLabel: string; label: string }) {
  const arcs = ringArcs(
    slices.map((slice) => slice.value),
    ROUND,
    GAP,
  ).map((arc, index) => ({ id: slices[index].id, colour: slices[index].colour, length: arc.length, offset: -arc.start }));
  const drawn = useDrawn();
  const middle = SIZE / 2;
  return (
    <div className="relative size-36 shrink-0 sm:size-40" role="img" aria-label={`${label}: ${centre} ${centreLabel}`}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="size-full -rotate-90" aria-hidden>
        <circle cx={middle} cy={middle} r={RADIUS} fill="none" stroke="var(--color-tint-2)" strokeWidth={STROKE} />
        {arcs.map((arc) => (
          <circle
            key={arc.id}
            cx={middle}
            cy={middle}
            r={RADIUS}
            fill="none"
            stroke={arc.colour}
            strokeWidth={STROKE}
            // The first time, each share grows out of its place; afterwards the ring turns to its new shares.
            strokeDasharray={`${drawn ? arc.length : 0} ${ROUND - (drawn ? arc.length : 0)}`}
            strokeDashoffset={arc.offset}
            className={`transition-[stroke-dasharray,stroke-dashoffset] ${GROW}`}
          />
        ))}
      </svg>
      <div aria-hidden className="absolute inset-0 grid place-content-center text-center">
        {/* An amount runs longer than a count: it steps down a size so it stays inside the ring. */}
        <span className={`font-display leading-none tabular-nums ${centre.length > 7 ? "text-base sm:text-lg" : centre.length > 4 ? "text-xl sm:text-2xl" : "text-2xl sm:text-[1.75rem]"}`}>{centre}</span>
        <span className="mt-1 type-label text-ink-soft">{centreLabel}</span>
      </div>
    </div>
  );
}

/** The key to a ring: each slice's colour, name, figure and share, in the ring's order. */
function Legend({ slices, testId }: { slices: Slice[]; testId: string }) {
  const shares = percentages(slices.map((slice) => slice.value));
  return (
    // One column that may shrink, so a long name is cut short rather than pushing the figures off the page.
    <ul className="grid min-w-0 flex-1 grid-cols-1 content-center gap-1.5 text-sm" data-testid={testId}>
      {slices.map((slice, index) => (
        <li key={slice.id} data-share={slice.id} className={`flex items-center gap-2 transition-colors duration-300 ${slice.value > 0 ? "" : "text-ink-soft"}`}>
          <span aria-hidden className={`size-2.5 shrink-0 rounded-full transition-opacity duration-300 ${slice.value > 0 ? "" : "opacity-40"}`} style={{ background: slice.colour }} />
          <span aria-hidden className="min-w-0 flex-1 truncate">
            {slice.label}
          </span>
          <span aria-hidden className="font-medium tabular-nums">
            <Roll>{slice.shown}</Roll>
          </span>
          <span aria-hidden className="w-10 text-right text-ink-soft tabular-nums">
            <Roll>{formatPercent(shares[index])}</Roll>
          </span>
          <span className="sr-only">{`${slice.label}: ${slice.shown}, ${formatPercent(shares[index])}`}</span>
        </li>
      ))}
    </ul>
  );
}

/** Each step of the board in its own colour, as its tickets have it; To pay in amber, as something to act on. */
const ROLE_OF: Record<Exclude<StatusShare, "to_pay" | "cancelled">, ColumnRole> = {
  new: "incoming",
  preparing: "in_progress",
  ready: "ready",
  completed: "completed",
};

/** Every order of the range by where it stands now, as the board has them, cancelled ones too. */
function StatusPie({ counts, total, board, t, locale }: { counts: Record<StatusShare, number>; total: number; board: Board; t: T; locale: string }) {
  const shown = useCountUp(total);
  const slices: Slice[] = STATUS_SHARES.map((share) => {
    if (share === "to_pay") return { id: share, label: t("toPay"), value: counts[share], colour: "var(--color-warn)", shown: formatCount(counts[share]) };
    if (share === "cancelled") return { id: share, label: t("statusCancelled"), value: counts[share], colour: "var(--color-tint-5)", shown: formatCount(counts[share]) };
    const column = board.columns.find((entry) => entry.role === ROLE_OF[share]) ?? DEFAULT_BOARD.columns.find((entry) => entry.role === ROLE_OF[share])!;
    return { id: share, label: columnName(column, locale), value: counts[share], colour: column.colour, shown: formatCount(counts[share]) };
  });
  return (
    <section className="@container card p-card" data-testid="sales-status">
      <h2 className="type-section">{t("salesStatusTitle")}</h2>
      <div className="mt-4 flex flex-col gap-5 @min-[22rem]:flex-row @min-[22rem]:items-center">
        <Donut slices={slices} centre={formatCount(shown)} centreLabel={t("salesStatusCentre")} label={t("salesStatusTitle")} />
        <Legend slices={slices} testId="sales-status-legend" />
      </div>
      {counts.cancelled > 0 ? <p className="mt-3 type-hint text-ink-soft">{t("salesStatusCancelledNote")}</p> : null}
    </section>
  );
}

const PAYMENT_WORDS: Record<PaymentShare, CopyKey> = {
  card: "salesPaidCard",
  bank_transfer: "payBank",
  in_person: "salesInPerson",
  to_pay: "salesToPay",
  none: "salesPaidNone",
};

/** Paid in ink and the two greens, still to pay in amber (DAN-191): no red, which is for what needs someone. Apart for colour-blind readers too. */
const PAYMENT_COLOURS: Record<PaymentShare, string> = {
  card: "var(--color-ink)",
  bank_transfer: "#6fb489",
  in_person: "var(--color-ok-ink)",
  to_pay: "var(--color-warn)",
  none: "var(--color-tint-5)",
};

/** Where the takings come from: card online, bank transfer, in person, and what is still to pay. */
function PaymentPie({ totals, takings, t }: { totals: Record<PaymentShare, number>; takings: number; t: T }) {
  const shown = useCountUp(takings);
  // Nothing recorded only says so when there is some: orders from before paying was recorded.
  const slices: Slice[] = PAYMENT_SHARES.filter((share) => share !== "none" || totals.none > 0).map((share) => ({
    id: share,
    label: t(PAYMENT_WORDS[share]),
    value: totals[share],
    colour: PAYMENT_COLOURS[share],
    shown: formatPence(totals[share]),
  }));
  return (
    <section className="@container card p-card" data-testid="sales-payment">
      <h2 className="type-section">{t("salesPaidTitle")}</h2>
      <div className="mt-4 flex flex-col gap-5 @min-[22rem]:flex-row @min-[22rem]:items-center">
        <Donut slices={slices} centre={formatPence(shown)} centreLabel={t("salesTakings")} label={t("salesPaidTitle")} />
        <Legend slices={slices} testId="sales-payment-legend" />
      </div>
    </section>
  );
}

/** A share's key: its colour and its count. */
function Share({ tone, label, count }: { tone: string; label: string; count: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`size-2.5 rounded-full ${tone}`} />
      {label} <Roll>{formatCount(count)}</Roll>
    </span>
  );
}
