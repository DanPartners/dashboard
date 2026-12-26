"use client";

import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { lostCall } from "@/lib/ask-again";
import { addressNameFrom, checkAddress, getInvite, joinShop, linkToken } from "@/lib/cloud";
import type { TermsText } from "@/lib/dan-terms";
import { DanError, isDanError } from "@/lib/errors";
import { useFormProblem, type Problem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import { forgetLink, joinedAs, keepTyped, leavingForSetup, linkToUse, noteJoined, setLeavingForSetup, typedFor, type LinkKind } from "@/lib/kept-link";
import { afterSignInRoute } from "@/lib/setup";
import { useShop } from "@/lib/shop-context";
import { stepAfter, stepBefore, stepPlace, useSteps } from "@/lib/steps";
import { SignedOutPage } from "./brand-header";
import { MailDan } from "./mail-dan";
import { TermsBox, TermsCopy } from "./terms-gate";
import { Button, buttonClass, Kicker, TextField } from "./ui";

/** A link that can be used carries whose it is, and for an invite, Dan's terms to accept on joining (DAN-73). */
type LinkState =
  | { name: "checking" }
  /** `again` when the cloud did not answer: the same link is checked once more (DAN-269). */
  | { name: "invalid"; message: string; again?: () => void }
  | { name: "ready"; token: string; email: string; terms: TermsText | null };

/**
 * Reads the token a link carries after its # and takes it out of the address
 * bar, so it is not left in the page's address or history. It is kept for
 * this tab until the link is used (DAN-269, kept-link.ts): after a refresh the
 * address has no token, or the name of a page of the form, and the page goes
 * on with the one that is kept.
 */
export function useLinkToken(kind: LinkKind, check: (token: string) => Promise<{ email: string; terms?: TermsText | null }>): LinkState {
  const { t } = useI18n();
  const [state, setState] = useState<LinkState>({ name: "checking" });
  const [turn, setTurn] = useState(0);
  const started = useRef(-1);
  const token = useRef<string | null>(null);
  useEffect(() => {
    if (started.current === turn) return;
    if (started.current === -1) {
      token.current = linkToUse(kind, linkToken(window.location.hash));
      window.history.replaceState(null, "", window.location.pathname);
    }
    started.current = turn;
    const link = token.current;
    // A link with no token is answered the same way as one the cloud refuses.
    const asked = link ? check(link).then(({ email, terms }) => ({ token: link, email, terms: terms ?? null })) : Promise.reject(new DanError("link_invalid", t("linkInvalid")));
    asked
      .then((found) => setState({ name: "ready", ...found }))
      .catch((caught: unknown) => {
        const code = isDanError(caught) ? caught.code : undefined;
        // Used or too old: it is forgotten. No answer: the page keeps its words and can check the same link again.
        if (code === "link_invalid") forgetLink(kind);
        const again = link && lostCall(caught) ? () => (setState({ name: "checking" }), setTurn((current) => current + 1)) : undefined;
        setState({ name: "invalid", message: messageForError(code, t, caught instanceof Error ? caught.message : undefined), again });
      });
  }, [kind, check, t, turn]);
  return state;
}

/**
 * What a form says when its last button is refused because the link was used
 * or is too old (DAN-269): the first press may have done it and lost its
 * answer, so the words say to sign in, with the way there.
 */
export function LinkMaybeUsed({ words, testId }: { words: string; testId: string }) {
  const { t } = useI18n();
  return (
    <div className="mt-4" data-testid={testId}>
      <p className="notice-bad type-hint" role="alert">
        {words}
      </p>
      <p className="mt-3">
        <Link href="/" className={buttonClass("neutral")}>
          <ArrowLeft className="size-4 shrink-0" aria-hidden />
          {t("backToSignIn")}
        </Link>
      </p>
    </div>
  );
}

/** "Show", then "Hide", for a password box (DAN-211, text 74): typed once as dots, a slip showed only at the next sign-in. */
export function ShowPassword({ shown, onChange }: { shown: boolean; onChange: (next: boolean) => void }) {
  const { t } = useI18n();
  return (
    <div className="-mt-2 flex justify-end">
      <Button type="button" variant="neutral" size="sm" aria-pressed={shown} onClick={() => onChange(!shown)} data-testid="password-show">
        {t(shown ? "passwordHide" : "passwordShow")}
      </Button>
    </div>
  );
}

/** What a link that cannot be used shows, and while it is being checked. */
export function LinkNotReady({ state, kind }: { state: Exclude<LinkState, { name: "ready" }>; kind: LinkKind }) {
  const { t } = useI18n();
  return (
    <div className="mt-6 card p-6">
      {state.name === "checking" ? (
        <p role="status">{t("linkChecking")}</p>
      ) : (
        <>
          <p className="notice-bad" role="alert" data-testid="link-invalid">
            {/* The way to a new link is an address to press (DAN-268). */}
            <MailDan words={state.message} subject={t(kind === "join" ? "mailSubjectInvite" : "mailSubjectReset")} />
          </p>
          {state.again ? (
            <p className="mt-4">
              <Button variant="accent" onClick={state.again} data-testid="link-try-again">
                {t("retry")}
              </Button>
            </p>
          ) : null}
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
  const link = useLinkToken("join", getInvite);
  /*
   * Shown again after its shop was made (the phone's Back from the set-up, a second tab of the same invite): straight on to
   * the set-up (DAN-211, text 74). Only the sign-in that joining made counts, so somebody in a demo or in another shop who
   * opens an invite sees the invite. No ref guards it: the page is kept while it is left, and this runs each time it is shown.
   */
  const shop = useShop();
  const router = useRouter();
  const session = shop.ready ? shop.persisted.session : null;
  const sessionToken = session?.token ?? null;
  const cloudUrl = session?.cloudUrl ?? null;
  useEffect(() => {
    if (!sessionToken || !cloudUrl || leavingForSetup() || !joinedAs(sessionToken)) return;
    let gone = false;
    void afterSignInRoute({ cloudUrl, token: sessionToken }, "/shop/menu").then((route) => {
      if (!gone && route) router.replace(route);
    });
    return () => {
      gone = true;
    };
  }, [sessionToken, cloudUrl, router]);
  return (
    <SignedOutPage>
      {link.name === "ready" ? <JoinForm token={link.token} email={link.email} terms={link.terms} /> : <LinkNotReady state={link} kind="join" />}
      {link.name === "ready" ? null : <span className="sr-only">{t("joinTitle")}</span>}
    </SignedOutPage>
  );
}

/** Dan's notice on personal information, at the part for a shop's owner. */
const OWNER_NOTICE = "https://www.dan.partners/privacy/#owner";

const JOIN_STEPS = ["you", "shop", "terms"] as const;
type JoinStep = (typeof JOIN_STEPS)[number];

function JoinForm({ token, email, terms: firstTerms }: { token: string; email: string; terms: TermsText | null }) {
  const { t } = useI18n();
  // The terms on the page: read again when Dan changes them while it is open (DAN-211, text 74).
  const [terms, setTerms] = useState(firstTerms);
  const [shown, setShown] = useState(false);
  const shop = useShop();
  const router = useRouter();
  // The names typed before a refresh are there again (DAN-269). The password never is.
  const [typed] = useState(() => typedFor("join", token));
  const [ownerName, setOwnerName] = useState(typed?.ownerName ?? "");
  const [password, setPassword] = useState("");
  const [shopName, setShopName] = useState(typed?.shopName ?? "");
  const [addressName, setAddressName] = useState(typed?.addressName ?? "");
  const [addressEdited, setAddressEdited] = useState(typed?.addressName != null);
  // The link was refused as used or too old after a press: the shop may be there already.
  const [maybeMade, setMaybeMade] = useState(false);
  useEffect(() => {
    if (!maybeMade) keepTyped("join", token, { ownerName, shopName, addressName: addressEdited ? addressName : null });
  }, [token, ownerName, shopName, addressName, addressEdited, maybeMade]);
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
    await send(terms);
  }

  /** Makes the shop, with the terms that are on the page. Sent again by itself only when Dan has taken its terms back meanwhile. */
  async function send(accepting: TermsText | null) {
    try {
      const session = await joinShop({ invite: token, ownerName, password, shopName, addressName: wanted, ...(accepting ? { termsVersion: accepting.version } : {}) });
      // The link is used: it is not kept any longer. The sign-in it made is remembered, for a joining page that is shown again.
      forgetLink("join");
      noteJoined(session.token);
      setLeavingForSetup(true);
      try {
        await shop.adoptCloudSession(session);
        // The page can stay in memory after it is left: the password does not stay with it.
        setPassword("");
        // A new shop starts with the guided setup (the business type is chosen there).
        const next = await afterSignInRoute(session, "/shop/menu");
        if (next) router.push(next);
      } finally {
        setLeavingForSetup(false);
      }
    } catch (caught) {
      const code = isDanError(caught) ? caught.code : undefined;
      if (code === "terms_changed" || code === "terms_missing") {
        // The cloud refuses before it takes the invite, so the invite can be read again: the new text, the tick off, everything typed kept.
        const fresh = await getInvite(token).catch(() => null);
        if (fresh && !fresh.terms && accepting) {
          // No terms are left: the join goes on without them.
          setTerms(null);
          return send(null);
        }
        if (fresh?.terms) {
          setTerms(fresh.terms);
          setAgreed(false);
          go("terms");
        }
        problem.say(t("termsChanged"));
        setBusy(false);
        return;
      }
      if (code === "link_invalid") {
        // Used or too old, and the cloud says the same for both: an earlier press may have made the shop (DAN-269).
        forgetLink("join");
        problem.clear();
        setMaybeMade(true);
        setBusy(false);
        return;
      }
      // The page that can put it right: the password, the shop's address, or the terms.
      // The cloud's code for a password it will not take is `password` (DAN-211, text 74); `weak_password` was never sent.
      const weak = code === "password" || code === "weak_password";
      const at: JoinStep | null = weak || code === "owner_name" ? "you" : code?.startsWith("address") || code === "slug_taken" ? "shop" : null;
      if (at && at !== step) go(at);
      const field = weak ? "join-password" : code === "owner_name" ? "join-owner-name" : at === "shop" ? "join-address-name" : null;
      const words = caught instanceof Error ? caught.message : undefined;
      // The cloud's sentence about the three names says "address name": the box is called "Web address" now.
      problem.say(words && /^Check your name, the shop.s name and its address name\.$/.test(words) ? t("joinCheckNames") : messageForError(code, t, words), field);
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
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          value={password}
          error={problem.at("join-password")}
          errorTestId="join-error"
          onChange={(event) => setPassword(event.target.value)}
          hint={t("joinPasswordHint")}
        />
        <ShowPassword shown={shown} onChange={setShown} />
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
            ) : null}
          </p>
          {/* Said at all times (DAN-211, text 74): the address is for good, and nothing in Settings changes it. */}
          <p className="mt-1 type-hint text-ink-soft" data-testid="join-address-keep">
            {t("joinAddressKeep")}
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
      {maybeMade ? <LinkMaybeUsed words={t("joinMaybeMade")} testId="join-maybe-made" /> : null}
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
