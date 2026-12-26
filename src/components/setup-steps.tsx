"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { countDrafts, withCount } from "@/lib/drafts";
import { kindOf } from "@/lib/flows";
import { bankOnPage, bankIsEmpty, byWay, composeOrdering, DEFAULT_SETUP, EMPTY_BANK, normalised, poundsText, sortCodeDisplay, type BankDetails, type OrderingSettings } from "@/lib/ordering";
import { shownOrderWays } from "@/lib/shop-capabilities";
import { ADD_BY_HAND, ADD_BY_IMPORT } from "@/lib/menu-add";
import { cardStepReady, SETUP_ROUTE } from "@/lib/setup";
import { useShop } from "@/lib/shop-context";
import { MenuWays } from "./menu-ways";
import { BankFields, DeliveryFields, ORDER_ROWS, type Flag } from "./ordering-view";
import { DealSection, StripeConnect, TillPicker, usePaymentsStatus } from "./payments-view";
import { ChoiceRow, StepFrame, type SetupFlow } from "./setup-frame";
import { SquarePanel } from "./square-integration";
import { WayPaymentsFields } from "./way-payments";
import { Button } from "./ui";

/**
 * Step 3: how customers get their order (collection, table service and
 * delivery, each on alone or together, DAN-143) and how each way is paid, as
 * the kind of shop picked in step 1 started them, for the owner to change.
 * It saves the same ordering settings as Settings, Ordering (same checks,
 * same method).
 */
export function OrderingStep({ flow }: { flow: SetupFlow }) {
  const { t } = useI18n();
  const shop = useShop();
  const setup = shop.snapshot?.ordering ?? DEFAULT_SETUP;
  const kind = kindOf(setup.shopType, setup.settings);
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
      // The bank boxes show only while bank transfer is ticked: off the page they are not checked, and the saved details stay (DAN-211, text 46).
      const { settings: next, bank: bankNext } = composeOrdering(settings, fee, minimum, bankOnPage(takesBank, bank, setup.bank), setup.uberReady);
      await shop.saveOrdering(next, takesBank ? (bankNext ?? EMPTY_BANK) : undefined);
      await flow.leave("continue", next.stripe);
    });

  const rows = (list: typeof ORDER_ROWS) =>
    list.map((row) => <ChoiceRow key={row.key} id={`setup-${row.key}`} checked={settings[row.key]} onChange={(on) => set(row.key, on)} label={t(row.label)} hint={t(row.hint)} />);

  return (
    <StepFrame step="ordering" title={t("setupOrderingTitle")} lede={t("setupOrderingLede")} flow={flow} onContinue={() => void save()} form>
      <fieldset className="space-y-2">
        <legend className="mb-2 type-sub">{t("serviceTitle")}</legend>
        {rows(ORDER_ROWS.filter((row) => shownOrderWays(kind, settings).includes(row.key as "collection" | "table" | "delivery")))}
        {settings.delivery ? (
          <div className="pt-2">
            <DeliveryFields fee={fee} minimum={minimum} onFee={setFee} onMinimum={setMinimum} />
          </div>
        ) : null}
      </fieldset>
      <section className="section-card space-y-2">
        <h3 className="type-sub">{t("waysPayTitle")}</h3>
        <p className="type-hint text-ink-soft">{t("waysPayLede")}</p>
        <WayPaymentsFields
          idPrefix="setup"
          settings={settings}
          cardReady={cards.status?.cardPayments ?? false}
          bankReady={!bankIsEmpty(bank)}
          tablePaysAtEnd={shop.snapshot?.ordering.tablePaysAtEnd ?? false}
          onChange={(payments) => setSettings((current) => normalised({ ...current, payments }))}
        />
        {takesBank ? (
          <div className="space-y-stack pt-2" data-testid="setup-bank">
            <p className="type-hint text-ink-soft">{t("bankHint")}</p>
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
  // Square sends the owner back here too (DAN-243).
  const payments = usePaymentsStatus(true);
  const { status, setStatus, error, setError, why, cloudUrl, cloudToken, reload } = payments;
  // Stripe has everything and is checking it: the owner has nothing left to do here, and goes on (DAN-211, text 41).
  const checking = Boolean(status && !status.needsAcceptance && status.till !== "square" && status.stripeStage === "checking");
  const ready = status ? cardStepReady(status) || checking : false;

  let body: React.ReactNode;
  if (why) {
    body = <p className="text-ink-soft">{t(why)}</p>;
  } else if (!status) {
    body = error ? null : <p className="text-ink-soft">{t("integrationsChecking")}</p>;
  } else if (status.till === "square" ? !status.squareAvailable : !status.available) {
    body = <p className="text-ink-soft">{status.till === "square" ? t("squareNotAvailable") : t("paymentsNotAvailable")}</p>;
  } else if (!status.deal || !status.terms) {
    // Dan has not finished setting up card payments (no deal or terms to
    // accept yet): nothing the owner can do here, so say so and point to Skip.
    body = (
      <p className="notice-strong" data-testid="setup-payments-not-ready">
        {t("setupPaymentsNotReady")}
      </p>
    );
  } else {
    // An older cloud does not say whether the account is ready: connected is all it knows.
    const stripeReady = status.cardPayments || (status.accountReady ?? status.connected);
    body = (
      <div className="space-y-6">
        {cloudUrl && cloudToken ? <TillPicker status={status} cloudUrl={cloudUrl} cloudToken={cloudToken} onChanged={setStatus} onError={setError} /> : null}
        <p className="notice-strong" data-testid="setup-terms-state">
          {status.needsAcceptance ? t("setupPaymentsTermsFirst") : t("setupPaymentsTermsDone")}
        </p>
        {cloudUrl && cloudToken ? <DealSection status={status} onAccepted={setStatus} onChanged={reload} cloudUrl={cloudUrl} cloudToken={cloudToken} /> : null}
        {status.needsAcceptance ? null : status.till === "square" ? (
          status.squareReady ? (
            <p className="notice-ok" data-testid="setup-square-ready">
              {t("squareOn")}
            </p>
          ) : (
            <SquarePanel payments={payments} returnTo={SETUP_ROUTE} />
          )
        ) : stripeReady ? (
          <p className="notice-ok" data-testid="setup-stripe-ready">
            {t("setupPaymentsReady")}
          </p>
        ) : (
          <div className="space-y-stack" data-testid="setup-stripe">
            <p className="type-sub">{t("setupPaymentsConnectNext")}</p>
            {status.connected && !checking ? <p className="type-hint text-ink-soft">{t("setupPaymentsPending")}</p> : null}
            {cloudUrl && cloudToken ? <StripeConnect connected={status.connected} stage={status.stripeStage} cloudUrl={cloudUrl} cloudToken={cloudToken} returnTo={SETUP_ROUTE} onError={setError} /> : null}
          </div>
        )}
      </div>
    );
  }

  return (
    <StepFrame step="payments" title={t("setupPaymentsTitle")} lede={t("setupPaymentsLede")} flow={flow} onContinue={() => void flow.run(() => flow.leave("continue"))} whyNot={!ready && t("whyCardReady")}>
      {body}
      {error ? (
        <p className="notice-bad type-hint" role="alert">
          {error}
        </p>
      ) : null}
    </StepFrame>
  );
}

/**
 * Step 5: what the shop sells. Every shop starts with no items (DAN-93), so
 * this step offers the three ways to add them (DAN-220). Importing a file and
 * typing them in are done on the Menu screen: choosing one finishes the setup,
 * whose last step this is, and opens it there. Items the shop already has are
 * counted here.
 */
export function ItemsStep({ flow }: { flow: SetupFlow }) {
  const { t } = useI18n();
  const shop = useShop();
  const items = shop.snapshot?.items ?? [];
  const drafts = countDrafts(items);

  return (
    <StepFrame step="items" title={t("setupItemsTitle")} lede={t(items.length === 0 ? "setupItemsLede" : "setupItemsInLede")} flow={flow} onContinue={() => void flow.run(() => flow.leave("continue"))}>
      {items.length === 0 ? (
        <MenuWays busy={flow.busy} onImport={() => void flow.finish(ADD_BY_IMPORT)} onType={() => void flow.finish(ADD_BY_HAND)} />
      ) : (
        <div className="card p-card">
          <p className="type-sub" role="status" data-testid="setup-items-count">
            {t("setupItemsCount")
              .replace("{published}", String(items.length - drafts))
              .replace("{total}", String(items.length))}
          </p>
          {drafts > 0 ? (
            <p className="mt-1 type-hint text-ink-soft" data-testid="setup-items-drafts">
              {withCount(t(drafts === 1 ? "menuDraftsNoticeOne" : "menuDraftsNotice"), drafts)}
            </p>
          ) : null}
          <Button type="button" variant="neutral" className="mt-4" busy={flow.busy} onClick={() => void flow.finish("/shop/menu")} data-testid="setup-edit-menu">
            {t("setupItemsEdit")}
          </Button>
        </div>
      )}
    </StepFrame>
  );
}
