"use client";

import { ArrowLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { kindOf, tableFeatures } from "@/lib/flows";
import { showsKitchen, showsPrinters } from "@/lib/shop-capabilities";
import { useHasPrinter } from "@/lib/use-has-printer";
import { useKitchen } from "@/lib/use-kitchen";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { setTill } from "@/lib/payments";
import { SETTINGS_ROUTE, SETTINGS_SECTIONS, settingsRoute, shownSections, showsSquarePos, squareState, stripePosState, type IntegrationState, type PosChoice, type SettingsSection } from "@/lib/settings";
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
import { Button, Dialog, buttonClass, OtherName, PageTitle, Pill } from "./ui";
import { VISITOR_SECTIONS } from "@/lib/visitor";
import { BusinessSection } from "./business-form";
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
  // An e-commerce shop's printer goes on printing, so its page stays while the shop has one (DAN-201).
  const hasPrinter = useHasPrinter(!showsPrinters(kind));
  const available = shownSections({ ai: ai === "live" || ai === "mock", tables, kitchen: showsKitchen(kind, kitchenOn), printers: showsPrinters(kind, hasPrinter) });
  const sections = visitor ? available.filter((section) => VISITOR_SECTIONS.includes(section.id)) : available;
  return (
    <div className="max-w-list" data-testid="settings-index">
      <PageTitle title={t("settingsTitle")} gloss={locale === "zh-Hant" ? "Settings" : "設定"} />
      <p className="-mt-2 mb-6 text-ink-soft">{t("settingsLede")}</p>
      {/* The language, at the top of Settings rather than in the menus (RK, 17 Dec 2026, DAN-161). */}
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 card px-card py-3.5" data-testid="settings-language">
        <span className="min-w-0 grow basis-24">
          <span className="type-sub leading-tight">{t("settingsLanguage")}</span>
          <OtherName>{t("settingsLanguageZh")}</OtherName>
        </span>
        <LanguageToggle />
      </div>
      <VisitorNote className="mb-4" />
      {visitor ? null : <ProNote />}
      {setupPending ? (
        <Link
          href={SETUP_ROUTE}
          className="mb-4 flex min-h-control items-center gap-4 rounded-panel bg-accent-soft px-5 py-4 transition-colors duration-150 hover:bg-[color-mix(in_oklab,var(--color-accent)_16%,transparent)]"
          data-testid="finish-setup-link"
        >
          <span className="min-w-0 flex-1">
            <span className="block type-sub leading-tight">{t("setupSettingsLink")}</span>
            <span className="block type-hint text-ink-soft">{t("setupSettingsLinkHint")}</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
        </Link>
      ) : null}
      <ul className="list-card">
        {sections.map((section) => (
          <li key={section.id}>
            <Link
              href={settingsRoute(section.id)}
              className="list-row flex min-h-control items-center gap-4 py-3"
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
  // Until the plan is known, neither line is true (DAN-211, text 47).
  if (plan.unknown) return null;
  return (
    <Link
      href={settingsRoute("account")}
      className="mb-4 flex min-h-control items-center gap-3 tile px-5 py-3 type-hint transition-colors duration-150 hover:bg-tint-2 active:bg-tint-3"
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
 * Settings, Shop: the shop's details, who runs it (DAN-312), its colour and
 * logo for the ordering site (DAN-92) and the constraints. The dashboard
 * itself is always in Dan's look: there is no theme.
 */
export function ShopSettings() {
  return (
    <div className="max-w-list space-y-4">
      <ShopDetailsSection />
      <BusinessSection />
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
  disabled: "integrationsDisabled",
};

/** Settings, Integrations: Stripe or Square as the shop's one POS. Uber Direct is parked (DAN-89). */
export function IntegrationsList() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloud = Boolean(session?.cloudUrl);
  const payments = usePaymentsStatus();
  const signedIn = cloud && Boolean(session?.cloudToken);
  // Stripe not answering is nothing for the owner to see to (DAN-211, text 41): it does not say "Needs attention".
  const failed = Boolean(payments.error) && !payments.down;
  const stripe: IntegrationState = failed ? "attention" : stripePosState(payments.status, signedIn);
  const square: IntegrationState = failed ? "attention" : squareState(payments.status, signedIn);
  const rows: { id: PosChoice; name: CopyKey; what: CopyKey; state: IntegrationState }[] = [
    { id: "stripe", name: "stripeName", what: "stripeWhat", state: stripe },
    ...(showsSquarePos(payments.status) ? [{ id: "square" as const, name: "squareName" as CopyKey, what: "squareWhat" as CopyKey, state: square }] : []),
  ];
  const [pending, setPending] = useState<PosChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  const rowBody = (row: (typeof rows)[number]) => (
    <>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
        <span className="min-w-0 grow basis-40">
          <span className="block type-sub leading-tight">{t(row.name)}</span>
          <span className="block type-hint text-ink-soft">{t(row.what)}</span>
        </span>
        {/* The state as a tag in its tone: green once connected, red when it needs the owner (DAN-113, DAN-191). */}
        <Pill tone={row.state === "attention" ? "accent" : row.state === "connected" ? "ok" : "quiet"} className="shrink-0" data-testid="integration-state" data-state={row.state}>
          {t(STATE_COPY[row.state])}
        </Pill>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
    </>
  );

  async function confirmSwitch() {
    if (!pending || !payments.cloudUrl || !payments.cloudToken) return;
    setBusy(true);
    setSwitchError(null);
    try {
      payments.setStatus(await setTill(payments.cloudUrl, payments.cloudToken, pending === "square" ? "square" : "none"));
      setPending(null);
    } catch (error) {
      setSwitchError(cloudMessage(error, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-list">
      <p className="mb-6 max-w-form text-ink-soft">{t("integrationsLede")}</p>
      {/* Same bilingual heading as the page title: the current language first, then the other. */}
      <h2 className="mb-4 type-section" data-testid="integrations-pos">
        {t("integrationsPos")}
        <OtherName>{t("integrationsPosZh")}</OtherName>
      </h2>
      <ul className="list-card">
        {rows.map((row) => (
          <li key={row.id}>
            {row.state === "disabled" ? (
              <button
                type="button"
                className="list-row flex min-h-control w-full items-center gap-4 py-3 text-left opacity-60"
                data-testid="integration"
                data-integration={row.id}
                data-state={row.state}
                onClick={() => {
                  setSwitchError(null);
                  setPending(row.id);
                }}
              >
                {rowBody(row)}
              </button>
            ) : (
              <Link
                href={`${settingsRoute("integrations")}/${row.id}`}
                className="list-row flex min-h-control items-center gap-4 py-3"
                data-testid="integration"
                data-integration={row.id}
                data-state={row.state}
              >
                {rowBody(row)}
              </Link>
            )}
          </li>
        ))}
      </ul>
      <Dialog
        open={pending !== null}
        title={t("integrationsSwitchTitle")}
        onClose={() => {
          if (!busy) setPending(null);
        }}
        data-testid="pos-switch-dialog"
      >
        <p className="text-ink-soft" data-testid="pos-switch-body">
          {t("integrationsSwitchBody")}
        </p>
        {switchError ? (
          <p className="notice-bad type-hint mt-3" role="alert">
            {switchError}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="accent" busy={busy} onClick={() => void confirmSwitch()} data-testid="pos-switch-confirm">
            {t("integrationsSwitchConfirm")}
          </Button>
          <Button variant="neutral" disabled={busy} onClick={() => setPending(null)} data-testid="pos-switch-cancel">
            {t("cancel")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
