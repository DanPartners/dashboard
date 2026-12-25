"use client";

import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addressNameFrom, checkAddress, getInvite, joinShop, linkToken } from "@/lib/cloud";
import type { TermsText } from "@/lib/dan-terms";
import { DanError, isDanError } from "@/lib/errors";
import { useFormProblem, type Problem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import { afterSignInRoute } from "@/lib/setup";
import { useShop } from "@/lib/shop-context";
import { stepAfter, stepBefore, stepPlace, useSteps } from "@/lib/steps";
import { SignedOutPage } from "./brand-header";
import { TermsBox, TermsCopy } from "./terms-gate";
import { Button, buttonClass, Kicker, TextField } from "./ui";

/** A link that can be used carries whose it is, and for an invite, Dan's terms to accept on joining (DAN-73). */
type LinkState = { name: "checking" } | { name: "invalid"; message: string } | { name: "ready"; token: string; email: string; terms: TermsText | null };

/**
 * Reads the token a link carries after its # and takes it out of the address
 * bar, so it is not left in the page's address or history.
 */
export function useLinkToken(check: (token: string) => Promise<{ email: string; terms?: TermsText | null }>): LinkState {
  const { t } = useI18n();
  const [state, setState] = useState<LinkState>({ name: "checking" });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = linkToken(window.location.hash);
    window.history.replaceState(null, "", window.location.pathname);
    // A link with no token is answered the same way as one the cloud refuses.
    const asked = token ? check(token).then(({ email, terms }) => ({ token, email, terms: terms ?? null })) : Promise.reject(new DanError("link_invalid", t("linkInvalid")));
    asked
      .then((found) => setState({ name: "ready", ...found }))
      .catch((caught: unknown) => {
        const code = isDanError(caught) ? caught.code : undefined;
        setState({ name: "invalid", message: messageForError(code, t, caught instanceof Error ? caught.message : undefined) });
      });
  }, [check, t]);
  return state;
}

/** What a link that cannot be used shows, and while it is being checked. */
export function LinkNotReady({ state }: { state: Exclude<LinkState, { name: "ready" }> }) {
  const { t } = useI18n();
  return (
    <div className="mt-6 card p-6">
      {state.name === "checking" ? (
        <p role="status">{t("linkChecking")}</p>
      ) : (
        <>
          <p className="notice-bad" role="alert" data-testid="link-invalid">
            {state.message}
          </p>
          <p className="mt-6">
            {/* A way back reads as one, in sentence case and the page's ink (DAN-113). */}
            <Link href="/" className={buttonClass("neutral")}>
              <ArrowLeft className="size-4 shrink-0" aria-hidden />
              {t("backToSignIn")}
            </Link>
          </p>
        </>
      )}
    </div>
  );
}

/** Opened from an invite link: the invited person makes their shop. */
export function JoinScreen() {
  const { t } = useI18n();
  const link = useLinkToken(getInvite);
  return (
    <SignedOutPage>
      {link.name === "ready" ? <JoinForm token={link.token} email={link.email} terms={link.terms} /> : <LinkNotReady state={link} />}
      {link.name === "ready" ? null : <span className="sr-only">{t("joinTitle")}</span>}
    </SignedOutPage>
  );
}

/** Dan's notice on personal information, at the part for a shop's owner. */
const OWNER_NOTICE = "https://www.dan.partners/privacy/#owner";

const JOIN_STEPS = ["you", "shop", "terms"] as const;
type JoinStep = (typeof JOIN_STEPS)[number];

function JoinForm({ token, email, terms }: { token: string; email: string; terms: TermsText | null }) {
  const { t } = useI18n();
  const shop = useShop();
  const router = useRouter();
  const [ownerName, setOwnerName] = useState("");
  const [password, setPassword] = useState("");
  const [shopName, setShopName] = useState("");
  const [addressName, setAddressName] = useState("");
  const [addressEdited, setAddressEdited] = useState(false);
  const [address, setAddress] = useState<{ name: string; available: boolean; address: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = useFormProblem();
  // Dan's terms, read and accepted as the shop is made (DAN-73). With none published there is nothing to tick.
  const [agreed, setAgreed] = useState(false);
  // One question a page (RK, 30 Nov 2026, DAN-77): who you are, your shop, then Dan's terms when there are any.
  const steps: readonly JoinStep[] = terms ? JOIN_STEPS : JOIN_STEPS.filter((entry) => entry !== "terms");
  const [step, go] = useSteps<JoinStep>(steps);
  const place = stepPlace(steps, step);
  const before = stepBefore(steps, step);
  const after = stepAfter(steps, step);

  const wanted = addressEdited ? addressName : addressNameFrom(shopName);

  // Says whether the address name is free, a moment after typing stops.
  useEffect(() => {
    if (wanted.length < 3) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkAddress(wanted)
        .then((found) => {
          if (!cancelled) setAddress({ name: wanted, ...found });
        })
        .catch(() => undefined);
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [wanted]);
  const checked = address && address.name === wanted ? address : null;

  /**
   * What this page still needs before the next one, in the page's own words.
   * The fields carry no `required` of their own: one on a page that is not
   * showing would stop the browser sending the form, with nothing to point at.
   */
  function missing(at: JoinStep): Problem | null {
    if (at === "you") return !ownerName.trim() ? { field: "join-owner-name", text: t("fieldEmpty") } : password.length < 10 ? { field: "join-password", text: t("errPasswordWeak") } : null;
    if (at === "shop") return !shopName.trim() ? { field: "join-shop-name", text: t("fieldEmpty") } : wanted.length < 3 ? { field: "join-address-name", text: t("errAddressName") } : null;
    return terms && !agreed ? { field: null, text: t("joinNeedTerms") } : null;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const wrong = missing(step);
    if (wrong) return problem.say(wrong.text, wrong.field);
    problem.clear();
    // Not the last page yet: on to the next.
    if (after) return go(after);
    // The earliest page with something missing is where the person is taken.
    for (const entry of steps) {
      const needs = missing(entry);
      if (!needs) continue;
      go(entry);
      return problem.say(needs.text, needs.field);
    }
    setBusy(true);
    try {
      const session = await joinShop({ invite: token, ownerName, password, shopName, addressName: wanted, ...(terms ? { termsVersion: terms.version } : {}) });
      await shop.adoptCloudSession(session);
      // The page can stay in memory after it is left: the password does not stay with it.
      setPassword("");
      // A new shop starts with the guided setup (the business type is chosen there).
      router.push(await afterSignInRoute(session, "/shop/menu"));
    } catch (caught) {
      const code = isDanError(caught) ? caught.code : undefined;
      // The page that can put it right: the password, the shop's address, or the terms.
      const at: JoinStep | null = code === "weak_password" || code === "owner_name" ? "you" : code?.startsWith("address") || code === "slug_taken" ? "shop" : null;
      if (at && at !== step) go(at);
      const field = code === "weak_password" ? "join-password" : code === "owner_name" ? "join-owner-name" : at === "shop" ? "join-address-name" : null;
      problem.say(messageForError(code, t, caught instanceof Error ? caught.message : undefined), field);
      setBusy(false);
    }
  }

  return (
    <form method="post" className="mt-6 card p-6" onSubmit={submit} data-testid="join" data-step={step}>
      <div className="flex min-h-control items-center justify-between gap-3">
        {before ? (
          <Button type="button" variant="neutral" onClick={() => go(before)} data-testid="step-back">
            <ArrowLeft className="size-4 shrink-0" aria-hidden />
            {t("stepBack")}
          </Button>
        ) : (
          <Kicker>{t("joinKicker")}</Kicker>
        )}
        <span data-testid="step-place">
          <Kicker>{t("stepOf").replace("{n}", String(place.n)).replace("{total}", String(place.total))}</Kicker>
        </span>
      </div>
      <h1 className="mt-1 type-page">{t(step === "you" ? "joinTitle" : step === "shop" ? "joinShopTitle" : "dealTermsTitle")}</h1>
      {step === "you" ? (
        <p className="mt-3 text-ink-soft">
          {t("joinFor")} <span className="text-ink" data-testid="join-email">{email}</span>
        </p>
      ) : null}
      <div className={step === "you" ? "mt-5 space-y-stack" : "hidden"}>
        <TextField label={t("joinOwnerName")} id="join-owner-name" name="owner-name" autoComplete="name" value={ownerName} error={problem.at("join-owner-name")} errorTestId="join-error" onChange={(event) => setOwnerName(event.target.value)} />
        {/* The email goes with the password, for the browser's password manager. */}
        <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
        <TextField
          label={t("joinPassword")}
          id="join-password" name="new-password"
          type="password"
          autoComplete="new-password"
          value={password}
          error={problem.at("join-password")}
          errorTestId="join-error"
          onChange={(event) => setPassword(event.target.value)}
          hint={t("joinPasswordHint")}
        />
        {/* Who uses the name and the email, said where they are given (DAN-288). */}
        <div className="type-hint text-ink-soft" data-testid="join-privacy">
          <p>{t("joinPrivacy")}</p>
          <a href={OWNER_NOTICE} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-control items-center font-medium text-ink underline underline-offset-4">
            {t("joinPrivacyLink")}
            <span className="sr-only"> {t("opensNewTab")}</span>
          </a>
        </div>
      </div>
      <div className={step === "shop" ? "mt-5 space-y-stack" : "hidden"}>
        <TextField label={t("joinShopName")} id="join-shop-name" name="shop-name" autoComplete="organization" value={shopName} error={problem.at("join-shop-name")} errorTestId="join-error" onChange={(event) => setShopName(event.target.value)} maxLength={80} />
        <div>
          <TextField
            label={t("joinAddress")}
            id="join-address-name" name="address-name"
            value={wanted}
            error={problem.at("join-address-name")}
            errorTestId="join-error"
            aria-describedby="join-address-says"
            onChange={(event) => {
              setAddressEdited(true);
              setAddressName(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40));
            }}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <p id="join-address-says" className="mt-2 type-hint text-ink-soft" role="status" data-testid="join-address" data-available={checked ? String(checked.available) : undefined}>
            {checked ? (
              <>
                <span className="text-ink">{checked.address}</span> {t(checked.available ? "joinAddressFree" : "joinAddressTaken")}
              </>
            ) : (
              t("joinAddressHint")
            )}
          </p>
        </div>
      </div>
      {terms ? (
        <section className={step === "terms" ? "mt-4 space-y-stack" : "hidden"} data-testid="join-terms">
          <p className="type-hint text-ink-soft">{t("joinTermsLede")}</p>
          <p className="type-hint text-ink-soft">
            {t("dealTermsVersion")} <span data-testid="terms-version">{terms.version}</span>
          </p>
          <TermsBox text={terms.text} label={t("dealTermsTitle")} />
          <TermsCopy terms={terms} accepting />
          <label className="flex min-h-control cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 size-5" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} data-testid="join-agree" />
            <span>{t("termsAgree")}</span>
          </label>
        </section>
      ) : null}
      {problem.rest ? (
        <p className="mt-4 notice-bad type-hint" role="alert" data-testid="join-error">
          {problem.rest}
        </p>
      ) : null}
      <Button type="submit" variant="accent" className="mt-5 w-full" busy={busy} busyWords={t("joinSubmitting")} why={step === "terms" && !agreed && t("joinNeedTerms")} data-testid={after ? "step-next" : "join-submit"}>
        {t(after ? "stepContinue" : "joinSubmit")}
      </Button>
    </form>
  );
}
