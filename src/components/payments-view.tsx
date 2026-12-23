"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { getDanTerms, type DanTerms } from "@/lib/dan-terms";
import { isDanError } from "@/lib/errors";
import { acceptTerms, connectPayments, connectSquare, dealSentences, disconnectSquare, getPayments, sameDeal, setSquareLocation, setTill, type Deal, type PaymentsStatus } from "@/lib/payments";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { TermsBox } from "./terms-gate";
import { Button, buttonClass } from "./ui";
import { PlanSection } from "./pro-feature";
import { isVisitor } from "@/lib/visitor";

/** Where Stripe sends the owner back after connecting. The cloud checks only its origin. */
export const STRIPE_RETURN = `${settingsRoute("integrations")}/stripe`;

/**
 * The shop's card payments as the Dan cloud sees them. `why` says why there
 * is no status: no sign-in to the cloud, or a demo shop's visitor's.
 * `error`: it could not be reached.
 */
export function usePaymentsStatus() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  // Card payments are the owner's account: the cloud does not show them to a demo's visitor (DAN-111).
  const visitor = isVisitor(session);
  const cloudUrl = visitor ? null : (session?.cloudUrl ?? null);
  const cloudToken = visitor ? null : (session?.cloudToken ?? null);
  const [status, setStatus] = useState<PaymentsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  // `t` is a new function on every render: asking again each time it changed would never stop.
  const copy = useRef(t);
  useEffect(() => {
    copy.current = t;
  });

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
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
  }, [cloudUrl, cloudToken]);

  const why: CopyKey | null = !cloudUrl || !cloudToken ? "paymentsNeedCloud" : null;
  return { status, setStatus, error, setError, why, cloudUrl, cloudToken };
}

/**
 * Dan's terms for shops on Settings, Account, Dan Plan (DAN-73): which version the
 * owner accepted, by whom and when, and the terms in force to read again.
 * Accepting happens as the shop joins, or on the page that asks before the
 * owner carries on; here it is only on record. Nothing is shown when the
 * server cannot say (an older Dan cloud).
 */
function TermsSection({ cloudUrl, cloudToken, sub = false }: { cloudUrl: string; cloudToken: string; sub?: boolean }) {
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
    <section className="space-y-stack" aria-labelledby="terms-title" data-testid="dan-terms">
      <PartTitle id="terms-title" sub={sub}>
        {t("dealTermsTitle")}
      </PartTitle>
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
          <summary className="min-h-control cursor-pointer py-2 underline underline-offset-4">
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
    <div className="space-y-stack">
      <p className="max-w-form">{connected ? t("paymentsFinish") : t("paymentsIntro")}</p>
      <Button variant="accent" disabled={busy} onClick={() => void connect()} data-testid="payments-connect">
        {connected ? t("paymentsFinishButton") : t("paymentsConnect")}
      </Button>
      <p className="max-w-form type-hint text-ink-soft">{t("paymentsHow")}</p>
      <p className="max-w-form type-hint text-ink-soft">{t("stripeBankLine")}</p>
    </div>
  );
}

/**
 * Integrations, Stripe: the owner connects the shop's own Stripe account, so
 * customers can pay by card on the ordering site. Money goes straight to the
 * shop's account; Stripe pays it out to the shop's bank. Dan's terms are
 * accepted under Account, Dan Plan.
 */
export function StripeIntegration() {
  const { t } = useI18n();
  const { status, error, setError, why, cloudUrl, cloudToken } = usePaymentsStatus();

  let body: React.ReactNode;
  if (why) {
    body = <p className="text-ink-soft">{t(why)}</p>;
  } else if (!status) {
    body = error ? null : <p className="text-ink-soft">{t("paymentsChecking")}</p>;
  } else if (status.till === "square") {
    body = (
      <p className="text-ink-soft" data-testid="stripe-disabled">
        {t("stripeDisabledHint")}
      </p>
    );
  } else if (!status.available) {
    body = <p className="text-ink-soft">{t("paymentsNotAvailable")}</p>;
  } else if (status.accountReady || status.cardPayments) {
    const held = status.payoutsEnabled === false;
    body = (
      <>
        <dl className="list-card" data-testid="stripe-state">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
            <dt className="type-sub">{t("stripeCardPayments")}</dt>
            <dd data-testid="stripe-cards">
              {status.cardPayments ? (
                t("stripeOn")
              ) : (
                <Link href={settingsRoute("account")} className="underline underline-offset-4">
                  {t("stripeAcceptTerms")}
                </Link>
              )}
            </dd>
          </div>
          {status.payoutsEnabled !== undefined ? (
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
              <dt className="type-sub">{t("stripePayouts")}</dt>
              <dd className={held ? "text-accent-ink" : undefined} data-testid="stripe-payouts">
                {held ? t("stripePayoutsHeld") : t("stripeOn")}
              </dd>
            </div>
          ) : null}
        </dl>
        {status.cardPayments ? (
          <p className="notice-ok" data-testid="payments-on">
            {t("paymentsOn")}
          </p>
        ) : null}
        <p className="max-w-form">{t("stripeBankLine")}</p>
        {/* The owner's own Stripe account: Dan has no say in it and no way into it. */}
        <a href="https://dashboard.stripe.com/" target="_blank" rel="noopener noreferrer" className={`${buttonClass("neutral")} self-start`} data-testid="stripe-dashboard">
          {t("stripeOpen")}
          <ArrowUpRight className="size-4" aria-hidden />
        </a>
      </>
    );
  } else {
    body = cloudUrl && cloudToken ? <StripeConnect connected={status.connected} cloudUrl={cloudUrl} cloudToken={cloudToken} returnTo={STRIPE_RETURN} onError={setError} /> : null;
  }

  return (
    <div className="max-w-read space-y-stack" data-testid="stripe-integration">
      {body}
      {error ? (
        <p className="notice-bad type-hint" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Dan Plan, under Settings, Account (DAN-161; it was Subscription): what the shop has agreed with Dan. That is the deal on card
 * payments and Dan's terms; Dan charges nothing else (RK, 27 Nov 2026). There
 * is no shop server to buy (RK, 1 Dec 2026, DAN-94).
 *
 * It is the inside of a card (RK, 21 Dec 2026, DAN-185: the page was unclear): the plan first, then the
 * deal, the terms and what else Dan charges, a rule between each, under headings smaller than the card's.
 */
export function SubscriptionView() {
  const { t } = useI18n();
  const { status, setStatus, error, why, cloudUrl, cloudToken } = usePaymentsStatus();
  return (
    <div className="divide-y divide-rule-faint *:py-5 *:first:pt-0 *:last:pb-0" data-testid="subscription">
      <PlanSection />
      {why ? (
        <p className="text-ink-soft">{t(why)}</p>
      ) : !status ? (
        error ? null : <p className="text-ink-soft">{t("paymentsChecking")}</p>
      ) : (
        <>
          {status.accountReady && !status.cardPayments ? (
            <div>
              <p className="notice-strong" data-testid="payments-waiting-terms">
                {t("dealCardsWait")}
              </p>
            </div>
          ) : null}
          {cloudUrl && cloudToken ? <DealSection sub status={status} onAccepted={setStatus} cloudUrl={cloudUrl} cloudToken={cloudToken} /> : null}
          {cloudUrl && cloudToken ? <TermsSection sub cloudUrl={cloudUrl} cloudToken={cloudToken} /> : null}
        </>
      )}
      <p className="type-sub" data-testid="nothing-else">
        {t("subscriptionNothingElse")}
      </p>
      {error ? (
        <p className="notice-bad type-hint" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A part's heading: a section's own on a page of its own, or a smaller one a level down inside a card. */
/** Picks the shop's till: Square, or none / other (Stripe). */
export function TillPicker({
  status,
  cloudUrl,
  cloudToken,
  onChanged,
  onError,
}: {
  status: PaymentsStatus;
  cloudUrl: string;
  cloudToken: string;
  onChanged: (status: PaymentsStatus) => void;
  onError: (message: string | null) => void;
}) {
  const { t } = useI18n();
  const till = status.till === "square" ? "square" : "none";
  async function pick(next: "square" | "none") {
    onError(null);
    try {
      onChanged(await setTill(cloudUrl, cloudToken, next));
    } catch (error) {
      onError(cloudMessage(error, t));
    }
  }
  return (
    <fieldset className="space-y-2" data-testid="till-picker">
      <legend className="type-sub">{t("paymentsTillTitle")}</legend>
      <p className="type-hint text-ink-soft">{t("tillLede")}</p>
      <label className="flex min-h-control items-start gap-3">
        <input type="radio" name="till" checked={till === "none"} onChange={() => void pick("none")} />
        <span>
          <span className="block">{t("tillNone")}</span>
          <span className="block type-hint text-ink-soft">{t("tillNoneHint")}</span>
        </span>
      </label>
      <label className="flex min-h-control items-start gap-3">
        <input type="radio" name="till" checked={till === "square"} onChange={() => void pick("square")} disabled={!status.squareAvailable && till !== "square"} />
        <span>
          <span className="block">{t("tillSquare")}</span>
          <span className="block type-hint text-ink-soft">{t("tillSquareHint")}</span>
        </span>
      </label>
    </fieldset>
  );
}

export const SQUARE_RETURN = `${settingsRoute("integrations")}/square`;

/** Settings, Integrations, Square: connect, pick a location, map items, disconnect. */
export function SquareIntegration() {
  const { t } = useI18n();
  const { status, setStatus, error, setError, why, cloudUrl, cloudToken } = usePaymentsStatus();
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);

  async function connect() {
    if (!cloudUrl || !cloudToken) return;
    setBusy(true);
    setError(null);
    try {
      window.location.assign(await connectSquare(cloudUrl, cloudToken, `${window.location.origin}${SQUARE_RETURN}`));
    } catch (error) {
      setError(cloudMessage(error, t));
      setBusy(false);
    }
  }

  let body: React.ReactNode;
  if (why) body = <p className="text-ink-soft">{t(why)}</p>;
  else if (!status) body = error ? null : <p className="text-ink-soft">{t("paymentsChecking")}</p>;
  else if (!status.squareAvailable) body = <p className="text-ink-soft">{t("squareNotAvailable")}</p>;
  else if (status.till !== "square") {
    body = (
      <p className="text-ink-soft" data-testid="square-choose-first">
        {t("squareChooseFirst")}
      </p>
    );
  } else {
    body = (
      <div className="space-y-stack">
        {status.squareRevoked || status.squareProblem ? (
          <p className="notice-bad" data-testid="square-problem">
            {status.squareRevoked ? t("squareRevoked") : status.squareProblem}
          </p>
        ) : null}
        {!status.squareConnected && cloudUrl && cloudToken ? (
          <>
            <p>{t("squareIntro")}</p>
            <Button variant="accent" disabled={busy} onClick={() => void connect()} data-testid="square-connect">
              {t("squareConnect")}
            </Button>
            <p className="type-hint text-ink-soft">{t("squareHow")}</p>
          </>
        ) : null}
        {status.squareConnected && !status.squareLocationId ? (
          <div className="space-y-2" data-testid="square-locations">
            <p>{t("squarePickLocation")}</p>
            <select className="min-h-control" value={location} onChange={(event) => setLocation(event.target.value)} aria-label={t("squareLocation")}>
              <option value="">{t("squareLocation")}</option>
              {(status.squareLocations ?? []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
            <Button
              variant="accent"
              disabled={!location || !cloudUrl || !cloudToken}
              onClick={() => {
                if (!cloudUrl || !cloudToken) return;
                void setSquareLocation(cloudUrl, cloudToken, location).then(setStatus).catch((error: unknown) => setError(cloudMessage(error, t)));
              }}
            >
              {t("squareSaveLocation")}
            </Button>
          </div>
        ) : null}
        {status.squareReady ? (
          <p className="notice-ok" data-testid="square-on">
            {t("squareOn")}
          </p>
        ) : null}
        {status.squareReady && (status.squareCatalog?.length ?? 0) > 0 ? (
          <section className="space-y-2" data-testid="square-map">
            <h3 className="type-sub">{t("squareMapTitle")}</h3>
            <p className="type-hint text-ink-soft">{t("squareMapLede")}</p>
            {(status.squareCatalog ?? []).length ? (
              <p className="type-hint text-ink-soft">{t("squareUnmapped")}</p>
            ) : null}
          </section>
        ) : null}
        {status.squareConnected && cloudUrl && cloudToken ? (
          <Button
            variant="neutral"
            onClick={() => {
              void disconnectSquare(cloudUrl, cloudToken).then(setStatus).catch((error: unknown) => setError(cloudMessage(error, t)));
            }}
            data-testid="square-disconnect"
          >
            {t("squareDisconnect")}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="max-w-read space-y-stack" data-testid="square-integration">
      {body}
      {error ? (
        <p className="notice-bad type-hint" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function PartTitle({ id, sub, children }: { id: string; sub: boolean; children: React.ReactNode }) {
  return sub ? (
    <h3 id={id} className="type-sub">
      {children}
    </h3>
  ) : (
    <h2 id={id} className="type-section">
      {children}
    </h2>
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
  sub = false,
}: {
  status: PaymentsStatus;
  onAccepted: (next: PaymentsStatus) => void;
  cloudUrl: string;
  cloudToken: string;
  /** Inside a card that has its own title (Settings, Account): a smaller heading, one level down. */
  sub?: boolean;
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
      <section className="space-y-stack" aria-labelledby="deal-title" data-testid="deal-not-ready">
        <PartTitle id="deal-title" sub={sub}>
          {t("dealTitle")}
        </PartTitle>
        <p className="notice-strong">{t("dealNotReady")}</p>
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
    <section className="space-y-stack" aria-labelledby="deal-title" data-testid="deal">
      <PartTitle id="deal-title" sub={sub}>
        {t("dealTitle")}
      </PartTitle>
      <p data-testid="deal-words">{dealWords(deal, t, offerEnds)}</p>
      <p className="type-hint text-ink-soft">{t("dealNoFee")}</p>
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
        <p className="type-hint break-words text-ink-soft" data-testid="deal-accepted">
          {t("dealAcceptedBy")} {accepted.ownerName} ({accepted.ownerEmail}), {new Date(accepted.acceptedAt).toLocaleDateString(locale === "zh-Hant" ? "zh-HK" : "en-GB", { timeZone: "Europe/London" })} · {t("dealTermsVersion")} {accepted.termsVersion}
        </p>
      ) : null}
      {status.needsAcceptance ? (
        <div className="space-y-stack notice-strong" data-testid="deal-accept">
          <p className="font-display">{accepted ? t("dealNewToAccept") : t("dealAcceptToStart")}</p>
          {accepted && !sameDeal(accepted.deal, deal) ? (
            <p className="type-hint" data-testid="deal-until">
              {t("dealUntil")} {dealWords(accepted.deal, t, null)}
            </p>
          ) : null}
          <p className="type-hint text-ink-soft">
            {t("dealTermsVersion")} {terms.version}
          </p>
          <div className="max-h-80 overflow-y-auto rounded-field bg-paper-raised p-4 type-hint whitespace-pre-line" tabIndex={0} data-testid="terms-text" aria-label={t("dealTermsTitle")}>
            {terms.text}
          </div>
          <label className="block">
            <span className="type-label text-ink-soft">{t("dealYourName")}</span>
            <input className="mt-1 field max-w-sm text-lg" value={name} maxLength={80} autoComplete="name" onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="flex min-h-control cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 size-5" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} data-testid="deal-agree" />
            <span>{t("dealAgree")}</span>
          </label>
          <Button variant="accent" className="px-4" disabled={busy} onClick={accept} data-testid="deal-accept-button">
            {t("dealAccept")}
          </Button>
          {message ? (
            <p className="notice-bad type-hint" role="alert">
              {message}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
