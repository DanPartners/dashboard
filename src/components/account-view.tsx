"use client";

import { ArrowUpRight, LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { accountEmail, accountWho, changePassword, MIN_PASSWORD, passwordChangeProblem } from "@/lib/account";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { orderingSiteLabel, orderingSiteLink } from "@/lib/tables";
import { SubscriptionView } from "./payments-view";
import { Button, Notice, TextField } from "./ui";
import { useVisitor } from "./visitor-view";

/**
 * Settings, Account (RK, 17 Dec 2026, DAN-161): who is signed in (Your
 * account, DAN-176), the owner's password, Dan Plan (the deal on card
 * payments, Dan's terms and the plan, which was Subscription) and signing
 * out. A demo's visitor finds who they are, the shop and Leave the demo, and
 * nothing else. A Dan support session sees the plan, but cannot change the
 * owner's password.
 */
export function AccountView() {
  const visitor = useVisitor();
  if (visitor) {
    return (
      <div className="max-w-read space-y-section">
        <AccountInfoSection />
        <SignOutSection visitor />
      </div>
    );
  }
  return (
    <div className="max-w-read space-y-section" data-testid="account">
      <AccountInfoSection />
      <PasswordSection />
      <DanPlanSection />
      <SignOutSection visitor={false} />
    </div>
  );
}

function SectionTitle({ id, title, gloss }: { id: string; title: string; gloss: string }) {
  return (
    <h2 id={id} className="flex items-baseline gap-2 type-section">
      {title}
      <span className="font-zh text-sm font-normal text-ink-soft">{gloss}</span>
    </h2>
  );
}

type EmailState = { state: "loading" } | { state: "ready"; email: string | null } | { state: "failed" };

/**
 * Your account (RK, 20 Dec 2026, DAN-176), first on the page: the email the
 * shop's account signs in with, who is signed in, the shop and its ordering
 * address. The email is the cloud's (`me { email }`), asked each time the
 * page opens: the owner's, and the owner's too in a Dan support session,
 * where the row says so. A demo's visitor has no account, so no email.
 */
function AccountInfoSection() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const who = session ? accountWho(session) : null;
  const asksEmail = Boolean(who && who.kind !== "visitor" && cloudUrl && cloudToken);
  const [email, setEmail] = useState<EmailState>({ state: "loading" });

  useEffect(() => {
    if (!asksEmail || !cloudUrl || !cloudToken) return;
    let cancelled = false;
    accountEmail(cloudUrl, cloudToken)
      .then((found) => {
        if (!cancelled) setEmail({ state: "ready", email: found });
      })
      .catch(() => {
        if (!cancelled) setEmail({ state: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [asksEmail, cloudUrl, cloudToken]);

  if (!session || !who) return null;
  const site = orderingSiteLink(session);
  const row = "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3";
  // A shop with no owner (a demo opened by Dan support) has no email to show.
  const showsEmail = asksEmail && !(email.state === "ready" && !email.email);
  return (
    <section aria-labelledby="account-info-title" data-testid="account-info">
      <SectionTitle id="account-info-title" title={t("accountInfo")} gloss={t("accountInfoZh")} />
      <dl className="mt-3 max-w-form divide-y divide-rule border-y border-rule">
        {showsEmail ? (
          <div className={row}>
            <dt className="type-sub">{t(who.kind === "support" ? "accountOwnerEmail" : "accountEmail")}</dt>
            {email.state === "ready" ? (
              <dd className="min-w-0 break-words" data-testid="account-email">
                {email.email}
              </dd>
            ) : (
              <dd className="type-hint text-ink-soft" data-testid="account-email-waiting" aria-busy={email.state === "loading"}>
                {t(email.state === "loading" ? "accountEmailLoading" : "accountEmailFailed")}
              </dd>
            )}
          </div>
        ) : null}
        <div className={row}>
          <dt className="type-sub">{t("signedInAs")}</dt>
          <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2" data-testid="account-who">
            {who.kind === "visitor" ? (
              <span>{t("roleVisitor")}</span>
            ) : (
              <>
                <span className="break-words">{who.name}</span>
                {who.kind === "owner" ? <span className="type-hint text-ink-soft">{t("roleOwner")}</span> : null}
              </>
            )}
          </dd>
        </div>
        <div className={row}>
          <dt className="type-sub">{t("accountShop")}</dt>
          <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2" data-testid="account-shop">
            <span className="break-words">{session.shop.name}</span>
            {session.shop.nameZh ? <span className="font-zh text-accent-ink">{session.shop.nameZh}</span> : null}
          </dd>
        </div>
        {site ? (
          <div className={row}>
            <dt className="type-sub">{t("accountSite")}</dt>
            <dd className="min-w-0">
              <a href={site} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 break-all text-accent-ink underline" data-testid="account-site">
                {orderingSiteLabel(site)}
                <ArrowUpRight className="size-4 shrink-0" aria-hidden />
              </a>
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}

function PasswordSection() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setDone(false);
    const problem = passwordChangeProblem({ current, next, again });
    if (problem) return setError(t(problem));
    if (!cloudUrl || !cloudToken) return setError(t("errUnreachable"));
    setBusy(true);
    setError(null);
    try {
      await changePassword(cloudUrl, cloudToken, current, next);
      // The page can stay in memory after it is left: the passwords do not stay with it.
      setCurrent("");
      setNext("");
      setAgain("");
      setDone(true);
    } catch (caught) {
      const code = isDanError(caught) ? caught.code : undefined;
      setError(messageForError(code, t, caught instanceof Error ? caught.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="account-password-title" data-testid="account-password">
      <SectionTitle id="account-password-title" title={t("accountPassword")} gloss={t("accountPasswordZh")} />
      {session?.support ? (
        // Dan support acts as the owner, except for the owner's own sign-in (DAN-62).
        <p className="mt-3 max-w-form notice" role="note" data-testid="account-password-owner-only">
          {t("accountPasswordOwnerOnly")}
        </p>
      ) : (
        <form className="mt-3 max-w-form space-y-stack" onSubmit={submit} data-testid="account-password-form">
          <p className="text-ink-soft">{t("accountPasswordLede")}</p>
          <TextField
            label={t("accountCurrentPassword")}
            id="account-current-password"
            name="current-password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            required
          />
          <TextField
            label={t("newPasswordLabel")}
            id="account-new-password"
            name="new-password"
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(event) => setNext(event.target.value)}
            hint={t("joinPasswordHint")}
            minLength={MIN_PASSWORD}
            required
          />
          <TextField
            label={t("newPasswordAgain")}
            id="account-new-password-again"
            name="new-password-again"
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(event) => setAgain(event.target.value)}
            required
          />
          {error ? (
            <Notice tone="problem" className="type-hint" data-testid="account-password-error">
              {error}
            </Notice>
          ) : null}
          {done ? (
            <Notice tone="ok" className="type-hint" data-testid="account-password-changed">
              {t("accountPasswordChanged")}
            </Notice>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button type="submit" variant="accent" disabled={busy} data-testid="account-password-submit">
              {busy ? t("accountChangingPassword") : t("accountChangePassword")}
            </Button>
            <span className="type-hint text-ink-soft">{t("accountPasswordForgot")}</span>
          </div>
        </form>
      )}
    </section>
  );
}

function DanPlanSection() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="account-plan-title" className="space-y-3" data-testid="account-plan">
      <SectionTitle id="account-plan-title" title={t("accountPlan")} gloss={t("accountPlanZh")} />
      <SubscriptionView />
    </section>
  );
}

/**
 * Signing out, or a demo's visitor leaving the demo: the same thing (DAN-111).
 * A visitor's comes straight after the account's facts, whose last line
 * already divides the two, so it draws no line of its own (DAN-176).
 */
function SignOutSection({ visitor }: { visitor: boolean }) {
  const { t } = useI18n();
  const shop = useShop();
  return (
    <section aria-labelledby="account-sign-out-title" className={visitor ? "space-y-3" : "space-y-3 border-t border-rule pt-6"} data-testid="account-sign-out">
      <SectionTitle id="account-sign-out-title" title={visitor ? t("leaveDemo") : t("accountSignOut")} gloss={t(visitor ? "accountLeaveDemoZh" : "accountSignOutZh")} />
      <p className="text-ink-soft">{t(visitor ? "accountLeaveDemoHint" : "accountSignOutHint")}</p>
      <Button variant="neutral" onClick={() => shop.logout()} data-testid="sign-out">
        <LogOut className="size-4" aria-hidden />
        {visitor ? t("leaveDemo") : t("signOut")}
      </Button>
    </section>
  );
}
