"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FEATURES } from "@/lib/features";
import { formatStamp } from "@/lib/format";
import { useI18n, type CopyKey } from "@/lib/i18n";
import { CREATE_ORDER_ROUTE } from "@/lib/focus";
import { useIsOwner, useSessionRedirect, useShop } from "@/lib/shop-context";
import { viewGloss, viewName, viewRoute } from "@/lib/views";
import { SETTINGS_ROUTE } from "@/lib/settings";
import { SETUP_ROUTE } from "@/lib/setup";
import { useSetupGate } from "@/lib/use-setup";
import { useTermsGate } from "@/lib/use-terms-gate";
import { SupportBanner } from "./support-banner";
import { TermsGateScreen } from "./terms-gate";
import { CloudNotice, KeyRefusedNotice, ServerUpdateNotice } from "./cloud-notice";
import { ConnectionStatus } from "./connection-status";
import { FocusDialog } from "./focus-dialog";
import { FocusFrame } from "./focus-frame";
import { DanGlyph, DanMark } from "./mark";
import { PrintStrip } from "./print-strip";
import { ServerSwitchNotice } from "./server-switch-notice";
import { Button, Dialog, Splash } from "./ui";
import { Collapse } from "@/stageshow/kit/motion/Collapse";

type NavLink = { href: string; label: CopyKey; gloss: CopyKey; ownerOnly?: boolean; cloudOnly?: boolean };

/** Before the owner's views in the menu. */
const FIRST_LINKS: NavLink[] = [{ href: "/shop/orders", label: "navOrders", gloss: "navOrdersZh" }];

/** After them. */
const LINKS: NavLink[] = [
  { href: "/shop/menu", label: "navMenu", gloss: "navMenuZh" },
  { href: "/shop/ticket", label: "navTicket", gloss: "navTicketZh" },
  ...(FEATURES.stamps ? [{ href: "/shop/loyalty", label: "navStamps" as CopyKey, gloss: "navStampsZh" as CopyKey }] : []),
  { href: "/shop/sales", label: "navSales", gloss: "navSalesZh", ownerOnly: true },
  // Last, at the bottom of the menu: setting-up tools.
  // Every setting, one place (DAN-33). The counter PIN finds Tables & printers there.
  { href: SETTINGS_ROUTE, label: "navSettings", gloss: "navSettingsZh" },
];

export function ShopFrame({ children }: { children: React.ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const shop = useShop();
  const isOwner = useIsOwner();
  const { ready, session } = useSessionRedirect("home");
  const pathname = usePathname();
  const [more, setMore] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const router = useRouter();
  // The owner accepts Dan's terms before anything else (RK, 30 Nov 2026, DAN-73).
  const terms = useTermsGate();
  // Nothing but the guided setup until it is finished (RK, 29 Nov 2026).
  const gate = useSetupGate();
  const toSetup = gate === "pending" && isOwner && pathname !== SETUP_ROUTE;
  useEffect(() => {
    if (toSetup) router.replace(SETUP_ROUTE);
  }, [toSetup, router]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  if (!ready || !session || (session.mode === "remote" && !shop.snapshot && !shop.remoteError)) {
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
          signOutLabel={t(session.home === "cloud" ? "signOut" : "disconnect")}
          languageToggle={<LanguageToggle locale={locale} setLocale={setLocale} labelEn={t("langEn")} labelZh={t("langZh")} />}
        />
        <div hidden>{children}</div>
      </>
    );
  }
  if (terms.state === "checking" || gate === "checking" || toSetup) {
    return (
      <>
        <Splash />
        <div hidden>{children}</div>
      </>
    );
  }
  if (gate === "pending" && !isOwner) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-paper px-6 text-center text-ink" data-testid="setup-wait">
        <DanGlyph />
        <p className="max-w-md font-display text-2xl">{t("setupStaffWait")}</p>
        <Button variant="line" onClick={() => shop.logout()} data-testid="sign-out">
          {t(session.home === "cloud" ? "signOut" : "disconnect")}
        </Button>
      </div>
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
              {t(session.home === "cloud" ? "signOut" : "disconnect")}
            </Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
      </div>
    );
  }

  const focus = shop.persisted.focus;
  if (focus) {
    return (
      <FocusFrame session={session} focus={focus}>
        {children}
      </FocusFrame>
    );
  }

  const tillOn = shop.snapshot?.ordering.settings.till ?? true;
  // What a link shows: its name, and the name in the other language.
  // `sub`: one of the owner's views, which sit under Orders (RK, 30 Nov 2026, DAN-77).
  type Shown = { href: string; name: string; gloss: string; sub?: boolean };
  const fixed = (list: NavLink[]): Shown[] =>
    list
      .filter((link) => (isOwner || !link.ownerOnly) && (!link.cloudOnly || Boolean(session.cloudUrl)))
      .map((link) => ({ href: link.href, name: t(link.label), gloss: t(link.gloss) }));
  // The owner's views are ways of looking at the orders: they sit beneath Orders, set in from it.
  const viewLinks: Shown[] = (shop.snapshot?.views ?? []).map((view) => ({ href: viewRoute(view.id), name: viewName(view, locale), gloss: viewGloss(view, locale), sub: true }));
  const links: Shown[] = [...fixed(FIRST_LINKS), ...viewLinks, ...fixed(LINKS)];
  // On a phone, creating an order is one tap from anywhere: it sits in the bar where the till was.
  const newOrder: Shown[] = tillOn ? [{ href: CREATE_ORDER_ROUTE, name: t("navNewOrder"), gloss: t("navNewOrderZh") }] : [];
  const mobile = [...links.filter((link) => link.href === "/shop/orders"), ...newOrder, ...links.filter((link) => ["/shop/menu", "/shop/loyalty"].includes(link.href))];
  const inMore = (href: string) => href.startsWith("/shop/view/") || ["/shop/ticket", "/shop/sales", SETTINGS_ROUTE].includes(href);

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[13.75rem_minmax(0,1fr)]">
      <aside className="chrome no-print hidden border-r border-rule bg-paper text-ink md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:overflow-y-auto">
        {/* The seal: white on vermilion, as on the icon, in every theme. */}
        <Link href="/shop/orders" className="flex items-center gap-3 bg-seal px-4 py-4 text-on-seal">
          <DanGlyph height={44} />
          <span>
            <span className="block font-zh text-[10px] tracking-[0.3em] opacity-90">{t("appPun")}</span>
            <span className="block font-wordmark text-4xl leading-none">Dan</span>
          </span>
        </Link>
        <div className="border-b-[3px] border-ink px-4 pt-5 pb-4">
          <p className="font-display text-2xl leading-tight">{session.shop.name}</p>
          <p className="font-zh text-accent-ink">{session.shop.nameZh}</p>
          <p className="text-sm text-ink-soft">{session.shop.city}</p>
          <p className="mt-2 text-sm text-ink-soft" data-testid="signed-in-as">
            {t("signedInAs")}{" "}
            {/* Staff by their own name (DAN-44); the owner as the owner. */}
            <span className="font-display text-ink">{session.support ? session.staff.name : session.staff.role === "owner" ? t("roleOwner") : session.staff.name || t("roleCounter")}</span>
          </p>
        </div>
        <nav className="flex flex-col px-2 pt-3" aria-label="Dan">
          {links.map((link) => {
            const active = pathname === link.href || ((link.href === "/shop/orders" || link.href === SETTINGS_ROUTE) && pathname.startsWith(`${link.href}/`));
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                data-testid={link.sub ? "nav-view" : undefined}
                className={`flex min-h-11 items-baseline justify-between gap-3 py-2.5 pr-3 ${link.sub ? "ml-5 border-l border-rule pl-4" : "pl-3"} ${active ? "bg-ink text-paper" : "text-ink-soft hover:bg-paper-deep hover:text-ink"}`}
              >
                <span className={`font-display leading-none ${link.sub ? "text-lg" : "text-xl"}`}>{link.name}</span>
                <span className="font-zh text-xs">{link.gloss}</span>
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto space-y-2 px-4 pt-8 pb-5">
          <FocusButton label={t("focusButton")} gloss={t("focusButtonZh")} onClick={() => setFocusOpen(true)} />
          <LanguageToggle locale={locale} setLocale={setLocale} labelEn={t("langEn")} labelZh={t("langZh")} />
          {session.mode === "demo" ? (
            <Button variant="ghost" className="w-full" onClick={() => setConfirmReset(true)}>
              {t("resetDemo")}
            </Button>
          ) : null}
          <Button variant="line" className="w-full" onClick={() => shop.logout()} data-testid="sign-out">
            {t(session.home === "cloud" ? "signOut" : "disconnect")}
          </Button>
        </div>
      </aside>

      <div className="min-w-0">
        {/* The support band (DAN-62) and the header stay at the top together. */}
        <div className="no-print sticky top-0 z-20">
          <SupportBanner session={session} />
          <header className="chrome-sm no-print flex items-center justify-between gap-3 border-b border-rule bg-paper/95 px-4 py-3 text-ink backdrop-blur md:px-8">
            <div className="flex min-w-0 items-center gap-3 md:hidden">
              <DanMark size={32} />
              <div className="min-w-0">
                <p className="font-wordmark text-2xl leading-none">Dan</p>
                <p className="truncate text-sm text-ink-soft">
                  {session.shop.nameZh ? `${session.shop.name} · ${session.shop.nameZh}` : session.shop.name}
                </p>
              </div>
            </div>
            <p className="hidden font-display text-lg md:block">
              {session.shop.name}
              <span className="ml-3 font-zh text-base text-accent-ink">{session.shop.nameZh}</span>
            </p>
            <div className="flex shrink-0 items-center gap-5">
              <ConnectionStatus session={session} />
              <p className="hidden font-display text-sm tracking-[0.14em] text-ink-soft uppercase sm:block">{formatStamp(now)}</p>
            </div>
          </header>
        </div>

        {/* A new online order: the band opens and closes its own height, so the page below glides rather than jumps (DAN-57). */}
        <Collapse open={Boolean(shop.notice)} solid className="no-print">
          {shop.notice ? (
            <Link
              href={shop.notice.href ?? "/shop/orders"}
              className="flex items-baseline justify-between gap-4 border-b border-rule bg-accent px-4 py-3 text-on-accent md:px-8"
              onClick={() => shop.dismissNotice()}
            >
              <span className="font-display text-sm tracking-[0.16em] uppercase">{t("noticeOnline")}</span>
              <span className="font-display text-xl tabular-nums">
                {shop.notice.title}
                <span className="ml-3 font-body text-base">{shop.notice.detail}</span>
              </span>
            </Link>
          ) : null}
        </Collapse>

        <ServerSwitchNotice />
        <PrintStrip />

        {/* While the cloud stands in, the strip above says so; no alarm as well. */}
        {shop.remoteError && shop.servers.inUse === "shop" ? (
          <div className="no-print flex items-center justify-between gap-4 border-b border-rule px-4 py-3 md:px-8" role="alert">
            <p>{t("serverDown")}</p>
            <Button variant="line" onClick={() => void shop.retryRemote()}>
              {t("retry")}
            </Button>
          </div>
        ) : null}

        <KeyRefusedNotice />
        <CloudNotice session={session} />
        <ServerUpdateNotice session={session} />

        <main id="main" className="px-4 py-6 pb-28 md:px-8 md:py-8 md:pb-10">
          {children}
        </main>

        <nav
          className="no-print fixed inset-x-0 bottom-0 z-20 grid border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] md:hidden"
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
                className={`flex min-h-14 flex-col items-center justify-center border-t-[3px] ${active ? "border-accent text-accent-ink" : "border-transparent text-ink-soft"}`}
              >
                <span className="font-display text-sm leading-none">{link.name}</span>
                <span className="font-zh text-[10px]">{link.gloss}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className="flex min-h-14 cursor-pointer flex-col items-center justify-center border-t-[3px] border-transparent text-ink-soft"
            onClick={() => setMore(true)}
          >
            <span className="font-display text-sm leading-none">{t("navMore")}</span>
            <span className="font-zh text-[10px]">{locale === "zh-Hant" ? "More" : "更多"}</span>
          </button>
        </nav>
      </div>

      <Dialog open={more} title={t("moreTitle")} onClose={() => setMore(false)}>
        <div className="flex flex-col">
          {/* The views first, under the name of what they are views of. */}
          {viewLinks.length > 0 ? <p className="pt-1 font-display text-[0.72rem] tracking-[0.18em] text-ink-soft uppercase">{t("navOrders")}</p> : null}
          {links.filter((link) => inMore(link.href)).map((link) => (
            <Link
              key={link.href}
              href={link.href}
              data-testid={link.sub ? "nav-view" : undefined}
              className={`flex min-h-12 items-baseline justify-between border-b border-rule ${link.sub ? "pl-4" : ""}`}
              onClick={() => setMore(false)}
            >
              <span className={`font-display ${link.sub ? "text-xl" : "text-2xl"}`}>{link.name}</span>
              <span className="font-zh text-accent-ink">{link.gloss}</span>
            </Link>
          ))}
          <div className="mt-4 space-y-2">
            <FocusButton
              label={t("focusButton")}
              gloss={t("focusButtonZh")}
              onClick={() => {
                setMore(false);
                setFocusOpen(true);
              }}
            />
            <LanguageToggle locale={locale} setLocale={setLocale} labelEn={t("langEn")} labelZh={t("langZh")} />
          </div>
          {session.mode === "demo" ? (
            <Button
              variant="ghost"
              className="mt-3 w-full"
              onClick={() => {
                setMore(false);
                setConfirmReset(true);
              }}
            >
              {t("resetDemo")}
            </Button>
          ) : null}
          <Button
            variant="line"
            className="mt-2 w-full"
            onClick={() => {
              setMore(false);
              shop.logout();
            }}
          >
            {t(session.home === "cloud" ? "signOut" : "disconnect")}
          </Button>
        </div>
      </Dialog>

      <Dialog open={confirmReset} title={t("resetTitle")} onClose={() => setConfirmReset(false)}>
        <p className="text-ink-soft">{t("resetBody")}</p>
        <div className="mt-5 flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={() => setConfirmReset(false)}>
            {t("cancel")}
          </Button>
          <Button
            variant="accent"
            className="flex-1"
            onClick={() => {
              shop.resetDemo();
              setConfirmReset(false);
            }}
          >
            {t("resetAction")}
          </Button>
        </div>
      </Dialog>

      <FocusDialog open={focusOpen} onClose={() => setFocusOpen(false)} />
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
    <div className="grid grid-cols-2 border border-rule" role="group" aria-label="Language">
      <button
        type="button"
        aria-pressed={locale === "en"}
        className={`min-h-11 cursor-pointer font-display text-sm ${locale === "en" ? "bg-ink text-paper" : "text-ink-soft"}`}
        onClick={() => setLocale("en")}
      >
        {labelEn}
      </button>
      <button
        type="button"
        aria-pressed={locale === "zh-Hant"}
        className={`min-h-11 cursor-pointer font-zh text-sm ${locale === "zh-Hant" ? "bg-ink text-paper" : "text-ink-soft"}`}
        onClick={() => setLocale("zh-Hant")}
      >
        {labelZh}
      </button>
    </div>
  );
}

function FocusButton({ label, gloss, onClick }: { label: string; gloss: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-testid="focus-button"
      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 border border-ink bg-ink px-3 text-paper hover:bg-ink/90"
      onClick={onClick}
    >
      <span className="font-display text-lg leading-none">{label}</span>
      <span className="font-zh text-xs">{gloss}</span>
    </button>
  );
}
