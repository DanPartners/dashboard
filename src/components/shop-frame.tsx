"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, ViewTransition } from "react";
import { FEATURES } from "@/lib/features";
import { FLOOR_ROUTE } from "@/lib/floor";
import { homeRoute, kindOf, tableFeatures } from "@/lib/flows";
import { featureState, type ProFeature } from "@/lib/plans";
import { formatStamp } from "@/lib/format";
import { useI18n, type CopyKey } from "@/lib/i18n";
import { CREATE_ORDER_ROUTE, KITCHEN_ROUTE, type Focus } from "@/lib/focus";
import { useSessionRedirect, useShop } from "@/lib/shop-context";
import { SETTINGS_ROUTE } from "@/lib/settings";
import { SETUP_ROUTE } from "@/lib/setup";
import { useSetupGate } from "@/lib/use-setup";
import { useTermsGate } from "@/lib/use-terms-gate";
import { useKitchen } from "@/lib/use-kitchen";
import { isVisitor } from "@/lib/visitor";
import { AiAssistant } from "./ai-assistant";
import { PrintingStrip } from "./printing-strip";
import { SupportBanner } from "./support-banner";
import { TermsGateScreen } from "./terms-gate";
import { CornerTools } from "./corner-tools";
import { FocusDialog } from "./focus-dialog";
import { FocusFrame } from "./focus-frame";
import { DashboardName } from "./brand-header";
import { DanGlyph } from "./mark";
import { LockIcon, usePlan } from "./pro-feature";
import { ClosedBand, OpenSwitch, useLeaveWarning } from "./open-switch";
import { Button, Dialog, Segment, Segmented, Splash } from "./ui";
import { Collapse } from "@/stageshow/kit/motion/Collapse";

/**
 * `pro`: a Dan Pro feature (DAN-109), with a lock while the shop's plan does not include it.
 * `tables`: only while the shop has table service on.
 * `kitchen`: only while the shop uses kitchen screens (Dan Pro, with a station set up, DAN-133).
 */
type NavLink = { href: string; label: CopyKey; gloss: CopyKey; pro?: ProFeature; tables?: boolean; kitchen?: boolean };

const LINKS: NavLink[] = [
  { href: "/shop/orders", label: "navOrders", gloss: "navOrdersZh" },
  // The tables, live (RK, 6 Dec 2026, DAN-81).
  { href: FLOOR_ROUTE, label: "navFloor", gloss: "navFloorZh", tables: true },
  // Each station's part of every accepted order (RK, 8 Dec 2026, DAN-133).
  { href: KITCHEN_ROUTE, label: "navKitchen", gloss: "navKitchenZh", kitchen: true },
  { href: "/shop/bookings", label: "navBookings", gloss: "navBookingsZh", pro: "BOOKINGS" },
  { href: "/shop/menu", label: "navMenu", gloss: "navMenuZh" },
  FEATURES.stamps
    ? { href: "/shop/loyalty", label: "navStamps", gloss: "navStampsZh" }
    : { href: "/shop/loyalty", label: "navLoyalty", gloss: "navLoyaltyZh", pro: "LOYALTY" },
  { href: "/shop/sales", label: "navSales", gloss: "navSalesZh" },
  // Last, at the bottom of the menu: setting-up tools.
  // Every setting, one place (DAN-33).
  { href: SETTINGS_ROUTE, label: "navSettings", gloss: "navSettingsZh" },
];

/**
 * What a demo shop's visitor never opens (DAN-111): taking an order at the
 * till, the stamp cards (customers are the owner's) and the kitchen screen
 * (DAN-133: the demo is the board). The cloud refuses them anyway; a link to
 * one goes to the board.
 */
const NOT_FOR_VISITORS = [CREATE_ORDER_ROUTE, "/shop/till", "/shop/loyalty", KITCHEN_ROUTE];

export function ShopFrame({ children }: { children: React.ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const shop = useShop();
  // Dan Basic or Dan Pro (DAN-109): a Pro item in the menu has a lock on Basic.
  const plan = usePlan();
  // The Kitchen link shows while the shop uses kitchen screens (DAN-133).
  const kitchen = useKitchen();
  const { ready, session } = useSessionRedirect("home");
  const pathname = usePathname();
  const [more, setMore] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const router = useRouter();
  // While the shop is open, leaving the dashboard is asked first (DAN-88).
  useLeaveWarning();
  // The owner accepts Dan's terms before anything else (RK, 30 Nov 2026, DAN-73).
  const terms = useTermsGate();
  // Nothing but the guided setup until it is finished (RK, 29 Nov 2026).
  const gate = useSetupGate();
  const toSetup = gate === "pending" && pathname !== SETUP_ROUTE;
  useEffect(() => {
    if (toSetup) router.replace(SETUP_ROUTE);
  }, [toSetup, router]);
  // A demo's visitor works the board: the till and the stamp cards are the owner's (DAN-111).
  const visitor = isVisitor(session);
  const offLimits = visitor && NOT_FOR_VISITORS.some((route) => pathname === route || pathname.startsWith(`${route}/`));
  useEffect(() => {
    if (offLimits) router.replace("/shop/orders");
  }, [offLimits, router]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!ready || !session || (!shop.snapshot && !shop.remoteError)) {
    return (
      <>
        <Splash />
        <div hidden>{children}</div>
      </>
    );
  }

  if (terms.state === "needed") {
    return (
      <>
        <TermsGateScreen
          status={terms.status}
          cloudUrl={terms.cloudUrl}
          cloudToken={terms.cloudToken}
          shopName={shop.snapshot?.shop.name ?? session.shop.name}
          onAccepted={terms.accepted}
          onSignOut={() => shop.logout()}
          languageToggle={<LanguageToggle locale={locale} setLocale={setLocale} labelEn={t("langEn")} labelZh={t("langZh")} />}
        />
        <div hidden>{children}</div>
      </>
    );
  }
  if (terms.state === "checking" || gate === "checking" || toSetup || offLimits) {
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
        <header className="no-print flex items-center justify-between gap-3 border-b border-rule px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <DanGlyph />
            <span className="truncate font-display text-lg">{shop.snapshot?.shop.name ?? ""}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="w-36">
              <LanguageToggle locale={locale} setLocale={setLocale} labelEn={t("langEn")} labelZh={t("langZh")} />
            </div>
            <Button variant="line" onClick={() => shop.logout()} data-testid="sign-out">
              {t("signOut")}
            </Button>
          </div>
        </header>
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
  // What a link shows: its name, and the name in the other language.
  type Shown = { href: string; name: string; gloss: string; locked?: boolean };
  const tables = tableFeatures(shop.snapshot?.ordering?.settings ?? { table: false });
  const links: Shown[] = LINKS.filter((link) => (!visitor || !NOT_FOR_VISITORS.includes(link.href)) && (!link.tables || tables) && (!link.kitchen || Boolean(kitchen?.on))).map((link) => ({
    href: link.href,
    name: t(link.label),
    gloss: t(link.gloss),
    locked: link.pro ? featureState(plan, link.pro) === "locked" : false,
  }));
  const lock = (link: Shown) => (link.locked ? <LockIcon className="ml-1.5 align-[-1px]" /> : null);
  // On a phone, creating an order is one tap from anywhere: it sits in the bar where the till was.
  // Not for a demo's visitor (DAN-111).
  const newOrder: Shown[] = visitor ? [] : [{ href: CREATE_ORDER_ROUTE, name: t("navNewOrder"), gloss: t("navNewOrderZh") }];
  // The bar holds what a counter uses all day; Dan Pro's items, coming soon, are under More (DAN-109).
  const mobile = [...links.filter((link) => link.href === "/shop/orders"), ...newOrder, ...links.filter((link) => link.href === "/shop/menu" || (FEATURES.stamps && link.href === "/shop/loyalty"))];
  const inMore = (href: string) => [FLOOR_ROUTE, KITCHEN_ROUTE, "/shop/bookings", "/shop/sales", SETTINGS_ROUTE].includes(href) || (!FEATURES.stamps && href === "/shop/loyalty");

  // Where Dan opens for this kind of shop (DAN-143): the orders board for now, for every kind.
  const ordering = shop.snapshot?.ordering;
  const home = homeRoute(kindOf(ordering?.shopType, ordering?.settings ?? { table: false }));

  return (
    // --corner: the room the corner tools take, so a page's title does not run under them (DAN-78).
    // On a phone it is their widest form: the Dan cloud's light with its word.
    <div className={`min-h-dvh [--corner:9.5rem] md:[--corner:13rem] ${whole ? "" : "md:grid md:grid-cols-[13.75rem_minmax(0,1fr)]"}`} data-whole={whole ? "true" : undefined}>
      <aside className={`chrome no-print hidden border-r border-rule bg-paper text-ink ${whole ? "" : "md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:overflow-y-auto"}`}>
        {/* The seal: white on vermilion, as on the icon, in every theme. */}
        <Link href={home} className="flex items-center gap-3 bg-seal px-4 py-4 text-on-seal">
          <DanGlyph height={44} />
          <span>
            {/* The dashboard's name over the wordmark (DAN-97). */}
            <span className="block text-[10px] leading-snug tracking-[0.04em] opacity-90">
              <DashboardName />
            </span>
            <span className="block font-wordmark text-4xl leading-none">Dan</span>
          </span>
        </Link>
        <div className="border-b border-rule px-4 pt-5 pb-4">
          <p className="type-section">{session.shop.name}</p>
          <p className="font-zh text-accent-ink">{session.shop.nameZh}</p>
          <p className="type-hint text-ink-soft">{session.shop.city}</p>
          <p className="mt-2 type-hint text-ink-soft" data-testid="signed-in-as">
            {t("signedInAs")}{" "}
            {/* The owner as the owner; a support session as Dan support; a demo's visitor as a visitor. */}
            <span className="font-display text-ink">{session.support ? session.staff.name : visitor ? t("roleVisitor") : t("roleOwner")}</span>
          </p>
          {/* The clock, where the header had it: a screen that is full has no other. */}
          <p className="mt-2 type-tag text-ink-soft">{formatStamp(now)}</p>
          {/* Open or closed, under the shop's name (DAN-88). */}
          <OpenSwitch place="menu" />
        </div>
        <nav className="flex flex-col gap-0.5 px-3 pt-3" aria-label="Dan">
          {links.map((link) => {
            const active = pathname === link.href || ((link.href === "/shop/orders" || link.href === SETTINGS_ROUTE) && pathname.startsWith(`${link.href}/`));
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-control items-center justify-between gap-3 rounded-row px-3 transition-colors duration-150 ${active ? "bg-tint-2 text-ink" : "text-ink-soft hover:bg-tint-1 hover:text-ink"}`}
              >
                <span className="text-base leading-none font-medium" data-locked={link.locked ? "true" : undefined}>
                  {link.name}
                  {lock(link)}
                </span>
                <span className="font-zh text-xs">{link.gloss}</span>
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto space-y-2 px-4 pt-8 pb-5">
          <LanguageToggle locale={locale} setLocale={setLocale} labelEn={t("langEn")} labelZh={t("langZh")} />
          {/* A demo's visitor leaves the demo: the same as signing out (DAN-111). */}
          <Button variant="line" className="w-full" onClick={() => shop.logout()} data-testid="sign-out">
            {visitor ? t("leaveDemo") : t("signOut")}
          </Button>
        </div>
      </aside>

      <div className="min-w-0">
        {/*
          No header (RK, 1 Dec 2026, DAN-78): a phone taking orders needs the
          row. What it held is in the corner (connection, focus mode, full
          screen), in the side menu (the shop, the clock) and under More on a
          phone. The support band (DAN-62) still stays at the top, and the
          corner hangs beneath it.
        */}
        <div className="no-print sticky top-0 z-20">
          <SupportBanner session={session} />
          {/* Kitchen printers that need someone, and tickets they gave up on (DAN-129). */}
          <PrintingStrip session={session} />
          <div className="relative h-0">
            <div className="absolute top-1.5 right-1.5 md:top-3 md:right-4">
              <CornerTools session={session} onFocus={() => setFocusOpen(true)} />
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
                    <span className="shrink-0 type-tag text-accent-ink">{t("noticeOnline")}</span>
                    <span className="shrink-0 type-sub tabular-nums">{shop.notice.title}</span>
                    <span className="min-w-0 truncate text-ink-soft tabular-nums">{shop.notice.detail}</span>
                  </Link>
                ) : null}
              </Collapse>
            </div>
          </div>
        </div>

        {/* While the shop is closed, every screen says so (DAN-88). */}
        <ClosedBand />

        {/* The live channel or a load could not reach the Dan cloud. */}
        <Collapse open={Boolean(shop.remoteError)} className="no-print">
          {shop.remoteError ? (
            <div className="flex items-center justify-between gap-4 border-b border-rule py-2 pr-[calc(var(--corner)+0.75rem)] pl-3 md:pl-8" role="alert">
              <p>{t("serverDown")}</p>
              <Button variant="line" onClick={() => void shop.retryRemote()}>
                {t("retry")}
              </Button>
            </div>
          ) : null}
        </Collapse>

        <main id="main" className={`px-3 pt-2.5 pb-24 ${whole ? "md:px-4 md:pt-3 md:pb-4" : "md:px-8 md:pt-5 md:pb-10"}`}>
          {/* A page change crossfades the body, the new page rising 8px (DAN-113); the frame around it simply changes. */}
          <ViewTransition key={pathname} enter="dan-page" exit="dan-page" default="none">
            {children}
          </ViewTransition>
        </main>

        <nav
          className="no-print fixed inset-x-0 bottom-0 z-20 grid border-t border-rule bg-bar px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden"
          style={{ gridTemplateColumns: `repeat(${mobile.length + 1}, minmax(0, 1fr))` }}
          aria-label="Dan"
        >
          {mobile.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className="group flex min-h-12 flex-col items-center justify-center"
              >
                <span className={`flex flex-col items-center rounded-full px-3 py-1 transition-colors duration-150 ${active ? "bg-tint-2 text-ink" : "text-ink-soft group-active:bg-tint-1"}`}>
                  <span className="text-sm leading-none font-semibold">
                    {link.name}
                    {lock(link)}
                  </span>
                  <span className="font-zh text-[10px]">{link.gloss}</span>
                </span>
              </Link>
            );
          })}
          <button
            type="button"
            className="group flex min-h-12 cursor-pointer flex-col items-center justify-center text-ink-soft"
            onClick={() => setMore(true)}
          >
            <span className="flex flex-col items-center rounded-full px-3 py-1 transition-colors duration-150 group-active:bg-tint-1">
              <span className="text-sm leading-none font-semibold">{t("navMore")}</span>
              <span className="font-zh text-[10px]">{locale === "zh-Hant" ? "More" : "更多"}</span>
            </span>
          </button>
        </nav>
      </div>

      <Dialog open={more} title={t("moreTitle")} onClose={() => setMore(false)}>
        <div className="flex flex-col">
          {/* Whose shop this is: on a phone the side menu that says so is not there. */}
          <p className="border-b border-rule pb-3" data-testid="more-shop">
            <span className="block type-sub leading-tight">{session.shop.name}</span>
            {session.shop.nameZh ? <span className="block font-zh text-accent-ink">{session.shop.nameZh}</span> : null}
            <span className="mt-1 block type-hint text-ink-soft">
              {t("signedInAs")} {session.support ? session.staff.name : visitor ? t("roleVisitor") : t("roleOwner")}
            </span>
          </p>
          <div className="border-b border-rule pb-3">
            <OpenSwitch place="more" />
          </div>
          {links.filter((link) => inMore(link.href)).map((link) => (
            <Link key={link.href} href={link.href} className="flex min-h-control items-center justify-between border-b border-rule" onClick={() => setMore(false)}>
              <span className="type-sub" data-locked={link.locked ? "true" : undefined}>
                {link.name}
                {lock(link)}
              </span>
              <span className="font-zh text-accent-ink">{link.gloss}</span>
            </Link>
          ))}
          <div className="mt-4">
            <LanguageToggle locale={locale} setLocale={setLocale} labelEn={t("langEn")} labelZh={t("langZh")} />
          </div>
          <Button
            variant="line"
            className="mt-3 w-full"
            onClick={() => {
              setMore(false);
              shop.logout();
            }}
            data-testid="more-sign-out"
          >
            {visitor ? t("leaveDemo") : t("signOut")}
          </Button>
        </div>
      </Dialog>

      <FocusDialog open={focusOpen} kitchen={Boolean(kitchen?.on)} onClose={() => setFocusOpen(false)} />
      <AiAssistant />
    </div>
  );
}

function LanguageToggle({
  locale,
  setLocale,
  labelEn,
  labelZh,
}: {
  locale: "en" | "zh-Hant";
  setLocale: (locale: "en" | "zh-Hant") => void;
  labelEn: string;
  labelZh: string;
}) {
  return (
    <Segmented label="Language" className="grid w-full grid-cols-2">
      <Segment pressed={locale === "en"} className="text-sm" onClick={() => setLocale("en")}>
        {labelEn}
      </Segment>
      <Segment pressed={locale === "zh-Hant"} className="font-zh text-sm" onClick={() => setLocale("zh-Hant")}>
        {labelZh}
      </Segment>
    </Segmented>
  );
}
