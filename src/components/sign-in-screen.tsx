"use client";

import { ArrowLeft, ArrowUpRight, ChevronRight } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cloudLogin, demoLogoUrl, listDemos, type DemoShop } from "@/lib/cloud";
import { isDanError } from "@/lib/errors";
import { useFormProblem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import { afterSignInRoute } from "@/lib/setup";
import { useSessionRedirect, useShop } from "@/lib/shop-context";
import { unlockAudio } from "@/lib/sounds";
import { useSteps } from "@/lib/steps";
import { isVisitor } from "@/lib/visitor";
import { SignedOutPage } from "./brand-header";
import { ShowPassword } from "./join-screen";
import { MailDan } from "./mail-dan";
import { Button, buttonClass, Kicker, Splash, TextField } from "./ui";

/**
 * The first page: the owner signs in to their shop in the Dan cloud, with
 * their email, on any device. The owner is the only one who signs in (RK,
 * 1 Dec 2026, DAN-94). From here one can also ask to join on the website, or
 * try one of the demo shops in the Dan cloud, as its visitor (DAN-111).
 */
const SCREENS = ["signin", "demos"] as const;
type Screen = (typeof SCREENS)[number];
/** Where a shop asks for an invite: the form is on the website (RK, 23 Dec 2026, DAN-196). */
const SIGN_UP_URL = "https://www.dan.partners/join/";
/** One of the other ways in: a line to tap, with where it leads. */
const WAY_ROW = "list-row flex min-h-control cursor-pointer items-center justify-between gap-4 py-3.5 text-left";

export function SignInScreen() {
  const { t } = useI18n();
  const { ready, session } = useSessionRedirect("shop");
  const shop = useShop();
  const router = useRouter();
  const [screen, show, restart] = useSteps<Screen>(SCREENS);
  // Signed in from here (a demo picked, say), this page waits hidden: whoever comes back to it,
  // leaving the demo or signing out, finds the sign-in form, not the list they left from.
  const signedIn = Boolean(session);
  useEffect(() => {
    if (signedIn) restart();
  }, [signedIn, restart]);
  // A demo link that could not be opened came back here (DAN-111).
  const demoFailed = useSyncExternalStore(
    noChange,
    () => new URLSearchParams(window.location.search).has("demo-failed"),
    () => false,
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // The password can be looked at while it is typed (DAN-211, text 74).
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const problem = useFormProblem();

  // A demo's visitor who presses "Log in" finds the sign-in page, with the way back to the demo (DAN-230).
  const visiting = ready && isVisitor(session);
  if (ready && session && !visiting) return <Splash />;

  const fail = (caught: unknown, wrong: "errSignIn" | "errUnauthorized") => {
    const code = isDanError(caught) ? caught.code : undefined;
    problem.say(code === "unauthorized" ? t(wrong) : messageForError(code, t, caught instanceof Error ? caught.message : undefined));
  };

  // This device's sign-in ended without anyone here signing out (DAN-256).
  const signedOut = ready && shop.persisted.signedOut !== null;

  async function signIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    problem.clear();
    // The tap that signs in also lets the page play sound: the orders that came meanwhile are to be heard.
    if (signedOut) void unlockAudio();
    // What the fields hold, and not only what this page heard typed: some of it can be from before its code was there.
    const typed = new FormData(event.currentTarget);
    const address = String(typed.get("email") ?? "").trim();
    const secret = String(typed.get("password") ?? "");
    if (!address.includes("@")) return problem.say(t("signInEmailInvalid"), "signin-email");
    if (!secret) return problem.say(t("loginPasswordRequired"), "signin-password");
    setBusy(true);
    try {
      const cloud = await cloudLogin(address, secret);
      await shop.adoptCloudSession(cloud);
      // The page can stay in memory after it is left: the password does not stay with it.
      setPassword("");
      // An owner whose guided setup is not finished goes back to it.
      const next = await afterSignInRoute(cloud, "/shop/orders");
      if (next) router.push(next);
    } catch (caught) {
      fail(caught, "errSignIn");
    } finally {
      setBusy(false);
    }
  }

  // The demo shops to pick from (DAN-111), on a page of their own.
  if (screen === "demos") {
    return (
      <SignedOutPage>
        <p className="mt-6">
          <Button type="button" variant="neutral" onClick={() => show("signin")} data-testid="demos-back">
            <ArrowLeft className="size-4 shrink-0" aria-hidden />
            {t("backToSignIn")}
          </Button>
        </p>
        <DemoPicker
          onOpen={async (address) => {
            await shop.openDemo(address);
            router.push("/shop/orders");
          }}
        />
      </SignedOutPage>
    );
  }

  return (
    <SignedOutPage>
      {signedOut ? (
        <>
          <p className="mt-4 notice-bad" role="alert" data-testid="signed-out">
            {t("signedOutNotice")}
          </p>
          {/* What follows if nobody signs in (DAN-211, text 73). */}
          <p className="mt-2 type-hint text-ink-soft" data-testid="signed-out-closes">
            {t("signedOutCloses")}
          </p>
        </>
      ) : (
        <p className="mt-4 type-lede text-ink-soft">{t("signInLede")}</p>
      )}
      {visiting ? (
        <p className="mt-4">
          <Link href="/shop/orders" className={buttonClass("neutral")} data-testid="back-to-demo">
            <ArrowLeft className="size-4 shrink-0" aria-hidden />
            {t("backToDemo")}
          </Link>
        </p>
      ) : null}

      {/* This form is in the page before the page's code is. Until that runs, the browser would send the form itself, and
          put the password in the address: so the button waits for it, and whatever is sent goes in the post (DAN-190).
          The fields keep their own text (defaultValue): given a value, they would be emptied of what was typed by then. */}
      <form method="post" className="mt-6 card p-6" onSubmit={signIn} data-testid="sign-in">
        <Kicker>{t("signInKicker")}</Kicker>
        <h1 className="mt-1 type-page">{t("signInTitle")}</h1>
        <div className="mt-4 space-y-stack">
          <TextField
            label={t("loginEmail")}
            id="signin-email"
            name="email"
            type="email"
            autoComplete="username"
            defaultValue={email}
            error={problem.at("signin-email")}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <TextField
            label={t("loginPassword")}
            id="signin-password"
            name="password"
            type={shown ? "text" : "password"}
            autoComplete="current-password"
            defaultValue={password}
            error={problem.at("signin-password")}
            onChange={(event) => setPassword(event.target.value)}
            hint={<MailDan words={t("signInForgot")} subject={t("mailSubjectReset")} />}
            required
          />
          <ShowPassword shown={shown} onChange={setShown} />
        </div>
        {problem.rest ? (
          <p className="mt-4 notice-bad type-hint" role="alert" data-testid="sign-in-error">
            {problem.rest}
          </p>
        ) : null}
        <Button type="submit" variant="accent" className="mt-4 w-full" disabled={!ready} busy={busy} busyWords={t("loginSubmitting")}>
          {t("loginSubmit")}
        </Button>
      </form>

      {demoFailed ? (
        <p className="mt-section notice-bad type-hint" role="alert" data-testid="demo-failed">
          {t("demoOpenFailed")}
        </p>
      ) : null}

      {/* The other ways in, each one line: none of them crowds the sign-in. */}
      <nav className="mt-4" aria-label={t("connectOr")} data-testid="other-ways">
        <ul className="list-card">
          <li>
            <a href={SIGN_UP_URL} className={WAY_ROW} data-testid="sign-up">
              <span>
                <span className="block type-sub leading-tight">{t("signUpTitle")}</span>
                <span className="block type-hint text-ink-soft">{t("signUpLede")}</span>
              </span>
              <ArrowUpRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
            </a>
          </li>
          <li>
            <button type="button" data-testid="demo-button" className={WAY_ROW} onClick={() => show("demos")}>
              <span>
                <span className="block type-sub leading-tight">
                  {t("connectDemo")} <span className="ml-1 font-zh text-sm text-ink-soft">{t("connectDemoZh")}</span>
                </span>
                <span className="block type-hint text-ink-soft">{t("connectDemoHint")}</span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
            </button>
          </li>
        </ul>
      </nav>
    </SignedOutPage>
  );
}

/** Nothing outside the page changes what the address says while it is open. */
function noChange() {
  return () => {};
}

/**
 * The demo shops in the Dan cloud (DAN-111), to try as their visitor: each
 * one's name in both languages, its logo and colour, and a link to its
 * ordering page, where an order placed arrives on the board live. Picking
 * one signs in to it with no password.
 */
function DemoPicker({ onOpen }: { onOpen: (address: string) => Promise<void> }) {
  const { t, locale } = useI18n();
  const [demos, setDemos] = useState<DemoShop[] | null>(null);
  // What went wrong, worded as it is shown (in the language chosen then).
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const problem = failure ? messageForError(isDanError(failure.error) ? failure.error.code : undefined, t, failure.error instanceof Error ? failure.error.message : undefined) : null;

  // The list is asked for again by its own button (DAN-211, text 72): nobody is signed in here, so no light says when the line is back.
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let cancelled = false;
    listDemos()
      .then((found) => {
        if (cancelled) return;
        setDemos(found);
        setFailure(null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailure({ error });
      });
    return () => {
      cancelled = true;
    };
  }, [turn]);

  const open = async (address: string) => {
    setOpening(address);
    setFailure(null);
    try {
      await onOpen(address);
    } catch (error) {
      setFailure({ error });
      setOpening(null);
    }
  };

  return (
    <section className="mt-6" aria-labelledby="demos-title" data-testid="demo-picker">
      <h1 id="demos-title" className="type-page">
        {t("demosTitle")}
      </h1>
      <p className="mt-3 type-lede text-ink-soft">{t("demosLede")}</p>
      {problem ? (
        <p className="mt-4 notice-bad type-hint" role="alert" data-testid="demos-error">
          {problem}
        </p>
      ) : null}
      {demos === null ? (
        problem ? (
          <Button className="mt-3" variant="neutral" onClick={() => setTurn((current) => current + 1)} data-testid="demos-try-again">
            {t("retry")}
          </Button>
        ) : (
          <p className="mt-6 text-ink-soft" role="status" data-testid="demos-loading">
            {t("demosLoading")}
          </p>
        )
      ) : demos.length === 0 ? (
        <p className="mt-6 text-ink-soft" data-testid="demos-none">
          {t("demosNone")}
        </p>
      ) : (
        <ul className="mt-6 list-card">
          {demos.map((demo) => {
            const logo = demoLogoUrl(demo);
            const first = locale === "zh-Hant" && demo.nameZh ? demo.nameZh : demo.name;
            const second = locale === "zh-Hant" && demo.nameZh ? demo.name : demo.nameZh;
            return (
              <li key={demo.addressName} className="flex items-center gap-2 py-2" data-testid="demo-shop" data-address={demo.addressName}>
                <button
                  type="button"
                  className="list-row flex min-h-control min-w-0 flex-1 cursor-pointer items-center gap-3 py-1.5 text-left disabled:cursor-wait disabled:opacity-60"
                  disabled={opening !== null}
                  onClick={() => void open(demo.addressName)}
                  data-testid="demo-open"
                >
                  {/* The shop's own colour behind its logo, as on its ordering page. */}
                  <span
                    className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-accent text-on-accent"
                    style={demo.brand.colour ? { backgroundColor: demo.brand.colour } : undefined}
                    aria-hidden
                  >
                    {logo ? (
                      // A plain img: the logo is on the cloud, already sized there.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={logo} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                    ) : (
                      <span className="font-display text-lg">{demo.name.slice(0, 1)}</span>
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate type-sub leading-tight">{first}</span>
                    {second ? <span className="block truncate font-zh text-sm text-ink-soft">{second}</span> : null}
                    {opening === demo.addressName ? (
                      <span className="block type-hint text-ink-soft" role="status">
                        {t("demosOpening")}
                      </span>
                    ) : null}
                  </span>
                </button>
                {demo.orderingAddress ? (
                  <a
                    href={demo.orderingAddress}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${buttonClass("neutral", "sm")} shrink-0`}
                    data-testid="demo-ordering-link"
                  >
                    {t("demosOrderLink")}
                    <ArrowUpRight className="size-4 shrink-0" aria-hidden />
                  </a>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
