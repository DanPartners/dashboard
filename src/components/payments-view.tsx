"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { getDanTerms, type DanTerms } from "@/lib/dan-terms";
import { isDanError } from "@/lib/errors";
import { acceptTerms, connectPayments, dealSentences, getPayments, sameDeal, type Deal, type PaymentsStatus, type ShopServerStatus } from "@/lib/payments";
import { settingsRoute } from "@/lib/settings";
import { useIsOwner, useShop } from "@/lib/shop-context";
import { ShopServerSection } from "./shop-server-section";
import { TermsBox } from "./terms-gate";
import { Button } from "./ui";

/** Where Stripe sends the owner back after connecting. The cloud checks only its origin. */
export const STRIPE_RETURN = `${settingsRoute("integrations")}/stripe`;

/**
 * The shop's card payments as the Dan cloud sees them (owner only, signed in
 * to the cloud). `why` says why there is no status: no cloud, not signed in
 * to it, or it could not be reached.
 */
export function usePaymentsStatus() {
  const { t } = useI18n();
  const shop = useShop();
  const isOwner = useIsOwner();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const [status, setStatus] = useState<PaymentsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  // `t` is a new function on every render: asking again each time it changed would never stop.
  const copy = useRef(t);
  useEffect(() => {
    copy.current = t;
  });

  useEffect(() => {
    if (!isOwner || !cloudUrl || !cloudToken) return;
    let cancelled = false;
    getPayments(cloudUrl, cloudToken)
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((error: unknown) => {
        if (!cancelled) setError(cloudMessage(error, copy.current));
      });
    return () => {
      cancelled = true;
    };
  }, [isOwner, cloudUrl, cloudToken]);

  const why: CopyKey | null = !isOwner ? "paymentsOwnerOnly" : !cloudUrl ? "paymentsNeedCloud" : !cloudToken ? "paymentsSignInAgain" : null;
  return { status, setStatus, error, setError, why, cloudUrl, cloudToken };
}

/**
 * Dan's terms for shops on Settings, Subscription (DAN-73): which version the
 * owner accepted, by whom and when, and the terms in force to read again.
 * Accepting happens as the shop joins, or on the page that asks before the
 * owner carries on; here it is only on record. Nothing is shown when the
 * server cannot say (an older Dan cloud).
 */
function TermsSection({ cloudUrl, cloudToken }: { cloudUrl: string; cloudToken: string }) {
  const { t, locale } = useI18n();
  const [found, setFound] = useState<DanTerms | null>(null);
  useEffect(() => {
    let cancelled = false;
    getDanTerms(cloudUrl, cloudToken)
      .then((next) => {
        if (!cancelled) setFound(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken]);
  if (!found) return null;
  const { terms, accepted } = found;
  return (
    <section className="space-y-3" aria-labelledby="terms-title" data-testid="dan-terms">
      <h2 id="terms-title" className="font-display text-2xl">
        {t("dealTermsTitle")}
      </h2>
      <p data-testid="dan-terms-accepted">
        {accepted
          ? t("termsAcceptedLine")
              .replace("{version}", accepted.termsVersion)
              .replace("{name}", accepted.ownerName)
              .replace("{date}", new Date(accepted.acceptedAt).toLocaleDateString(locale === "zh-Hant" ? "zh-HK" : "en-GB", { timeZone: "Europe/London" }))
          : t(terms ? "termsNoneAccepted" : "termsNonePublished")}
      </p>
      {terms ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-accent-ink underline">
            {t("termsRead")} ({t("dealTermsVersion").toLowerCase()} {terms.version})
          </summary>
          <TermsBox text={terms.text} label={t("dealTermsTitle")} />
        </details>
      ) : null}
    </section>
  );
}

/**
 * Starts (or finishes) connecting the shop's Stripe account: the owner is sent
 * to Stripe, which sends them back to `returnTo` (a page of this dashboard).
 * Shared by Integrations, Stripe and the guided setup.
 */
export function StripeConnect({
  connected,
  cloudUrl,
  cloudToken,
  returnTo,
  onError,
}: {
  connected: boolean;
  cloudUrl: string;
  cloudToken: string;
  returnTo: string;
  onError: (message: string | null) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  async function connect() {
    setBusy(true);
    onError(null);
    try {
      const url = await connectPayments(cloudUrl, cloudToken, `${window.location.origin}${returnTo}`);
      window.location.assign(url);
    } catch (error) {
      onError(cloudMessage(error, t));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-xl">{connected ? t("paymentsFinish") : t("paymentsIntro")}</p>
      <Button variant="accent" disabled={busy} onClick={() => void connect()} data-testid="payments-connect">
        {connected ? t("paymentsFinishButton") : t("paymentsConnect")}
      </Button>
      <p className="max-w-xl text-sm text-ink-soft">{t("paymentsHow")}</p>
      <p className="max-w-xl text-sm text-ink-soft">{t("stripeBankLine")}</p>
    </div>
  );
}

/**
 * Integrations, Stripe: the owner connects the shop's own Stripe account, so
 * customers can pay by card on the ordering site. Money goes straight to the
 * shop's account; Stripe pays it out to the shop's bank. Dan's terms are
 * accepted under Subscription.
 */
export function StripeIntegration() {
  const { t } = useI18n();
  const { status, error, setError, why, cloudUrl, cloudToken } = usePaymentsStatus();

  let body: React.ReactNode;
  if (why) {
    body = <p className="text-ink-soft">{t(why)}</p>;
  } else if (!status) {
    body = error ? null : <p className="text-ink-soft">{t("paymentsChecking")}</p>;
  } else if (!status.available) {
    body = <p className="text-ink-soft">{t("paymentsNotAvailable")}</p>;
  } else if (status.accountReady || status.cardPayments) {
    const held = status.payoutsEnabled === false;
    body = (
      <>
        <dl className="divide-y divide-rule border-y border-rule" data-testid="stripe-state">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
            <dt className="font-display text-lg">{t("stripeCardPayments")}</dt>
            <dd data-testid="stripe-cards">
              {status.cardPayments ? (
                t("stripeOn")
              ) : (
                <Link href={settingsRoute("subscription")} className="text-accent-ink underline">
                  {t("stripeAcceptTerms")}
                </Link>
              )}
            </dd>
          </div>
          {status.payoutsEnabled !== undefined ? (
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
              <dt className="font-display text-lg">{t("stripePayouts")}</dt>
              <dd className={held ? "text-accent-ink" : undefined} data-testid="stripe-payouts">
                {held ? t("stripePayoutsHeld") : t("stripeOn")}
              </dd>
            </div>
          ) : null}
        </dl>
        {status.cardPayments ? (
          <p className="border-l-[6px] border-accent bg-paper-raised px-4 py-3" data-testid="payments-on">
            {t("paymentsOn")}
          </p>
        ) : null}
        <p className="max-w-xl">{t("stripeBankLine")}</p>
        {/* The owner's own Stripe account: Dan has no say in it and no way into it. */}
        <a href="https://dashboard.stripe.com/" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-display text-accent-ink underline" data-testid="stripe-dashboard">
          {t("stripeOpen")} ↗
        </a>
      </>
    );
  } else {
    body = cloudUrl && cloudToken ? <StripeConnect connected={status.connected} cloudUrl={cloudUrl} cloudToken={cloudToken} returnTo={STRIPE_RETURN} onError={setError} /> : null;
  }

  return (
    <div className="max-w-2xl space-y-4" data-testid="stripe-integration">
      {body}
      {error ? (
        <p className="border-l-2 border-accent pl-3 text-sm" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Subscription: what the shop has agreed with Dan. Today that is the deal on
 * card payments and Dan's terms; Dan charges nothing else (RK, 27 Nov 2026).
 */
export function SubscriptionView() {
  const { t } = useI18n();
  const { status, setStatus, error, why, cloudUrl, cloudToken } = usePaymentsStatus();
  // The shop server, when the shop has it, is something Dan charges for (DAN-35).
  const [server, setServer] = useState<ShopServerStatus | null>(null);
  const paysForServer = Boolean(server && !server.withoutPayment && (server.state === "paid" || server.state === "payment_failed" || server.state === "cancelling"));
  return (
    <div className="max-w-2xl space-y-4" data-testid="subscription">
      {why ? (
        <p className="text-ink-soft">{t(why === "paymentsOwnerOnly" ? "settingsOwnerOnly" : why)}</p>
      ) : !status ? (
        error ? null : <p className="text-ink-soft">{t("paymentsChecking")}</p>
      ) : (
        <>
          {status.accountReady && !status.cardPayments ? (
            <p className="border-l-[6px] border-accent bg-paper-raised px-4 py-3" data-testid="payments-waiting-terms">
              {t("dealCardsWait")}
            </p>
          ) : null}
          {cloudUrl && cloudToken ? <DealSection status={status} onAccepted={setStatus} cloudUrl={cloudUrl} cloudToken={cloudToken} /> : null}
          {cloudUrl && cloudToken ? <TermsSection cloudUrl={cloudUrl} cloudToken={cloudToken} /> : null}
        </>
      )}
      {paysForServer ? null : (
        <p className="font-display text-lg" data-testid="nothing-else">
          {t("subscriptionNothingElse")}
        </p>
      )}
      {!why && cloudUrl && cloudToken ? (
        <ShopServerSection cloudUrl={cloudUrl} cloudToken={cloudToken} refreshKey={status?.agreement?.acceptedAt ?? null} onStatus={setServer} />
      ) : null}
      {error ? (
        <p className="border-l-2 border-accent pl-3 text-sm" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function dealWords(deal: Deal, t: (key: CopyKey) => string, offerEnds: string | null): string {
  return dealSentences(deal, (key) => t(key), offerEnds);
}

/** "27 May 2027", in the shop's time. */
function day(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === "zh-Hant" ? "zh-HK" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }).format(new Date(iso));
}

/**
 * Dan's deal with the shop and Dan's terms: what the owner agrees to before
 * customers can pay by card. A new deal or terms are shown here; until the
 * owner accepts, the deal they last accepted applies.
 */
export function DealSection({
  status,
  onAccepted,
  cloudUrl,
  cloudToken,
}: {
  status: PaymentsStatus;
  onAccepted: (next: PaymentsStatus) => void;
  cloudUrl: string;
  cloudToken: string;
}) {
  const { t, locale } = useI18n();
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const deal = status.deal;
  if (!deal || !status.terms) {
    // Dan has published no terms yet, or the fee cannot be read (DAN-70):
    // there is nothing to accept, so say so instead of showing nothing.
    return (
      <section className="space-y-4" aria-labelledby="deal-title" data-testid="deal-not-ready">
        <h2 id="deal-title" className="font-display text-2xl">
          {t("dealTitle")}
        </h2>
        <p className="border-l-[6px] border-accent bg-paper-raised px-4 py-3">{t("dealNotReady")}</p>
      </section>
    );
  }
  const used = Math.min(status.cardOrdersPaid ?? 0, deal.freeCardOrders);
  const offer = status.offer ?? null;
  const offerEnds = offer ? day(offer.endsAt, locale) : null;
  const accepted = status.agreement;
  const terms = status.terms;

  const accept = () => {
    if (!name.trim() || !agreed) {
      setMessage(t("dealNeedNameAndTick"));
      return;
    }
    setBusy(true);
    setMessage(null);
    acceptTerms(cloudUrl, cloudToken, terms.version, deal, name)
      .then((next) => {
        onAccepted(next);
        setName("");
        setAgreed(false);
      })
      .catch((error: unknown) => setMessage(isDanError(error) && error.code === "agreement_changed" ? t("dealChanged") : cloudMessage(error, t)))
      .finally(() => setBusy(false));
  };

  return (
    <section className="space-y-4" aria-labelledby="deal-title" data-testid="deal">
      <h2 id="deal-title" className="font-display text-2xl">
        {t("dealTitle")}
      </h2>
      <p data-testid="deal-words">{dealWords(deal, t, offerEnds)}</p>
      <p className="text-sm text-ink-soft">{t("dealNoFee")}</p>
      {deal.freeCardOrders > 0 ? (
        <p className="font-display text-lg" data-testid="deal-usage">
          {t("dealUsage").replace("{used}", String(used)).replace("{free}", String(deal.freeCardOrders))}
        </p>
      ) : null}
      {offer && offer.monthUsed !== null && offer.monthEndsAt ? (
        <p className="font-display text-lg" data-testid="deal-offer-usage">
          {t("dealOfferUsage")
            .replace("{used}", String(Math.min(offer.monthUsed, offer.ordersPerMonth)))
            .replace("{offer}", String(offer.ordersPerMonth))
            .replace("{date}", day(new Date(new Date(offer.monthEndsAt).getTime() - 1).toISOString(), locale))}
        </p>
      ) : null}
      {accepted ? (
        <p className="text-sm text-ink-soft" data-testid="deal-accepted">
          {t("dealAcceptedBy")} {accepted.ownerName} ({accepted.ownerEmail}), {new Date(accepted.acceptedAt).toLocaleDateString(locale === "zh-Hant" ? "zh-HK" : "en-GB", { timeZone: "Europe/London" })} · {t("dealTermsVersion")} {accepted.termsVersion}
        </p>
      ) : null}
      {status.needsAcceptance ? (
        <div className="space-y-3 border-l-4 border-accent bg-accent/10 p-3" data-testid="deal-accept">
          <p className="font-display">{accepted ? t("dealNewToAccept") : t("dealAcceptToStart")}</p>
          {accepted && !sameDeal(accepted.deal, deal) ? (
            <p className="text-sm" data-testid="deal-until">
              {t("dealUntil")} {dealWords(accepted.deal, t, null)}
            </p>
          ) : null}
          <p className="text-sm text-ink-soft">
            {t("dealTermsVersion")} {terms.version}
          </p>
          <div className="max-h-80 overflow-y-auto border border-rule bg-paper-raised p-3 text-sm leading-relaxed whitespace-pre-line" tabIndex={0} data-testid="terms-text" aria-label={t("dealTermsTitle")}>
            {terms.text}
          </div>
          <label className="block">
            <span className="font-display text-[0.72rem] tracking-[0.18em] text-ink-soft uppercase">{t("dealYourName")}</span>
            <input className="mt-1 min-h-12 w-full max-w-sm border border-rule bg-paper-raised px-3 text-lg" value={name} maxLength={80} autoComplete="name" onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 size-5" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} data-testid="deal-agree" />
            <span>{t("dealAgree")}</span>
          </label>
          <Button variant="accent" className="min-h-12 px-6" disabled={busy} onClick={accept} data-testid="deal-accept-button">
            {t("dealAccept")}
          </Button>
          {message ? (
            <p className="border-l-2 border-accent pl-3 text-sm" role="alert">
              {message}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
