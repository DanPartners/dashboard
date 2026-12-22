"use client";

import { ArrowLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { kindOf, tableFeatures } from "@/lib/flows";
import { showsKitchen, showsPrinters } from "@/lib/shop-capabilities";
import { useKitchen } from "@/lib/use-kitchen";
import { useI18n, type CopyKey } from "@/lib/i18n";
import { SETTINGS_ROUTE, SETTINGS_SECTIONS, settingsRoute, shownSections, stripeState, type IntegrationState, type SettingsSection } from "@/lib/settings";
import { SETUP_ROUTE } from "@/lib/setup";
import { useShop } from "@/lib/shop-context";
import { useSetupPending } from "@/lib/use-setup";
import { useAiMode } from "./ai-assistant";
import { usePaymentsStatus } from "./payments-view";
import { usePlan } from "./pro-feature";
import { BrandSection } from "./brand-section";
import { LanguageToggle } from "./language-toggle";
import { ShopDetailsSection } from "./shop-settings-section";
import { ConstraintsSection } from "./constraints-section";
import { buttonClass, OtherName, PageTitle, Pill } from "./ui";
import { VISITOR_SECTIONS } from "@/lib/visitor";
import { ReadOnly, useVisitor, VisitorNote } from "./visitor-view";

/**
 * Settings: one list of sections, each its own page (RK, 27 Nov 2026,
 * DAN-33). All of them are the owner's, who is the only person who signs in.
 * A demo shop's visitor sees the ones the cloud shows a visitor, to look at
 * (DAN-111).
 */
export function SettingsIndex() {
  const { t, locale } = useI18n();
  // Until the guided setup is finished, a way back to it.
  const setupPending = useSetupPending();
  const visitor = useVisitor();
  // Hidden until the cloud is known to have the assistant, so a cloud without it is unchanged.
  const ai = useAiMode();
  // A shop without table service has no table cards to print (DAN-143), and no Table bookings (DAN-162).
  const ordering = useShop().snapshot?.ordering;
  const tables = tableFeatures(ordering?.settings ?? { table: false });
  const kind = kindOf(ordering?.shopType, ordering?.settings ?? { table: false });
  const kitchenOn = Boolean(useKitchen()?.on);
  const available = shownSections({ ai: ai === "live" || ai === "mock", tables, kitchen: showsKitchen(kind, kitchenOn), printers: showsPrinters(kind, kitchenOn) });
  const sections = visitor ? available.filter((section) => VISITOR_SECTIONS.includes(section.id)) : available;
  return (
    <div className="max-w-list" data-testid="settings-index">
      <PageTitle title={t("settingsTitle")} gloss={locale === "zh-Hant" ? "Settings" : "設定"} />
      <p className="-mt-2 mb-6 text-ink-soft">{t("settingsLede")}</p>
      {/* The language, at the top of Settings rather than in the menus (RK, 17 Dec 2026, DAN-161). */}
      <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-rule px-2 py-3" data-testid="settings-language">
        <span className="min-w-0 grow basis-24">
          <span className="type-sub leading-tight">{t("settingsLanguage")}</span>
          <OtherName>{t("settingsLanguageZh")}</OtherName>
        </span>
        <LanguageToggle />
      </div>
      <VisitorNote className="mb-6" />
      {visitor ? null : <ProNote />}
      {setupPending ? (
        <Link
          href={SETUP_ROUTE}
          className="mb-6 flex min-h-control items-center gap-4 notice-strong rounded-r-row transition-colors duration-150 hover:bg-[color-mix(in_oklab,var(--color-accent)_16%,transparent)]"
          data-testid="finish-setup-link"
        >
          <span className="min-w-0 flex-1">
            <span className="block type-sub leading-tight">{t("setupSettingsLink")}</span>
            <span className="block type-hint text-ink-soft">{t("setupSettingsLinkHint")}</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
        </Link>
      ) : null}
      <ul className="divide-y divide-rule border-y border-rule">
        {sections.map((section) => (
          <li key={section.id}>
            <Link
              href={settingsRoute(section.id)}
              className="flex min-h-control items-center gap-4 rounded-row px-2 py-3 transition-colors duration-150 hover:bg-tint-1 active:bg-tint-2"
              data-testid="settings-section"
              data-section={section.id}
            >
              <span className="min-w-0 flex-1">
                <span className="block">
                  <span className="type-sub leading-tight">{t(section.label)}</span>
                  <OtherName>{t(section.gloss)}</OtherName>
                </span>
                <span className="block type-hint text-ink-soft">{t(section.id === "tables" && !tables ? "settingsTablesHintNoTables" : section.hint)}</span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * One line on Dan Pro at the top of Settings (RK, 4 Dec 2026, DAN-123),
 * leading to Account, Dan Plan (DAN-161): on Basic what Pro adds, on Pro where the own
 * address is. Not for a demo's visitor, who has no plan to change.
 */
function ProNote() {
  const { t } = useI18n();
  const plan = usePlan();
  const pro = plan.plan === "PRO";
  return (
    <Link
      href={settingsRoute("account")}
      className="mb-6 flex min-h-control items-center gap-3 rounded-row border border-rule px-3 py-2 type-hint transition-colors duration-150 hover:bg-tint-1"
      data-testid="settings-pro-note"
      data-plan={plan.plan}
    >
      <span className="min-w-0 flex-1">{t(pro ? "settingsProNotePro" : "settingsProNoteBasic")}</span>
      <ChevronRight className="size-4 shrink-0 text-ink-soft" aria-hidden />
    </Link>
  );
}

/**
 * One section's page: its title, the way back to Settings, and its settings.
 * `sub` names an integration's own page. For a demo shop's visitor, the
 * settings are there to look at, switched off (DAN-111); a section the cloud
 * does not show a visitor says so instead. Account is a visitor's for Leave
 * the demo, which works (DAN-161).
 */
export function SettingsFrame({ section, sub, children }: { section: SettingsSection; sub?: { label: CopyKey; gloss: CopyKey }; children: React.ReactNode }) {
  const { t } = useI18n();
  const visitor = useVisitor();
  const entry = SETTINGS_SECTIONS.find((candidate) => candidate.id === section)!;
  const parent = sub ? { href: settingsRoute(section), label: t(entry.label) } : { href: SETTINGS_ROUTE, label: t("settingsBack") };
  return (
    <div data-testid="settings-page" data-section={section}>
      {/* Not on paper: what prints from Settings is the sheet of QR cards, alone. */}
      <PageTitle className="no-print mb-4" title={sub ? t(sub.label) : t(entry.label)} gloss={sub ? t(sub.gloss) : t(entry.gloss)} />
      <p className="no-print mb-6">
        <Link href={parent.href} className={buttonClass("neutral")} data-testid="settings-back">
          <ArrowLeft className="size-4 shrink-0" aria-hidden />
          {parent.label}
        </Link>
      </p>
      {!visitor || section === "account" ? (
        children
      ) : VISITOR_SECTIONS.includes(section) ? (
        <>
          <VisitorNote className="mb-6" />
          {/* The table QR codes are made in this browser and change nothing in the shop. */}
          {section === "tables" ? children : <ReadOnly>{children}</ReadOnly>}
        </>
      ) : (
        <p className="max-w-form notice" role="note" data-testid="visitor-owner-only">
          {t("visitorOwnerOnly")}
        </p>
      )}
    </div>
  );
}

/**
 * Settings, Shop: the shop's details, its colour and logo for the ordering
 * site (DAN-92) and the constraints. The dashboard itself is
 * always in Dan's look: there is no theme.
 */
export function ShopSettings() {
  return (
    <div className="max-w-list">
      <ShopDetailsSection />
      <BrandSection />
      <ConstraintsSection />
    </div>
  );
}

const STATE_COPY: Record<IntegrationState, CopyKey> = {
  connected: "integrationsConnected",
  attention: "integrationsAttention",
  not_connected: "integrationsNotConnected",
  needs_cloud: "integrationsNeedCloud",
  checking: "integrationsChecking",
};

/** Settings, Integrations: Stripe, with how it stands, on its own page. Uber Direct is parked (DAN-89). */
export function IntegrationsList() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloud = Boolean(session?.cloudUrl);
  const payments = usePaymentsStatus();
  const stripe: IntegrationState = payments.error ? "attention" : stripeState(payments.status, cloud && Boolean(session?.cloudToken));
  const rows: { id: "stripe"; name: CopyKey; what: CopyKey; state: IntegrationState }[] = [{ id: "stripe", name: "stripeName", what: "stripeWhat", state: stripe }];
  return (
    <div className="max-w-list">
      <p className="mb-6 max-w-form text-ink-soft">{t("integrationsLede")}</p>
      <ul className="divide-y divide-rule border-y border-rule">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              href={`${settingsRoute("integrations")}/${row.id}`}
              className="flex min-h-control items-center gap-4 rounded-row px-2 py-3 transition-colors duration-150 hover:bg-tint-1 active:bg-tint-2"
              data-testid="integration"
              data-integration={row.id}
              data-state={row.state}
            >
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
                <span className="min-w-0 grow basis-40">
                  <span className="block type-sub leading-tight">{t(row.name)}</span>
                  <span className="block type-hint text-ink-soft">{t(row.what)}</span>
                </span>
                {/* The state as a pill: a dot in its tone, the word beside it (DAN-113). */}
                <Pill tone={row.state === "attention" ? "accent" : "quiet"} className="shrink-0" data-testid="integration-state" data-state={row.state}>
                  <span aria-hidden className={`mr-1.5 size-1.5 rounded-full ${row.state === "connected" ? "bg-ok" : row.state === "attention" ? "bg-accent" : "border border-ink-soft"}`} />
                  {t(STATE_COPY[row.state])}
                </Pill>
              </span>
              <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
