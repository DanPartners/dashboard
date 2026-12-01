"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cloudLogin, joinWaitlist } from "@/lib/cloud";
import { isDanError } from "@/lib/errors";
import { pingServer } from "@/lib/graphql-client";
import { messageForError, useI18n } from "@/lib/i18n";
import { afterSignInRoute } from "@/lib/setup";
import { useSessionRedirect, useShop } from "@/lib/shop-context";
import { useSteps } from "@/lib/steps";
import { SignedOutPage } from "./brand-header";
import { Button, Kicker, Splash, TextField } from "./ui";

/**
 * The first page: sign in to a shop in the Dan cloud (the owner with an
 * email, the counter with the shop's address name and PIN), join the waiting
 * list, or try the demo. A shop with its own server connects at /connect.
 */
const SCREENS = ["signin", "waitlist"] as const;
/** One of the other ways in: a line to tap, with where it leads. */
const WAY_ROW = "flex min-h-14 w-full cursor-pointer items-center justify-between gap-4 py-3 text-left active:bg-paper-deep";

export function SignInScreen() {
  const { t } = useI18n();
  const { ready, session } = useSessionRedirect("shop");
  const shop = useShop();
  const router = useRouter();
  const [mode, setMode] = useState<"owner" | "pin">("owner");
  const [screen, show] = useSteps<"signin" | "waitlist">(SCREENS);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shopName, setShopName] = useState(() => shop.persisted.lastShopName ?? "");
  const [pin, setPin] = useState("");
  // A staff member's own name with their PIN (DAN-44).
  const [staffName, setStaffName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A device that last used a shop server by its address goes back to that page.
  // So does one opened from the shop's own machine, which is the shop server.
  const lastWay = shop.persisted.lastWay;
  useEffect(() => {
    if (!ready || session) return;
    if (lastWay === "server") {
      router.replace("/connect");
      return;
    }
    if (lastWay === "cloud" || typeof window === "undefined" || !/^https?:$/.test(window.location.protocol)) return;
    let cancelled = false;
    pingServer(window.location.origin)
      .then(() => {
        if (!cancelled) router.replace("/connect");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [ready, session, lastWay, router]);

  if (ready && session) return <Splash />;

  const fail = (caught: unknown, wrong: "errSignIn" | "errUnauthorized") => {
    const code = isDanError(caught) ? caught.code : undefined;
    setError(code === "unauthorized" ? t(wrong) : messageForError(code, t, caught instanceof Error ? caught.message : undefined));
  };

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (mode === "owner") {
      if (!email.includes("@")) return setError(t("signInEmailInvalid"));
      if (!password) return setError(t("loginPasswordRequired"));
      setBusy(true);
      try {
        const cloud = await cloudLogin(email.trim(), password);
        await shop.adoptCloudSession(cloud);
        // The page can stay in memory after it is left: the password does not stay with it.
        setPassword("");
        // An owner whose guided setup is not finished goes back to it.
        router.push(await afterSignInRoute(cloud, "/shop/orders"));
      } catch (caught) {
        fail(caught, "errSignIn");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!shopName.trim()) return setError(t("signInShopNotFound"));
    if (!staffName.trim()) return setError(t("loginStaffNameRequired"));
    if (!/^\d{4,6}$/.test(pin)) return setError(t("loginPinInvalid"));
    setBusy(true);
    try {
      await shop.loginCloudPin(shopName, staffName.trim(), pin).catch((caught: unknown) => {
        if (isDanError(caught) && caught.code === "not_found") throw new SignInProblem(t("signInShopNotFound"));
        if (isDanError(caught) && caught.code === "no_pin") throw new SignInProblem(t("signInNoPin"));
        throw caught;
      });
      setPin("");
      router.push("/shop/orders");
    } catch (caught) {
      if (caught instanceof SignInProblem) setError(caught.message);
      else fail(caught, "errUnauthorized");
    } finally {
      setBusy(false);
    }
  }

  // The waiting list has a page of its own (RK, 30 Nov 2026, DAN-77): signing in is the one job of this one.
  if (screen === "waitlist") {
    return (
      <SignedOutPage>
        <p className="mt-6">
          <button type="button" className="min-h-11 cursor-pointer font-display text-ink-soft underline active:text-ink" onClick={() => show("signin")} data-testid="waitlist-back">
            ← {t("backToSignIn")}
          </button>
        </p>
        <Waitlist />
      </SignedOutPage>
    );
  }

  return (
    <SignedOutPage>
      <p className="mt-4 text-lg leading-relaxed text-ink-soft">{t("signInLede")}</p>

      <form className="mt-8 border-t border-rule pt-6" onSubmit={signIn} data-testid="sign-in">
        <Kicker>{t("signInKicker")}</Kicker>
        <h1 className="mt-1 font-display text-4xl leading-none">{t("signInTitle")}</h1>
        <div className="mt-4 flex gap-2" role="group" aria-label={t("signInTitle")}>
          <Button
            type="button"
            variant={mode === "owner" ? "ink" : "line"}
            aria-pressed={mode === "owner"}
            onClick={() => {
              setMode("owner");
              setError(null);
            }}
          >
            {t("signInOwnerTab")}
          </Button>
          <Button
            type="button"
            variant={mode === "pin" ? "ink" : "line"}
            aria-pressed={mode === "pin"}
            onClick={() => {
              setMode("pin");
              setError(null);
            }}
          >
            {t("signInPinTab")}
          </Button>
        </div>
        <div className="mt-4 space-y-4">
          {mode === "owner" ? (
            <>
              <TextField
                label={t("loginEmail")}
                id="signin-email"
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
              <TextField
                label={t("loginPassword")}
                id="signin-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                hint={t("signInForgot")}
                required
              />
            </>
          ) : (
            <>
              <TextField
                label={t("signInShopName")}
                id="signin-shop"
                name="shop-name"
                value={shopName}
                onChange={(event) => setShopName(event.target.value)}
                hint={t("signInShopNameHint")}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                required
              />
              <TextField
                label={t("loginStaffName")}
                id="signin-staff-name"
                name="staff-name"
                autoComplete="username"
                autoCapitalize="words"
                value={staffName}
                maxLength={40}
                onChange={(event) => setStaffName(event.target.value)}
                required
              />
              <TextField
                label={t("loginPin")}
                id="signin-pin"
                name="pin"
                inputMode="numeric"
                autoComplete="off"
                pattern="[0-9]*"
                value={pin}
                onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
                hint={t("loginPinHint")}
                required
              />
            </>
          )}
        </div>
        {error ? (
          <p className="mt-4 border-l-2 border-accent pl-3 text-sm" role="alert" data-testid="sign-in-error">
            {error}
          </p>
        ) : null}
        <Button type="submit" variant="accent" className="mt-4 w-full" disabled={busy}>
          {busy ? t("loginSubmitting") : t("loginSubmit")}
        </Button>
      </form>

      {/* The other ways in, each one line: none of them crowds the sign-in. */}
      <nav className="mt-8 border-t border-rule pt-2" aria-label={t("connectOr")} data-testid="other-ways">
        <ul className="divide-y divide-rule">
          <li>
            <button type="button" className={WAY_ROW} onClick={() => show("waitlist")} data-testid="open-waitlist">
              <span>
                <span className="block font-display text-lg leading-tight">{t("waitlistTitle")}</span>
                <span className="block text-sm text-ink-soft">{t("waitlistLede")}</span>
              </span>
              <span className="font-display text-2xl text-ink-soft" aria-hidden>
                →
              </span>
            </button>
          </li>
          <li>
            <button
              type="button"
              data-testid="demo-button"
              className={WAY_ROW}
              onClick={() => {
                shop.enterDemo();
                router.push("/shop/orders");
              }}
            >
              <span>
                <span className="block font-display text-lg leading-tight">
                  {t("connectDemo")} <span className="ml-1 font-zh text-sm tracking-[0.2em] text-accent-ink">{t("connectDemoZh")}</span>
                </span>
                <span className="block text-sm text-ink-soft">{t("connectDemoHint")}</span>
              </span>
              <span className="font-display text-2xl text-ink-soft" aria-hidden>
                →
              </span>
            </button>
          </li>
          <li>
            <Link href="/connect" className={WAY_ROW} data-testid="use-shop-server">
              <span className="font-display text-lg leading-tight">{t("signInUseServer")}</span>
              <span className="font-display text-2xl text-ink-soft" aria-hidden>
                →
              </span>
            </Link>
          </li>
        </ul>
      </nav>
    </SignedOutPage>
  );
}

/** A problem with its own words, shown as they are. */
class SignInProblem extends Error {}

/** Anyone can leave an email. Dan invites people from the list by hand. */
function Waitlist() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<{ busy: boolean; done: boolean; error: string | null }>({ busy: false, done: false, error: null });

  async function join(event: React.FormEvent) {
    event.preventDefault();
    if (!email.includes("@")) return setState({ busy: false, done: false, error: t("errEmail") });
    setState({ busy: true, done: false, error: null });
    try {
      await joinWaitlist(email.trim());
      setState({ busy: false, done: true, error: null });
    } catch (caught) {
      const code = isDanError(caught) ? caught.code : undefined;
      setState({ busy: false, done: false, error: messageForError(code, t, caught instanceof Error ? caught.message : undefined) });
    }
  }

  return (
    <form className="mt-2 border-t border-rule pt-6" onSubmit={join} data-testid="waitlist">
      <h1 className="font-display text-4xl leading-none">{t("waitlistTitle")}</h1>
      <p className="mt-3 text-lg leading-relaxed text-ink-soft">{t("waitlistLede")}</p>
      {state.done ? (
        <p className="mt-4 border-l-2 border-ink pl-3" role="status" data-testid="waitlist-done">
          {t("waitlistDone")}
        </p>
      ) : (
        <>
          <div className="mt-4">
            <TextField
              label={t("waitlistEmail")}
              name="waitlist-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={state.error ?? undefined}
              required
            />
          </div>
          <Button type="submit" variant="line" className="mt-4 w-full" disabled={state.busy}>
            {state.busy ? t("waitlistSubmitting") : t("waitlistSubmit")}
          </Button>
        </>
      )}
    </form>
  );
}
