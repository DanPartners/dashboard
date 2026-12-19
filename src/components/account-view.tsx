"use client";

import { LogOut } from "lucide-react";
import { useState } from "react";
import { changePassword, MIN_PASSWORD, passwordChangeProblem } from "@/lib/account";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { SubscriptionView } from "./payments-view";
import { Button, Notice, TextField } from "./ui";
import { useVisitor } from "./visitor-view";

/**
 * Settings, Account (RK, 17 Dec 2026, DAN-161): the owner's password, Dan
 * Plan (the deal on card payments, Dan's terms and the plan, which was
 * Subscription) and signing out. A demo's visitor finds Leave the demo here,
 * and nothing else. A Dan support session sees the plan, but cannot change
 * the owner's password.
 */
export function AccountView() {
  const visitor = useVisitor();
  if (visitor) {
    return (
      <div className="max-w-read">
        <SignOutSection visitor />
      </div>
    );
  }
  return (
    <div className="max-w-read space-y-section" data-testid="account">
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

/** Signing out, or a demo's visitor leaving the demo: the same thing (DAN-111). */
function SignOutSection({ visitor }: { visitor: boolean }) {
  const { t } = useI18n();
  const shop = useShop();
  return (
    <section aria-labelledby="account-sign-out-title" className="space-y-3 border-t border-rule pt-6" data-testid="account-sign-out">
      <SectionTitle id="account-sign-out-title" title={visitor ? t("leaveDemo") : t("accountSignOut")} gloss={t(visitor ? "accountLeaveDemoZh" : "accountSignOutZh")} />
      <p className="text-ink-soft">{t(visitor ? "accountLeaveDemoHint" : "accountSignOutHint")}</p>
      <Button variant="neutral" onClick={() => shop.logout()} data-testid="sign-out">
        <LogOut className="size-4" aria-hidden />
        {visitor ? t("leaveDemo") : t("signOut")}
      </Button>
    </section>
  );
}
