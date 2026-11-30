"use client";

import Link from "next/link";
import { useState } from "react";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { formatPence, primaryName, secondaryName } from "@/lib/format";
import { countDrafts, publishPatch, withCount } from "@/lib/drafts";
import { bankIsEmpty, byWay, composeOrdering, DEFAULT_SETUP, EMPTY_BANK, normalised, poundsText, sortCodeDisplay, type BankDetails, type OrderingSettings } from "@/lib/ordering";
import { cardStepReady, SETUP_ROUTE } from "@/lib/setup";
import { useShop } from "@/lib/shop-context";
import { BankFields, DeliveryFields, ORDER_ROWS, type Flag } from "./ordering-view";
import { DealSection, StripeConnect, usePaymentsStatus } from "./payments-view";
import { ChoiceRow, StepFrame, type SetupFlow } from "./setup-frame";
import { Button } from "./ui";
import { WayPaymentsFields } from "./way-payments";

/**
 * Step 3: how customers order and how each way is paid, as the template
 * picked in step 1 set it, for the owner to change. It saves the same
 * ordering settings as Settings, Ordering (same checks, same method).
 */
export function OrderingStep({ flow }: { flow: SetupFlow }) {
  const { t } = useI18n();
  const shop = useShop();
  const setup = shop.snapshot?.ordering ?? DEFAULT_SETUP;
  const [settings, setSettings] = useState<OrderingSettings>(setup.settings);
  const [fee, setFee] = useState(poundsText(setup.settings.deliveryFeePence));
  const [minimum, setMinimum] = useState(poundsText(setup.settings.deliveryMinimumPence));
  const [bank, setBank] = useState<BankDetails>(setup.bank ? { ...setup.bank, sortCode: sortCodeDisplay(setup.bank.sortCode) } : EMPTY_BANK);

  // The shop-wide payment switches follow each way's own payments (DAN-63).
  const set = (key: Flag, on: boolean) => setSettings((current) => normalised({ ...current, payments: byWay(current), [key]: on }));
  // Card payments are connected in the next step; until then a card-only way says it is waiting.
  const cards = usePaymentsStatus();
  const takesBank = normalised(settings).bankTransfer;

  const save = () =>
    flow.run(async () => {
      const { settings: next, bank: bankNext } = composeOrdering(settings, fee, minimum, bank, setup.uberReady);
      await shop.saveOrdering(next, bankNext ?? EMPTY_BANK);
      await flow.leave("continue", next.stripe);
    });

  const rows = (list: typeof ORDER_ROWS) =>
    list.map((row) => {
      // Uber Direct is offered only while the shop's Uber account is connected.
      if (row.key === "uberDirect" && !setup.uberReady) return null;
      return <ChoiceRow key={row.key} id={`setup-${row.key}`} checked={settings[row.key]} onChange={(on) => set(row.key, on)} label={t(row.label)} hint={t(row.hint)} />;
    });

  return (
    <StepFrame step="ordering" title={t("setupOrderingTitle")} lede={t("setupOrderingLede")} flow={flow} onContinue={() => void save()} form>
      <fieldset className="space-y-2">
        <legend className="mb-2 font-display text-2xl">{t("orderingMethods")}</legend>
        {rows(ORDER_ROWS)}
        {setup.uberReady ? null : (
          <p className="text-sm text-ink-soft" data-testid="setup-uber-later">
            {t("setupUberLater")}
          </p>
        )}
        {settings.delivery ? (
          <div className="pt-2">
            <DeliveryFields fee={fee} minimum={minimum} onFee={setFee} onMinimum={setMinimum} />
          </div>
        ) : null}
      </fieldset>
      <section className="space-y-2">
        <h3 className="font-display text-2xl">{t("waysPayTitle")}</h3>
        <p className="text-sm text-ink-soft">{t("waysPayLede")}</p>
        <WayPaymentsFields
          idPrefix="setup"
          settings={settings}
          cardReady={cards.status?.cardPayments ?? false}
          bankReady={!bankIsEmpty(bank)}
          onChange={(payments) => setSettings((current) => normalised({ ...current, payments }))}
        />
        {takesBank ? (
          <div className="space-y-3 pt-2" data-testid="setup-bank">
            <p className="text-sm text-ink-soft">{t("bankHint")}</p>
            <BankFields bank={bank} onChange={setBank} />
          </div>
        ) : null}
      </section>
    </StepFrame>
  );
}

/**
 * Step 4, only when card was ticked: Dan's terms and deal, then Stripe. The
 * deal section and the Stripe connect are the ones Settings uses. Stripe
 * returns the owner to the setup, which opens on this step (saved already).
 */
export function PaymentsStep({ flow }: { flow: SetupFlow }) {
  const { t } = useI18n();
  const { status, setStatus, error, setError, why, cloudUrl, cloudToken } = usePaymentsStatus();
  const ready = status ? cardStepReady(status) : false;

  let body: React.ReactNode;
  if (why) {
    body = <p className="text-ink-soft">{t(why)}</p>;
  } else if (!status) {
    body = error ? null : <p className="text-ink-soft">{t("paymentsChecking")}</p>;
  } else if (!status.available) {
    body = <p className="text-ink-soft">{t("paymentsNotAvailable")}</p>;
  } else if (!status.deal || !status.terms) {
    // Dan has not finished setting up card payments (no deal or terms to
    // accept yet): nothing the owner can do here, so say so and point to Skip.
    body = (
      <p className="border-l-[6px] border-accent bg-paper-raised px-4 py-3" data-testid="setup-payments-not-ready">
        {t("setupPaymentsNotReady")}
      </p>
    );
  } else {
    // An older cloud does not say whether the account is ready: connected is all it knows.
    const stripeReady = status.cardPayments || (status.accountReady ?? status.connected);
    body = (
      <div className="space-y-6">
        <p className="border-l-[6px] border-accent bg-paper-raised px-4 py-3" data-testid="setup-terms-state">
          {status.needsAcceptance ? t("setupPaymentsTermsFirst") : t("setupPaymentsTermsDone")}
        </p>
        {cloudUrl && cloudToken ? <DealSection status={status} onAccepted={setStatus} cloudUrl={cloudUrl} cloudToken={cloudToken} /> : null}
        {status.needsAcceptance ? null : stripeReady ? (
          <p className="border-l-[6px] border-ink bg-paper-raised px-4 py-3" data-testid="setup-stripe-ready">
            {t("setupPaymentsReady")}
          </p>
        ) : (
          <div className="space-y-3" data-testid="setup-stripe">
            <p className="font-display text-xl">{t("setupPaymentsConnectNext")}</p>
            {status.connected ? <p className="text-sm text-ink-soft">{t("setupPaymentsPending")}</p> : null}
            {cloudUrl && cloudToken ? <StripeConnect connected={status.connected} cloudUrl={cloudUrl} cloudToken={cloudToken} returnTo={SETUP_ROUTE} onError={setError} /> : null}
          </div>
        )}
      </div>
    );
  }

  return (
    <StepFrame step="payments" title={t("setupPaymentsTitle")} lede={t("setupPaymentsLede")} flow={flow} onContinue={() => void flow.run(() => flow.leave("continue"))} canContinue={ready}>
      {body}
      {error ? (
        <p className="border-l-2 border-accent pl-3 text-sm" role="alert">
          {error}
        </p>
      ) : null}
    </StepFrame>
  );
}

/**
 * Step 5: the shop's starter items, all drafts. Publish and Unpublish are the
 * Menu screen's own change (`updateItem` with `draft`), Delete is its remove.
 */
export function ItemsStep({ flow }: { flow: SetupFlow }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const items = [...(shop.snapshot?.items ?? [])].sort((a, b) => a.number - b.number);
  const published = items.length - countDrafts(items);
  const [pending, setPending] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const change = async (id: string, work: () => Promise<void>) => {
    setPending(id);
    flow.setError(null);
    try {
      await work();
      setConfirming(null);
    } catch (error) {
      flow.setError(cloudMessage(error, t));
    } finally {
      setPending(null);
    }
  };

  return (
    <StepFrame step="items" title={t("setupItemsTitle")} lede={t("setupItemsLede")} flow={flow} onContinue={() => void flow.run(() => flow.leave("continue"))}>
      {items.length === 0 ? (
        <p className="border-y border-rule py-6 text-ink-soft" data-testid="setup-items-empty">
          {t("setupItemsEmpty")}
        </p>
      ) : (
        <div>
          <p className="mb-2 font-display text-lg" role="status" data-testid="setup-items-count">
            {t("setupItemsCount").replace("{published}", String(published)).replace("{total}", String(items.length))}
          </p>
          <ul className="divide-y divide-rule border-y border-rule" data-testid="setup-items">
            {items.map((item) => {
              const name = primaryName(item.nameEn, item.nameZh, locale);
              const other = secondaryName(item.nameEn, item.nameZh, locale);
              const working = pending === item.id;
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid="setup-item" data-draft={item.draft}>
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-display text-lg leading-tight">{name}</span>
                      {other ? <span className="font-zh text-sm text-ink-soft">{other}</span> : null}
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
                      <span>{formatPence(item.pricePence)}</span>
                      <span
                        className={`border px-1.5 font-display text-xs tracking-[0.14em] uppercase ${item.draft ? "border-accent-ink text-accent-ink" : "border-ink text-ink"}`}
                        data-testid="setup-item-state"
                      >
                        {item.draft ? t("menuDraft") : t("setupItemsPublished")}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant={item.draft ? "accent" : "line"}
                      disabled={working || flow.busy}
                      aria-label={`${item.draft ? t("menuPublish") : t("menuUnpublish")} ${item.number} ${item.nameEn}`}
                      data-testid="setup-publish"
                      onClick={() => void change(item.id, () => shop.updateItem(item.id, publishPatch(item)))}
                    >
                      {item.draft ? t("menuPublish") : t("menuUnpublish")}
                    </Button>
                    {confirming === item.id ? (
                      <>
                        <Button
                          type="button"
                          variant="ink"
                          disabled={working || flow.busy}
                          data-testid="setup-delete-confirm"
                          onClick={() => void change(item.id, () => shop.editMenu((client) => client.deleteMenuItem(item.id)))}
                        >
                          {t("setupItemsDeleteSure")}
                        </Button>
                        <Button type="button" variant="ghost" disabled={working} onClick={() => setConfirming(null)}>
                          {t("setupItemsKeep")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="line"
                        disabled={working || flow.busy}
                        aria-label={`${t("setupItemsDelete")} ${item.number} ${item.nameEn}`}
                        data-testid="setup-delete"
                        onClick={() => setConfirming(item.id)}
                      >
                        {t("setupItemsDelete")}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {countDrafts(items) > 0 ? (
            <p className="mt-3 text-sm text-ink-soft" data-testid="setup-items-drafts">
              {withCount(t(countDrafts(items) === 1 ? "menuDraftsNoticeOne" : "menuDraftsNotice"), countDrafts(items))}
            </p>
          ) : null}
        </div>
      )}
      <p>
        <Link href="/shop/menu" className="inline-flex min-h-11 items-center font-display text-lg text-accent-ink underline" data-testid="setup-edit-menu">
          {t("setupItemsEdit")} ›
        </Link>
      </p>
    </StepFrame>
  );
}
