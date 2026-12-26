"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { getDanTerms, type DanTerms, type TermsAccepted } from "@/lib/dan-terms";
import { isDanError } from "@/lib/errors";
import { acceptTerms, connectPayments, dealSentences, finishSquare, getPayments, sameDeal, setTill, squareReturn, withoutSquareReturn, type Deal, type PaymentsStatus, type SquareReturn } from "@/lib/payments";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { SquareLink } from "./square-integration";
import { TermsBox, TermsCopy } from "./terms-gate";
import { useTerms } from "./terms-provider";
import { Button, buttonClass } from "./ui";
import { PlanSection } from "./pro-feature";
import { isVisitor } from "@/lib/visitor";

/** Where Stripe sends the owner back after connecting. The cloud checks only its origin. */
export const STRIPE_RETURN = `${settingsRoute("integrations")}/stripe`;

/** How the owner came back from Square: connected, or why not. */
export type SquareReturned = "connected" | "denied" | "expired" | "busy" | "failed";

/**
 * Finishes a Square connection if the owner has just come back from Square
 * (DAN-243). The key leaves the address first, so a refresh or the browser's
 * history never uses it again.
 */
async function backFromSquare(back: SquareReturn, cloudUrl: string, cloudToken: string): Promise<{ returned: SquareReturned; status?: PaymentsStatus }> {
  window.history.replaceState(window.history.state, "", withoutSquareReturn(window.location.pathname, window.location.search));
  if (back.how !== "finish") return { returned: back.how };
  try {
    return { returned: "connected", status: await finishSquare(cloudUrl, cloudToken, back.key) };
  } catch (error) {
    const code = isDanError(error) ? error.code : null;
    return { returned: code === "square_expired" ? "expired" : code === "square_busy" ? "busy" : "failed" };
  }
}

/**
 * How the owner came back, kept outside the page: while the shop loads, the
 * page is drawn, taken away and drawn again, and the first one has already
 * taken Square's answer from the address. Forgotten once the owner leaves.
 */
let squareBack: ReturnType<typeof backFromSquare> | null = null;

/**
 * Busy from the tap until the next page. A browser may bring this page back
 * as it was when the owner presses Back: the button works again then.
 */
export function useBusyUntilBack(): [boolean, (busy: boolean) => void, () => void] {
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", back);
    return () => {
      window.removeEventListener("pageshow", back);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [setBusy]);
  /**
   * Called as the browser is sent on. With the shop open the browser asks
   * "Leave site?" first, and the owner may stay: a few seconds later the page
   * is still here, and the button works again (DAN-211, text 41). The clock
   * stands still while the browser's box is open.
   */
  const sentOn = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setBusy(false), STAYED_MS);
  }, []);
  return [busy, setBusy, sentOn];
}

/** How long after being sent on a page that is still here counts as stayed on. */
const STAYED_MS = 3000;
/** How often the page asks again while Stripe is checking the shop's details. */
const CHECKING_MS = 10_000;

/** Stripe did not answer the cloud: nothing the owner did, and nothing for them to put right. */
const stripeDown = (error: unknown) => isDanError(error) && (error.code === "payment_unavailable" || error.code === "billing_unavailable");

/**
 * The shop's card payments as the Dan cloud sees them. `why` says why there
 * is no status: no sign-in to the cloud, or a demo shop's visitor's.
 * `error`: it could not be reached. `fromSquare`: this page is where Square
 * sends the owner back to, so it finishes the connection first.
 */
export function usePaymentsStatus(fromSquare = false) {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  // Card payments are the owner's account: the cloud does not show them to a demo's visitor (DAN-111).
  const visitor = isVisitor(session);
  const cloudUrl = visitor ? null : (session?.cloudUrl ?? null);
  const cloudToken = visitor ? null : (session?.cloudToken ?? null);
  const [status, setStatus] = useState<PaymentsStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Stripe cannot be reached (DAN-211, text 41): said in the owner's words, with a way to try again.
  const [down, setDown] = useState(false);
  const [tries, setTries] = useState(0);
  const [squareReturned, setSquareReturned] = useState<SquareReturned | null>(null);
  // `t` is a new function on every render: asking again each time it changed would never stop.
  const copy = useRef(t);
  useEffect(() => {
    copy.current = t;
  });

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    const page = window.location.pathname;
    const back = fromSquare ? squareReturn(window.location.search) : null;
    if (back) squareBack = backFromSquare(back, cloudUrl, cloudToken);
    Promise.resolve(fromSquare ? squareBack : null)
      .then(async (square) => {
        const next = square?.status ?? (await getPayments(cloudUrl, cloudToken));
        if (cancelled) return;
        setStatus(next);
        setDown(false);
        setError(null);
        setSquareReturned(square?.returned ?? null);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setDown(stripeDown(error));
        setError(stripeDown(error) ? copy.current("stripeDown") : cloudMessage(error, copy.current));
      });
    return () => {
      cancelled = true;
      if (window.location.pathname !== page) squareBack = null;
    };
  }, [cloudUrl, cloudToken, fromSquare, tries]);

  /** "Try again", after Stripe could not be reached. */
  const retry = useCallback(() => {
    setError(null);
    setDown(false);
    setTries((count) => count + 1);
  }, []);

  /** Asks again, quietly: what is shown stays if the cloud cannot be reached. */
  const reload = useCallback(async () => {
    if (cloudUrl && cloudToken) await getPayments(cloudUrl, cloudToken).then(setStatus, () => undefined);
  }, [cloudUrl, cloudToken]);

  // Stripe is checking the shop's details: the page follows when it says yes, every ten seconds and when it comes back into view.
  const checking = status?.stripeStage === "checking";
  useEffect(() => {
    if (!checking) return;
    const seen = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const timer = setInterval(seen, CHECKING_MS);
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [checking, reload]);

  const why: CopyKey | null = !cloudUrl || !cloudToken ? "paymentsNeedCloud" : null;
  return { status, setStatus, error, setError, why, cloudUrl, cloudToken, squareReturned, reload, down, retry };
}

/**
 * Dan's terms for shops on Settings, Account, Dan Plan (DAN-73): which version the
 * owner accepted, by whom and when, and the terms in force to read again.
 * Accepting happens as the shop joins, or on the page that asks before the
 * owner carries on; here it is only on record. Nothing is shown when the
 * server cannot say (an older Dan cloud).
 */
function TermsSection({ status, cloudUrl, cloudToken, sub = false }: { /** Asked again whenever this changes: a yes on this page counts for the terms too. */ status: PaymentsStatus; cloudUrl: string; cloudToken: string; sub?: boolean }) {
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
  }, [cloudUrl, cloudToken, status]);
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
          <TermsCopy terms={terms} />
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
  stage = null,
  cloudUrl,
  cloudToken,
  returnTo,
  onError,
}: {
  connected: boolean;
  /** Where the account stands at Stripe, where the cloud says: `checking` leaves the owner nothing to do. */
  stage?: PaymentsStatus["stripeStage"];
  cloudUrl: string;
  cloudToken: string;
  returnTo: string;
  onError: (message: string | null) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy, sentOn] = useBusyUntilBack();

  async function connect() {
    setBusy(true);
    onError(null);
    try {
      const url = await connectPayments(cloudUrl, cloudToken, `${window.location.origin}${returnTo}`);
      sentOn();
      window.location.assign(url);
    } catch (error) {
      onError(stripeDown(error) ? t("stripeDown") : cloudMessage(error, t));
      setBusy(false);
    }
  }

  // Everything was sent and Stripe has not said yes yet: no details are missing, and no button leads back to Stripe.
  if (stage === "checking") {
    return (
      <p className="max-w-form notice" role="status" data-testid="stripe-checking">
        {t("stripeChecking")}
      </p>
    );
  }

  return (
    <div className="space-y-stack">
      <p className="max-w-form">{connected ? t("paymentsFinish") : t("paymentsIntro")}</p>
      <Button variant="accent" busy={busy} onClick={() => void connect()} data-testid="payments-connect">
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
  const { status, error, setError, why, cloudUrl, cloudToken, down, retry } = usePaymentsStatus();

  let body: React.ReactNode;
  if (why) {
    body = <p className="text-ink-soft">{t(why)}</p>;
  } else if (!status) {
    body = error ? null : <p className="text-ink-soft">{t("paymentsChecking")}</p>;
  } else if (status.till === "square") {
    body = (
      <>
        <p className="text-ink-soft" data-testid="stripe-disabled">
          {t("stripeDisabledHint")}
        </p>
        <SquareLink>{t("stripeDisabledGo")}</SquareLink>
      </>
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
              ) : !status.deal || !status.terms ? (
                // Dan has no terms to accept yet: the owner has done their part.
                <span data-testid="stripe-terms-wait">{t("termsNothingToDo")}</span>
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
    body = cloudUrl && cloudToken ? <StripeConnect connected={status.connected} stage={status.stripeStage} cloudUrl={cloudUrl} cloudToken={cloudToken} returnTo={STRIPE_RETURN} onError={setError} /> : null;
  }

  return (
    <div className="max-w-read space-y-stack" data-testid="stripe-integration">
      {body}
      {error ? (
        <p className="notice-bad type-hint" role="alert">
          {error}
        </p>
      ) : null}
      {down ? (
        <Button variant="neutral" onClick={retry} data-testid="stripe-retry">
          {t("retry")}
        </Button>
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
  const { status, setStatus, error, why, cloudUrl, cloudToken, reload, down, retry } = usePaymentsStatus();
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
                {t(!status.deal || !status.terms ? "termsNothingToDo" : "dealCardsWait")}
              </p>
            </div>
          ) : null}
          {cloudUrl && cloudToken ? <DealSection sub status={status} onAccepted={setStatus} onChanged={reload} cloudUrl={cloudUrl} cloudToken={cloudToken} /> : null}
          {cloudUrl && cloudToken ? <TermsSection sub status={status} cloudUrl={cloudUrl} cloudToken={cloudToken} /> : null}
        </>
      )}
      <p className="type-sub" data-testid="nothing-else">
        {t("subscriptionNothingElse")}
      </p>
      {error ? (
        <div className="space-y-stack">
          <p className="notice-bad type-hint" role="alert">
            {error}
          </p>
          {down ? (
            <Button variant="neutral" onClick={retry} data-testid="stripe-retry">
              {t("retry")}
            </Button>
          ) : null}
        </div>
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
 * The owner's yes to the terms in force, which they may have given while
 * joining: the deal's box then asks for the deal alone. Null: not given, or
 * the cloud cannot say, and the box shows the terms too. Undefined: asking.
 */
function useTermsInForce(wanted: string | null, cloudUrl: string, cloudToken: string): TermsAccepted | null | undefined {
  const [found, setFound] = useState<{ version: string; accepted: TermsAccepted | null } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    getDanTerms(cloudUrl, cloudToken)
      .then((next) => next?.accepted ?? null)
      .catch(() => null)
      .then((accepted) => {
        if (!cancelled) setFound({ version: wanted, accepted: accepted?.termsVersion === wanted ? accepted : null });
      });
    return () => {
      cancelled = true;
    };
  }, [wanted, cloudUrl, cloudToken]);
  return found && found.version === wanted ? found.accepted : undefined;
}

/**
 * Dan's deal with the shop: what the owner agrees to before customers can pay
 * by card. Dan's terms come with it only while the ones in force are not
 * accepted yet. Until the owner accepts, the deal they last accepted applies.
 */
export function DealSection({
  status,
  onAccepted,
  onChanged,
  cloudUrl,
  cloudToken,
  sub = false,
}: {
  status: PaymentsStatus;
  onAccepted: (next: PaymentsStatus) => void;
  /** The terms or the deal on the screen are no longer the ones in force: asks for them again. */
  onChanged: () => Promise<void>;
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
  // The terms or the deal changed under the owner's eyes: said above the new ones, which are to be read first (DAN-270).
  const [changed, setChanged] = useState(false);
  // It takes the focus as it appears, with the box, once it is known whether the new terms are accepted already.
  const toRead = useCallback((note: HTMLParagraphElement | null) => {
    note?.focus();
  }, []);
  const { check } = useTerms();
  const deal = status.deal;
  const termsAccepted = useTermsInForce(status.needsAcceptance && status.terms ? status.terms.version : null, cloudUrl, cloudToken);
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
  const dealIsNew = Boolean(accepted && !sameDeal(accepted.deal, deal));
  const terms = status.terms;

  const accept = () => {
    if (!name.trim() || !agreed) {
      setMessage(t("dealNeedNameAndTick"));
      return;
    }
    setBusy(true);
    setMessage(null);
    setChanged(false);
    acceptTerms(cloudUrl, cloudToken, terms.version, deal, name)
      .then((next) => {
        onAccepted(next);
        setName("");
        setAgreed(false);
        // The yes was to the terms too: no band asks for it any more.
        void check();
      })
      .catch(async (error: unknown) => {
        if (!isDanError(error) || error.code !== "agreement_changed") return setMessage(cloudMessage(error, t));
        await onChanged();
        setAgreed(false);
        setChanged(true);
      })
      .finally(() => setBusy(false));
  };

  return (
    <section className="space-y-stack" aria-labelledby="deal-title" data-testid="deal">
      <PartTitle id="deal-title" sub={sub}>
        {t("dealTitle")}
      </PartTitle>
      <p data-testid="deal-words">{dealWords(deal, t, offerEnds)}</p>
      {offer ? (
        <p className="type-hint text-ink-soft" data-testid="deal-offer-rules">
          {t("dealOfferRules")}
        </p>
      ) : null}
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
      {status.needsAcceptance && termsAccepted !== undefined ? (
        <div className="space-y-stack notice-strong" data-testid="deal-accept">
          {changed ? (
            <p ref={toRead} tabIndex={-1} className="read-out notice-bad type-hint" role="alert" data-testid="deal-changed">
              {t("dealChanged")}
            </p>
          ) : null}
          <p className="font-display">
            {t(
              termsAccepted
                ? accepted
                  ? dealIsNew
                    ? "dealAloneNew"
                    : "dealAloneNewTerms"
                  : "dealAloneToStart"
                : accepted
                  ? "dealNewToAccept"
                  : "dealAcceptToStart",
            )}
          </p>
          {accepted && dealIsNew ? (
            <p className="type-hint" data-testid="deal-until">
              {t("dealUntil")} {dealWords(accepted.deal, t, null)}
            </p>
          ) : null}
          {termsAccepted ? null : (
            <>
              <p className="type-hint text-ink-soft">
                {t("dealTermsVersion")} {terms.version}
              </p>
              <div className="max-h-80 overflow-y-auto rounded-field bg-paper-raised p-4 type-hint whitespace-pre-line" tabIndex={0} data-testid="terms-text" aria-label={t("dealTermsTitle")}>
                {terms.text}
              </div>
              <TermsCopy terms={terms} accepting />
            </>
          )}
          <label className="block">
            <span className="type-label text-ink-soft">{t("dealYourName")}</span>
            <input className="mt-1 field max-w-sm text-lg" value={name} maxLength={80} autoComplete="name" onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="flex min-h-control cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 size-5" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} data-testid="deal-agree" />
            <span>{termsAccepted ? t("dealAloneAgree").replace("{version}", termsAccepted.termsVersion).replace("{date}", day(termsAccepted.acceptedAt, locale)) : t("dealAgree")}</span>
          </label>
          <Button variant="accent" className="px-4" busy={busy} onClick={accept} data-testid="deal-accept-button">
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
