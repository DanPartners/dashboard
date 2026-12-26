"use client";

import Link from "next/link";
import { ArrowUpRight, BookOpen, CalendarDays, ChartColumn, ChefHat, Gift, LayoutGrid, LogOut, PanelLeftClose, PanelLeftOpen, ReceiptText, Settings, Stamp, X, type LucideIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, ViewTransition } from "react";
import { FEATURES } from "@/lib/features";
import { FLOOR_ROUTE } from "@/lib/floor";
import { homeRoute, kindOf, tableFeatures } from "@/lib/flows";
import { showsLoyalty, usesCatalogue } from "@/lib/shop-capabilities";
import { NAV_ITEMS, navCount, navTag, visibleNav } from "@/lib/nav";
import { featureState } from "@/lib/plans";
import { formatClock, formatPence, formatStamp } from "@/lib/format";
import { useI18n, type CopyKey } from "@/lib/i18n";
import { CREATE_ORDER_ROUTE, KITCHEN_ROUTE, type Focus } from "@/lib/focus";
import { useDemoPassedOver, useSessionRedirect, useShop } from "@/lib/shop-context";
import { SETTINGS_ROUTE } from "@/lib/settings";
import { SETUP_ROUTE } from "@/lib/setup";
import { writePersisted } from "@/lib/storage";
import { orderingSiteLabel, orderingSiteLink } from "@/lib/tables";
import { useSetupGate } from "@/lib/use-setup";
import { useKitchen } from "@/lib/use-kitchen";
import { useTablet } from "@/lib/use-wide";
import { isVisitor } from "@/lib/visitor";
import { LeaveGuard } from "./leave-guard";
import { AiAssistant } from "./ai-assistant";
import { PrintingStrip } from "./printing-strip";
import { SupportBanner } from "./support-banner";
import { TermsBand, useTerms } from "./terms-provider";
import { CornerTools } from "./corner-tools";
import { watchCorner, watchTopBand } from "@/lib/top-band";
import { FocusDialog } from "./focus-dialog";
import { FocusFrame } from "./focus-frame";
import { DashboardName } from "./brand-header";
import { DanGlyph } from "./mark";
import { LockIcon, usePlan } from "./pro-feature";
import { ClosedBand, OpenSwitch, useClosedBandShown, useLeaveWarning, useScreenOnWhileOpen, useOpenSwitchShown } from "./open-switch";
import { NoShopYet, ShopStopped } from "./no-shop-yet";
import { SignOutButton } from "./sign-out";
import { DEFAULT_BOARD, newOrders } from "@/lib/board";
import { useTransfers } from "./transfers-provider";
import { WithReference } from "./with-reference";
import { BOOKINGS_ROUTE, tellBookingsPressed } from "@/lib/bookings";
import { useBookingsAhead, useBookingsUnseen } from "./bookings-unseen";
import { useTableCalls } from "./table-calls";
import { NavCount, PhoneMenu, ProTag } from "./phone-menu";
import { ReadingSizeButtons } from "./reading-size";
import { QrCode } from "./qr-code";
import { LanguageToggle } from "./language-toggle";
import { buttonClass, Splash } from "./ui";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
import { Roll } from "@/stageshow/kit/motion/Roll";

/** The page's picture in the phone's menu (RK, 12 Dec 2026, DAN-152). */
const ICONS: Record<string, LucideIcon> = {
  "/shop/orders": ReceiptText,
  [FLOOR_ROUTE]: LayoutGrid,
  [KITCHEN_ROUTE]: ChefHat,
  "/shop/bookings": CalendarDays,
  "/shop/menu": BookOpen,
  "/shop/loyalty": FEATURES.stamps ? Stamp : Gift,
  "/shop/sales": ChartColumn,
  [SETTINGS_ROUTE]: Settings,
};

/**
 * What a demo shop's visitor never opens (DAN-111): taking an order at the
 * till, the stamp cards (customers are the owner's) and the kitchen screen
 * (DAN-133: the demo is the board). The cloud refuses them anyway; a link to
 * one goes to the board.
 */
const NOT_FOR_VISITORS = [CREATE_ORDER_ROUTE, "/shop/till", "/shop/loyalty", KITCHEN_ROUTE];

/**
 * The shop's ordering site, a press away in a phone's menu (RK, 17 Dec 2026):
 * what its customers see, in a new tab. A neutral button, the whole width of
 * the block, titled with the address itself (RK, 20 Dec 2026, DAN-172).
 */
function OrderingSiteLink({ href, label, name, testId }: { href: string; label: string; name: string; testId: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${name}: ${label}`}
      className={`${buttonClass("neutral", "sm")} mt-3 w-full min-w-0 gap-1.5`}
      data-testid={testId}
    >
      <span className="min-w-0 truncate">{label}</span>
      <ArrowUpRight className="size-4 shrink-0" aria-hidden />
    </a>
  );
}

const MENU_ID = "side-menu";

/**
 * A rail's icon has no words beside it: they come up in the dashboard's tip,
 * to its right, over everything, so the bar and cards never cut them off. They
 * stay in the link, which they name for a screen reader (DAN-302).
 */
function RailTip({ children }: { children: React.ReactNode }) {
  return (
    <span className="sr-only" data-tip-words>
      {children}
    </span>
  );
}

/**
 * Collapses the side menu to a rail of icons, or opens it in full again: an
 * icon button at the menu's top (RK, 20 Dec 2026, DAN-172), on the seal both
 * while the menu is open and on the rail (RK, 21 Dec 2026, DAN-184), so the
 * way back is where the eye already is. The choice stays on this device.
 */
function MenuToggle({ collapsed, label, onToggle, refocusRef }: { collapsed: boolean; label: string; onToggle: () => void; /** Set as it is pressed: the toggle that takes its place takes the focus too. */ refocusRef: React.RefObject<boolean> }) {
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const button = useRef<HTMLButtonElement>(null);
  // The open menu's toggle and the rail's are two buttons in two places: a keyboard keeps its place across the press.
  useEffect(() => {
    if (!refocusRef.current) return;
    refocusRef.current = false;
    button.current?.focus();
  }, [refocusRef]);
  return (
    <button
      ref={button}
      type="button"
      aria-expanded={!collapsed}
      aria-controls={MENU_ID}
      aria-label={label}
      data-tip={label}
      data-tip-side={collapsed ? "right" : undefined}
      onClick={onToggle}
      className={`group relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-control transition-[background-color,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none text-on-seal hover:bg-white/15 active:bg-white/25 focus-visible:outline-on-seal`}
      data-testid="menu-toggle"
    >
      <Icon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
    </button>
  );
}

export function ShopFrame({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const shop = useShop();
  // Dan Basic or Dan Pro (DAN-109): a Pro item in the menu has a lock on Basic.
  const plan = usePlan();
  // Online bookings not seen yet (DAN-157): a count beside Bookings, and the 叮 when it goes up.
  const unseen = useBookingsUnseen();
  // With table service off, Bookings stays in the menu while one is still to come (DAN-211, text 43).
  const bookingsAhead = useBookingsAhead(!tableFeatures(shop.snapshot?.ordering?.settings ?? { table: false }));
  // Calls from tables that nobody has marked as seen (DAN-211, text 54): a count beside Floor plan, and the two notes on every page.
  const calls = useTableCalls();
  // What waits on Orders, beside it in the menu: the orders in New (DAN-267), and the bank transfers to check (DAN-272).
  const { waiting: transfers } = useTransfers();
  const inNew = newOrders(shop.snapshot?.board ?? DEFAULT_BOARD, shop.snapshot?.orders ?? []);
  // The Kitchen link shows while the shop uses kitchen screens (DAN-133).
  const kitchen = useKitchen();
  const { ready, session } = useSessionRedirect("home");
  const pathname = usePathname();
  const [focusOpen, setFocusOpen] = useState(false);
  // Set as the menu's toggle is pressed, so that the toggle that takes its place takes the focus (DAN-172).
  const refocusRef = useRef(false);
  const tablet = useTablet();
  const [now, setNow] = useState(() => new Date());
  const router = useRouter();
  // While the shop is open, leaving the dashboard is asked first (DAN-88).
  useLeaveWarning();
  useScreenOnWhileOpen();
  // Whether the menu's foot has the Open switch: not for a demo's visitor.
  const openSwitch = useOpenSwitchShown();
  const closedBand = useClosedBandShown();
  // Dan's terms, still to accept (RK, 30 Nov 2026, DAN-73): a band here, or the whole page, which TermsProvider lays over this one (DAN-270).
  const { shown: newTerms } = useTerms();
  // Nothing but the guided setup until it is finished (RK, 29 Nov 2026).
  const gate = useSetupGate();
  const toSetup = gate === "pending" && pathname !== SETUP_ROUTE;
  useEffect(() => {
    if (toSetup) router.replace(SETUP_ROUTE);
  }, [toSetup, router]);
  // A demo's visitor works the board: the till and the stamp cards are the owner's (DAN-111).
  const visitor = isVisitor(session);
  const [demoPassed, closeDemoPassed] = useDemoPassedOver();
  const offLimits = visitor && NOT_FOR_VISITORS.some((route) => pathname === route || pathname.startsWith(`${route}/`));
  useEffect(() => {
    if (offLimits) router.replace("/shop/orders");
  }, [offLimits, router]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Until the shop loads, the splash; if the cloud has not answered for 10 seconds, the frame says so (DAN-154).
  if (!ready || !session || (!shop.snapshot && !shop.stopped && !shop.remoteError && shop.cloud !== "offline")) {
    return (
      <>
        <Splash />
        <div hidden>{children}</div>
      </>
    );
  }

  if (newTerms === "checking" || gate === "checking" || toSetup || offLimits) {
    return (
      <>
        <Splash />
        <div hidden>{children}</div>
      </>
    );
  }

  // The guided setup takes the whole screen: no navigation to wander off
  // into, only the shop's name, the language and a way to sign out.
  if (pathname === SETUP_ROUTE) {
    return (
      <div className="min-h-dvh bg-paper text-ink" data-testid="setup-frame">
        <SupportBanner session={session} />
        <header className="no-print flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <DanGlyph />
            <span className="truncate font-display text-lg">{shop.snapshot?.shop.name ?? ""}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageToggle />
            <SignOutButton>{t("signOut")}</SignOutButton>
          </div>
        </header>
        <TermsBand pad="px-4 sm:px-6" />
        <main className="mx-auto w-full max-w-list px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        <AiAssistant />
      </div>
    );
  }

  // A visitor's tablet locks to the board only: New order is the owner's (DAN-111), and the demo has no kitchen (DAN-133).
  const saved = shop.persisted.focus;
  const focus: Focus | null = saved && visitor && saved.position !== "board" ? { position: "board" } : saved;
  if (focus) {
    return (
      <FocusFrame session={session} focus={focus}>
        {children}
      </FocusFrame>
    );
  }

  // New order is a till screen, and takes the whole of a tablet or desktop: no side menu (RK, 1 Dec 2026, DAN-82).
  const whole = pathname === CREATE_ORDER_ROUTE;
  // What a link shows: its name, the name in the other language, and its picture on a phone.
  type Shown = { href: string; name: string; gloss: string; icon: LucideIcon; active: boolean; locked?: boolean; pro?: boolean; count?: number | null; said: CopyKey };
  const tables = tableFeatures(shop.snapshot?.ordering?.settings ?? { table: false });
  const kind = kindOf(shop.snapshot?.ordering?.shopType, shop.snapshot?.ordering?.settings ?? { table: false });
  const catalogue = usesCatalogue(kind);
  const links: Shown[] = visibleNav(NAV_ITEMS, { tables, kitchen: Boolean(kitchen?.on), loyalty: showsLoyalty(kind), visitor, bookingsAhead }, NOT_FOR_VISITORS).map((link) => ({
    href: link.href,
    name: catalogue && link.href === "/shop/menu" ? t("navCatalogue") : t(link.label),
    gloss: catalogue && link.href === "/shop/menu" ? t("navCatalogueZh") : t(link.gloss),
    icon: ICONS[link.href],
    // Orders and Settings stay lit on the pages under them (an order, a setting).
    active: pathname === link.href || ((link.href === "/shop/orders" || link.href === SETTINGS_ROUTE) && pathname.startsWith(`${link.href}/`)),
    locked: link.pro ? featureState(plan, link.pro) === "locked" : false,
    // The Pro tag on every plan; the lock too on Dan Basic (DAN-162).
    pro: navTag(link) === "pro",
    count: navCount(link, { bookings: unseen, orders: inNew + (typeof transfers === "number" ? transfers : 0), calls }),
    // Orders counts waiting transfers with the orders in New, so "new" alone would not say it (DAN-272).
    said: link.count === "orders" ? "navOrdersCount" : link.count === "calls" ? "navCallsCount" : "navUnseen",
  }));
  const lock = (link: Shown) => (link.locked ? <LockIcon className="ml-1.5 align-[-1px]" /> : null);
  // Who is signed in: the owner, Dan support by name, or a demo's visitor.
  const who = session.support ? session.staff.name : visitor ? t("roleVisitor") : t("roleOwner");

  // Where Dan opens for this kind of shop (DAN-143): the orders board for now, for every kind.
  const ordering = shop.snapshot?.ordering;
  const home = homeRoute(kindOf(ordering?.shopType, ordering?.settings ?? { table: false }));
  // The shop's ordering site, when the cloud gave an address a browser may open.
  const site = orderingSiteLink(session);
  // The address as a customer would type it: the link's title (DAN-172).
  const siteLabel = orderingSiteLabel(site);
  /** Where the shop's own part of the address starts: after the slash, or at once on a domain of its own. */
  const ownPart = siteLabel.indexOf("/") + 1;

  // The side menu tucked into a rail of icons, as this device left it; until then, open, and folded on a tablet (DAN-225).
  const collapsed = shop.persisted.menu ? shop.persisted.menu === "folded" : tablet;
  const toggle = () => {
    refocusRef.current = true;
    writePersisted({ menu: collapsed ? "open" : "folded" });
  };

  return (
    // --menu: the side menu's width, which a bar fixed along the bottom keeps clear of.
    // --corner-row: on a phone, how far down the corner tools reach, which a bar stuck to the top of a page keeps under (DAN-183).
    <div
      className={`min-h-dvh [--corner-row:3.25rem] md:[--corner-row:0px] ${collapsed ? "[--menu:4.5rem]" : "[--menu:13.75rem]"} ${whole ? "" : "md:grid md:grid-cols-[var(--menu)_minmax(0,1fr)] md:transition-[grid-template-columns] md:duration-200 md:ease-(--ease-open) md:motion-reduce:transition-none"}`}
      data-whole={whole ? "true" : undefined}
      data-menu={collapsed ? "collapsed" : "expanded"}
    >
      {collapsed ? (
        <aside
          id={MENU_ID}
          className={`chrome no-print hidden bg-paper text-ink ${whole ? "" : "md:sticky md:top-0 md:z-30 md:flex md:h-dvh md:flex-col"}`}
          data-testid="side-menu"
          data-collapsed="true"
        >
          <div className="menu-arrive flex min-h-0 flex-1 flex-col">
            {/* The seal, with the way back to the full menu on it (RK, 21 Dec 2026, DAN-184): under it before, on the paper. */}
            <div className="m-2 flex flex-col items-center rounded-tile bg-seal pb-1.5 text-on-seal" data-testid="menu-seal">
              <Link href={home} className="flex w-full items-center justify-center pt-3 pb-1.5">
                <DanGlyph height={36} />
                <span className="sr-only">
                  <DashboardName /> Dan
                </span>
              </Link>
              <MenuToggle collapsed label={t("menuExpand")} onToggle={toggle} refocusRef={refocusRef} />
            </div>
            <nav className="flex flex-col items-center gap-1 px-2 pt-1 pb-3" aria-label="Dan">
              {links.map((link) => {
                const Icon = link.icon;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={link.active ? "page" : undefined}
                    onClick={link.href === BOOKINGS_ROUTE ? tellBookingsPressed : undefined}
                    className={`group relative grid size-11 place-items-center rounded-row transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-offset-0 ${link.active ? "bg-paper-raised text-ink shadow-knob" : "text-ink-soft hover:bg-tint-1 hover:text-ink"}`}
                    data-tip={link.name}
                    data-tip-side="right"
                    data-testid="rail-link"
                  >
                    <Icon className="size-5" strokeWidth={1.75} aria-hidden />
                    {link.count ? (
                      <span aria-hidden className="absolute top-0.5 right-0.5 min-w-[1.125rem] rounded-full bg-accent px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-on-accent tabular-nums">
                        <Roll>{String(link.count)}</Roll>
                      </span>
                    ) : null}
                    {/* The page's name, shown beside the icon on a hover or a focus, and read out as the link's name. */}
                    <RailTip>
                      <span data-locked={link.locked ? "true" : undefined}>
                        {link.name}
                        {link.pro ? <ProTag /> : null}
                        {lock(link)}
                        {link.count ? <NavCount count={link.count} said={link.said} /> : null}
                      </span>
                      <span className="ml-2 font-zh text-xs opacity-80">{link.gloss}</span>
                    </RailTip>
                  </Link>
                );
              })}
            </nav>
            {/* The ordering site, at the rail's foot as at the open menu's: no QR code here, which would be too small to scan. */}
            {site ? (
              <div className="mt-auto flex justify-center px-2 pt-3 pb-4">
                <a
                  href={site}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group relative grid size-11 place-items-center rounded-row text-ink-soft transition-colors duration-150 hover:bg-tint-1 hover:text-ink"
                  data-tip={siteLabel}
                  data-tip-side="right"
                  data-testid="rail-view-ordering-site"
                >
                  <ArrowUpRight className="size-5" strokeWidth={1.75} aria-hidden />
                  <RailTip>
                    <span className="sr-only">{t("viewOrderingSite")}: </span>
                    {siteLabel}
                  </RailTip>
                </a>
              </div>
            ) : null}
          </div>
        </aside>
      ) : (
      <aside
        id={MENU_ID}
        className={`chrome no-print hidden bg-paper text-ink ${whole ? "" : "md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:overflow-x-hidden md:overflow-y-auto"}`}
        data-testid="side-menu"
        data-collapsed="false"
      >
        {/* At its full width while the column opens around it, so nothing in it rewraps on the way. */}
        <div className="menu-arrive flex min-h-full w-[13.75rem] shrink-0 flex-col">
        {/* The seal: white on vermilion, as on the icon, in every theme. A stamp on the menu's paper, not a bar across it (DAN-191). */}
        <div className="m-2 flex items-center rounded-tile bg-seal pr-1.5 text-on-seal" data-testid="menu-seal">
          <Link href={home} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-tile py-3 pl-3 focus-visible:outline-on-seal">
            <DanGlyph height={36} />
            <span>
              {/* The dashboard's name over the wordmark (DAN-97). */}
              <span className="block text-[10px] leading-snug tracking-[0.04em] opacity-90">
                <DashboardName />
              </span>
              <span className="block font-wordmark text-3xl leading-none">Dan</span>
            </span>
          </Link>
          <MenuToggle collapsed={false} label={t("menuCollapse")} onToggle={toggle} refocusRef={refocusRef} />
        </div>
        {/* Compact (RK, 17 Dec 2026): both names on one line where they fit, who is signed in on the next. The clock is in the corner (DAN-172). */}
        <div className="pt-2 pr-2 pb-2 pl-5">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="type-section">{session.shop.name}</span>
            {session.shop.nameZh ? <span className="font-zh text-ink-soft">{session.shop.nameZh}</span> : null}
          </p>
          <p className="mt-0.5 type-hint text-ink-soft" data-testid="signed-in-as">
            {/* Read out in full; on the screen only who: the owner, Dan support by name, or a demo's visitor. */}
            <span className="sr-only">{t("signedInAs")}</span>
            <span>{who}</span>
          </p>
        </div>
        <nav className="flex flex-col gap-0.5 px-2 pt-1 pb-4" aria-label="Dan">
          {links.map((link) => {
            const active = link.active;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                onClick={link.href === BOOKINGS_ROUTE ? tellBookingsPressed : undefined}
                className={`flex min-h-control items-center justify-between gap-3 rounded-row px-3 transition-[background-color,color,box-shadow] duration-150 ${active ? "bg-paper-raised text-ink shadow-knob" : "text-ink-soft hover:bg-tint-1 hover:text-ink"}`}
              >
                <span className="text-base leading-none font-medium" data-locked={link.locked ? "true" : undefined}>
                  {link.name}
                  {link.pro ? <ProTag /> : null}
                  {lock(link)}
                  {link.count ? <NavCount count={link.count} said={link.said} /> : null}
                </span>
                <span className="font-zh text-xs">{link.gloss}</span>
              </Link>
            );
          })}
        </nav>
        {/* In a demo the menu itself says how to leave (DAN-230): nothing in the demo points to Settings, Account, where it stays too. */}
        {visitor ? (
          <div className="px-2 pb-4">
            <button type="button" onClick={() => shop.logout()} className="flex min-h-control w-full items-center gap-2 rounded-row px-3 text-left text-base font-medium text-ink-soft hover:bg-tint-1 hover:text-ink" data-testid="menu-leave-demo">
              <LogOut className="size-4 shrink-0" aria-hidden />
              {t("leaveDemo")}
            </button>
          </div>
        ) : null}
        {/* The language is at the top of Settings, and Sign out under Settings, Account (RK, 17 Dec 2026, DAN-161). */}
        {/*
          The menu's foot, one card. Open or closed first (RK, 20 Dec 2026, DAN-174; under the shop's
          name before, DAN-88), saying what it means for a customer. Then the shop's ordering site
          (RK, 20 Dec 2026, DAN-172): its QR code, for a customer's phone held up to the screen, over the
          address itself, which opens it in a new tab.
        */}
        {openSwitch || site ? (
          <div className="mx-2 mt-auto mb-2 rounded-tile bg-paper-raised p-3 pl-3.5 shadow-knob" data-testid="menu-foot">
            <OpenSwitch place="menu" />
            {site ? (
              <a
                href={site}
                target="_blank"
                rel="noopener noreferrer"
                className={`group block rounded-small ${openSwitch ? "mt-2" : ""}`}
                aria-label={`${t("viewOrderingSite")}: ${siteLabel}`}
                data-testid="view-ordering-site"
              >
                <QrCode text={site} label={t("viewOrderingSite")} className="size-28 rounded-small" />
                <span className="mt-2 flex items-start gap-1 text-sm leading-snug font-medium text-ink">
                  {/* With no room for all of it on one line, the shop's own part goes under the site's, whole: only one too long for a line breaks. */}
                  <span className="min-w-0 wrap-anywhere decoration-1 underline-offset-2 group-hover:underline" data-testid="ordering-site-address">
                    {siteLabel.slice(0, ownPart)}
                    <span className="inline-block max-w-full decoration-1 underline-offset-2 group-hover:underline">{siteLabel.slice(ownPart)}</span>
                  </span>
                  <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-ink-soft" aria-hidden />
                </span>
              </a>
            ) : null}
          </div>
        ) : null}
        </div>
      </aside>
      )}

      <div className="min-w-0">
        {/*
          No header (RK, 1 Dec 2026, DAN-78): a phone taking orders needs the
          row. What it held is in the corner (the clock, connection, focus mode), in the side
          menu (the shop) and in the menu behind the round button at a phone's bottom left (DAN-152). The support band (DAN-62) still stays at the top, and the
          corner hangs beneath it.
        */}
        <div className="no-print sticky top-0 z-20" ref={watchTopBand}>
          <SupportBanner session={session} />
          {/* Kitchen printers that need someone, and tickets they gave up on (DAN-129). */}
          <PrintingStrip session={session} />
          <div className="relative h-0">
            <div className="absolute top-1.5 right-1.5 md:top-3 md:right-4" ref={watchCorner}>
              <CornerTools session={session} clock={formatStamp(now)} onFocus={() => setFocusOpen(true)} />
            </div>
            {/*
              A new online order: a toast over the corner and the page's title,
              where there is the least to tap, arriving whole from just above.
              The page never moves for it (DAN-113, the hero demo's drop). It
              leaves the same way, holding what it said until it has gone.
            */}
            <div className="pointer-events-none absolute inset-x-1.5 top-1.5 md:left-auto md:top-3 md:right-4 md:w-[26rem]">
              <Collapse open={Boolean(shop.notice)} reveal="drop">
                {shop.notice ? (
                  <Link
                    href={shop.notice.href ?? "/shop/orders"}
                    className="pointer-events-auto flex min-h-control items-center gap-3 rounded-panel bg-paper-raised py-2 pr-4 pl-3.5 shadow-float"
                    onClick={() => shop.dismissNotice()}
                    data-testid="order-toast"
                  >
                    <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-accent" />
                    {shop.notice.transfer ? (
                      // Until when it waits is the news (DAN-272): the whole sentence, on as many lines as it needs.
                      <span className="min-w-0 leading-snug" data-testid="toast-transfer">
                        <WithReference
                          words={t("noticeTransfer").replace("{total}", formatPence(shop.notice.transfer.totalPence)).replace("{time}", formatClock(new Date(shop.notice.transfer.expiresAt)))}
                          reference={shop.notice.transfer.reference}
                        />
                      </span>
                    ) : shop.notice.missed !== undefined ? (
                      // What came while the line was down, all in one (DAN-267).
                      <span className="min-w-0 leading-snug" data-testid="toast-missed">
                        {t("noticeMissed").replace("{n}", String(shop.notice.missed))}
                      </span>
                    ) : (
                      <>
                        <span className="shrink-0 type-tag text-ink-soft">{t("noticeOnline")}</span>
                        <span className="shrink-0 type-sub tabular-nums">{shop.notice.title}</span>
                        <span className="min-w-0 truncate text-ink-soft tabular-nums">{shop.notice.detail}</span>
                      </>
                    )}
                  </Link>
                ) : null}
              </Collapse>
            </div>
          </div>
        </div>

        <TermsBand />
        {/* While the shop is closed, every screen says so (DAN-88). Under the band for new terms, the corner tools are over that one. */}
        <div className={newTerms === "band" ? "[--corner:0px]" : undefined}>
          <ClosedBand />
        </div>

        {/* A drop is the corner light's to tell (RK, 14 Dec 2026, DAN-154): no notice across the top. */}
        {/* A demo link opened by a shop's own owner (DAN-230): they stay in their shop, and are told why and how to see the demo. Never to sign out: on the shop's only tablet that stops the orders (DAN-270). */}
        {demoPassed && !visitor ? (
          <div className="mx-3 mt-2.5 flex items-start justify-between gap-3 notice md:mx-8" role="status" data-testid="demo-not-opened">
            <p>{t("demoNotOpened")}</p>
            <button type="button" onClick={closeDemoPassed} className="-my-2 -mr-2 grid size-control shrink-0 place-items-center rounded-control hover:bg-tint-2" aria-label={t("commonClose")} data-testid="demo-not-opened-close">
              <X className="size-5" aria-hidden />
            </button>
          </div>
        ) : null}
        {/* Whoever leaves something unsaved is asked first, here for every page (DAN-211, text 25). */}
        <LeaveGuard />

        {/* Under a band the corner tools are over the band, so the page's first row keeps no room for them (DAN-190). */}
        <main id="main" className={`px-3 pt-2.5 pb-[calc(var(--float-top)+1rem)] ${closedBand || newTerms === "band" ? "[--corner:0px]" : ""} ${whole ? "md:px-4 md:pt-3 md:pb-4" : "md:px-8 md:pt-5 md:pb-10"}`}>
          {/* A page change crossfades the body, the new page rising 8px (DAN-113); the frame around it simply changes. */}
          <ViewTransition key={pathname} enter="dan-page" exit="dan-page" default="none">
            {shop.stopped ? <ShopStopped /> : shop.snapshot ? children : <NoShopYet />}
          </ViewTransition>
        </main>
      </div>

      {/*
        A phone's menu (RK, 12 Dec 2026, DAN-152): a round button at the
        bottom left in place of the bar along the bottom, opening every page
        with its picture. New order is not in it: on Orders it has its own
        button, at the bottom right.
      */}
      <PhoneMenu
        links={links}
        top={
          <div data-testid="phone-menu-shop">
            <p className="type-sub leading-tight">{session.shop.name}</p>
            {session.shop.nameZh ? <p className="font-zh text-ink-soft">{session.shop.nameZh}</p> : null}
            <p className="mt-1 type-hint text-ink-soft">
              {t("signedInAs")} {who}
            </p>
            <OpenSwitch place="phone" />
            {site ? <OrderingSiteLink href={site} label={siteLabel} name={t("viewOrderingSite")} testId="phone-view-ordering-site" /> : null}
          </div>
        }
        // Reading size (DAN-184): in the corner next to the clock from a tablet up, here on a phone.
        bottom={() => (
          <>
            {visitor ? (
              <button type="button" onClick={() => shop.logout()} className="mb-3 flex min-h-control w-full items-center gap-2 rounded-row px-3 text-left text-base font-medium text-ink-soft hover:bg-tint-1 hover:text-ink" data-testid="phone-leave-demo">
                <LogOut className="size-4 shrink-0" aria-hidden />
                {t("leaveDemo")}
              </button>
            ) : null}
            <div className="flex items-center justify-between gap-3" data-testid="reading-size">
              <span className="type-hint text-ink-soft">{t("readingSize")}</span>
              <span className="flex overflow-hidden rounded-control bg-tint-2">
                <ReadingSizeButtons />
              </span>
            </div>
          </>
        )}
      />

      <FocusDialog open={focusOpen} kitchen={Boolean(kitchen?.on)} onClose={() => setFocusOpen(false)} />
      <AiAssistant />
    </div>
  );
}
