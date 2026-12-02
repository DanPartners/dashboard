"use client";

import { useState } from "react";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { bankIsEmpty, byWay, composeOrdering, DEFAULT_SETUP, EMPTY_BANK, normalised, poundsText, sortCodeDisplay, type BankDetails, type OrderingSettings } from "@/lib/ordering";
import { useIsOwner, useShop } from "@/lib/shop-context";
import Link from "next/link";
import { settingsRoute } from "@/lib/settings";
import { Button, TextField } from "./ui";
import { OpenSwitch } from "./open-switch";
import { usePaymentsStatus } from "./payments-view";
import { WayPaymentsFields } from "./way-payments";

export type Flag = Exclude<keyof OrderingSettings, "deliveryFeePence" | "deliveryMinimumPence" | "payments">;

/**
 * The switch beside the way of service: delivery by the shop's own driver.
 * Uber Direct is parked (DAN-89): Dan books no couriers. The till switch is
 * gone: New order is always there (DAN-91).
 */
export const ORDER_ROWS: { key: Flag; label: CopyKey; hint: CopyKey }[] = [
  { key: "delivery", label: "methodDelivery", hint: "methodDeliveryHint" },
];

/**
 * How customers get their order: collection or table service, one of them
 * (RK, 1 Dec 2026, DAN-89). Delivery is its own switch beside it.
 */
function ServiceChoice({ settings, disabled = false, onChange, idPrefix }: { settings: OrderingSettings; disabled?: boolean; onChange: (service: "collection" | "table") => void; idPrefix: string }) {
  const { t } = useI18n();
  const options = [
    { id: "collection" as const, label: t("serviceCollection"), hint: t("serviceCollectionHint"), on: settings.collection && !settings.table },
    { id: "table" as const, label: t("serviceTable"), hint: t("serviceTableHint"), on: settings.table },
  ];
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2" data-testid="service-choice" data-service={settings.table ? "table" : "collection"}>
      <legend className="sr-only">{t("serviceTitle")}</legend>
      {options.map((option) => (
        <label
          key={option.id}
          className={`flex cursor-pointer flex-col border-2 p-4 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${option.on ? "border-ink bg-paper-deep" : "border-rule bg-paper-raised"} ${disabled ? "cursor-not-allowed opacity-70" : ""}`}
          data-testid={`service-${option.id}`}
        >
          <span className="flex items-center gap-3 type-sub leading-tight">
            <input type="radio" name={`${idPrefix}-service`} value={option.id} checked={option.on} disabled={disabled} onChange={() => onChange(option.id)} className="size-5 shrink-0" />
            {option.label}
          </span>
          <span className="mt-2 block type-hint text-ink-soft">{option.hint}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** The settings with one way of service on and the other off. */
function withService(settings: OrderingSettings, service: "collection" | "table"): OrderingSettings {
  return normalised({ ...settings, payments: byWay(settings), table: service === "table", collection: service === "collection" });
}


/** The delivery fee and the minimum order, as pounds typed in two fields. */
export function DeliveryFields({ fee, minimum, disabled = false, onFee, onMinimum }: { fee: string; minimum: string; disabled?: boolean; onFee: (value: string) => void; onMinimum: (value: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField name="delivery-fee" label={t("deliveryFee")} inputMode="decimal" value={fee} disabled={disabled} hint={t("deliveryMoneyHint")} onChange={(event) => onFee(event.target.value)} />
      <TextField name="delivery-minimum" label={t("deliveryMinimum")} inputMode="decimal" value={minimum} disabled={disabled} onChange={(event) => onMinimum(event.target.value)} />
    </div>
  );
}

/** The shop's bank details, as four fields. */
export function BankFields({ bank, disabled = false, onChange }: { bank: BankDetails; disabled?: boolean; onChange: (bank: BankDetails) => void }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField name="bank-name" label={t("bankName")} value={bank.accountName} disabled={disabled} autoComplete="off" onChange={(event) => onChange({ ...bank, accountName: event.target.value })} />
      <TextField name="bank-prefix" label={t("bankPrefix")} value={bank.referencePrefix} disabled={disabled} autoComplete="off" hint={t("bankPrefixHint")} onChange={(event) => onChange({ ...bank, referencePrefix: event.target.value })} />
      <TextField name="bank-sort-code" label={t("bankSortCode")} inputMode="numeric" value={bank.sortCode} disabled={disabled} autoComplete="off" placeholder="12-34-56" onChange={(event) => onChange({ ...bank, sortCode: event.target.value })} />
      <TextField name="bank-account" label={t("bankAccount")} inputMode="numeric" value={bank.accountNumber} disabled={disabled} autoComplete="off" placeholder="12345678" onChange={(event) => onChange({ ...bank, accountNumber: event.target.value })} />
    </div>
  );
}

/**
 * Whether customers see the estimated wait on their order's page (DAN-58):
 * about how long, and how many orders are ahead, learned from the orders
 * moved on to the last column. Saved at once, like open and closed, and off
 * until the owner turns it on. A cloud from before has no such switch, so
 * none is shown.
 */
function WaitSwitch() {
  const { t } = useI18n();
  const shop = useShop();
  const isOwner = useIsOwner();
  const shown = shop.snapshot?.ordering.showWait;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  if (shown === undefined) return null;
  const flip = () => {
    setBusy(true);
    setFailed(null);
    void shop
      .setShowWait(!shown)
      .catch((error: unknown) => setFailed(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  return (
    <section aria-labelledby="ordering-wait" className="mb-section" data-testid="wait-setting">
      <h2 id="ordering-wait" className="type-section">
        {t("waitTitle")}
      </h2>
      <div className="mt-2 flex items-center justify-between gap-4 border-y border-rule py-3">
        <div className="min-w-0">
          <p className="type-sub">{t("waitShow")}</p>
          <p className="type-hint text-ink-soft">{t("waitShowHint")}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={shown}
          aria-label={t("waitShow")}
          disabled={!isOwner || busy}
          data-testid="switch-show-wait"
          className={`relative h-control w-20 shrink-0 cursor-pointer border transition-colors active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${shown ? "border-ink bg-ink" : "border-rule bg-paper-deep"}`}
          onClick={flip}
        >
          <span className={`absolute top-1 size-8 bg-paper transition-[left] ${shown ? "left-[calc(100%-2.25rem)]" : "left-1"}`} aria-hidden />
        </button>
      </div>
      {failed ? (
        <p className="mt-2 notice text-accent-ink" role="alert">
          {failed}
        </p>
      ) : null}
    </section>
  );
}

/**
 * The owner chooses how the shop takes orders and payment. The counter PIN
 * sees the same screen, read-only, as with the theme.
 */
export function OrderingView() {
  const { t } = useI18n();
  const shop = useShop();
  const isOwner = useIsOwner();
  const setup = shop.snapshot?.ordering ?? DEFAULT_SETUP;
  const [settings, setSettings] = useState<OrderingSettings>(setup.settings);
  const [fee, setFee] = useState(poundsText(setup.settings.deliveryFeePence));
  const [minimum, setMinimum] = useState(poundsText(setup.settings.deliveryMinimumPence));
  const [bank, setBank] = useState<BankDetails>(setup.bank ? { ...setup.bank, sortCode: sortCodeDisplay(setup.bank.sortCode) } : EMPTY_BANK);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  // The shop-wide payment switches follow each way's own payments (DAN-63).
  const toggle = (key: Flag) => setSettings((current) => normalised({ ...current, payments: byWay(current), [key]: !current[key] }));
  const delivering = settings.delivery;
  const showBank = normalised(settings).bankTransfer || !bankIsEmpty(setup.bank);

  const save = () => {
    setMessage(null);
    try {
      const { settings: next, bank: bankNext } = composeOrdering(settings, fee, minimum, bank, setup.uberReady);
      setBusy(true);
      void shop
        .saveOrdering(next, bankNext ?? EMPTY_BANK)
        .then(() => setMessage({ text: t("orderingSaved"), failed: false }))
        .catch((error: unknown) => setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined), failed: true }))
        .finally(() => setBusy(false));
    } catch (error) {
      setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t), failed: true });
    }
  };

  // Card payments need Stripe connected (Integrations). Only the owner, signed in to the cloud, can ask.
  const payments = usePaymentsStatus();
  const stripeMissing = payments.status ? !payments.status.cardPayments : false;

  const rows = (list: typeof ORDER_ROWS) =>
    list.map((row) => {
      return (
        <li key={row.key} className="flex items-center justify-between gap-4 py-3">
          <div className="min-w-0">
            <p className="type-sub">{t(row.label)}</p>
            <p className="type-hint text-ink-soft">{t(row.hint)}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings[row.key]}
            aria-label={t(row.label)}
            disabled={!isOwner}
            data-testid={`switch-${row.key}`}
            className={`relative h-control w-20 shrink-0 cursor-pointer border transition-colors active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${settings[row.key] ? "border-ink bg-ink" : "border-rule bg-paper-deep"}`}
            onClick={() => toggle(row.key)}
          >
            <span className={`absolute top-1 size-8 bg-paper transition-[left] ${settings[row.key] ? "left-[calc(100%-2.25rem)]" : "left-1"}`} aria-hidden />
          </button>
        </li>
      );
    });

  return (
    <div className="max-w-list">
      <p className="mb-6 text-ink-soft">{t("orderingLede")}</p>
      {!isOwner ? (
        <p className="mb-6 notice" data-testid="ordering-owner-only">
          {t("orderingOwnerOnly")}
        </p>
      ) : null}

      {/* Open or closed: the same switch as under the shop's name (DAN-88). */}
      <div className="mb-section border-y border-rule py-3">
        <OpenSwitch place="settings" />
      </div>

      {/* The estimated wait customers see (DAN-58): saved at once too. */}
      <WaitSwitch />

      <section aria-labelledby="ordering-methods">
        <h2 id="ordering-methods" className="type-section">
          {t("serviceTitle")}
        </h2>
        <div className="mt-2">
          <ServiceChoice idPrefix="ordering" settings={settings} disabled={!isOwner} onChange={(service) => setSettings((current) => withService(current, service))} />
        </div>
        <ul className="mt-stack divide-y divide-rule border-y border-rule">{rows(ORDER_ROWS)}</ul>
        {delivering ? (
          <div className="mt-4">
            <DeliveryFields fee={fee} minimum={minimum} disabled={!isOwner} onFee={setFee} onMinimum={setMinimum} />
          </div>
        ) : null}
      </section>

      <section aria-labelledby="ordering-payments" className="mt-section">
        <h2 id="ordering-payments" className="type-section">
          {t("waysPayTitle")}
        </h2>
        <p className="mt-1 mb-3 type-hint text-ink-soft">{t("waysPayLede")}</p>
        <WayPaymentsFields
          idPrefix="ordering"
          settings={settings}
          disabled={!isOwner}
          cardReady={!stripeMissing}
          bankReady={!bankIsEmpty(bank)}
          onChange={(payments) => setSettings((current) => normalised({ ...current, payments }))}
        />
        {/* Card is ticked somewhere but Stripe is not connected: the way to connect it. */}
        {stripeMissing && normalised(settings).stripe ? (
          <Link href={`${settingsRoute("integrations")}/stripe`} className="mt-2 inline-flex min-h-control items-center text-sm text-accent-ink underline" data-testid="connect-stripe">
            {t("orderingConnectStripe")} ›
          </Link>
        ) : null}
      </section>

      {showBank ? (
        <section aria-labelledby="ordering-bank" className="mt-section" data-testid="bank-details">
          <h2 id="ordering-bank" className="type-section">
            {t("bankTitle")}
          </h2>
          <p className="mt-1 mb-4 type-hint text-ink-soft">{t("bankHint")}</p>
          <BankFields bank={bank} disabled={!isOwner} onChange={setBank} />
        </section>
      ) : null}

      {message ? (
        <p className={`mt-6 notice ${message.failed ? "text-accent-ink" : "border-ok"}`} role={message.failed ? "alert" : "status"} data-testid="ordering-message">
          {message.text}
        </p>
      ) : null}
      {isOwner ? (
        <Button variant="accent" className="mt-6 min-h-control px-4" disabled={busy} onClick={save}>
          {t("orderingSave")}
        </Button>
      ) : null}
    </div>
  );
}
