"use client";

import { ArrowUpRight, LogOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { accountEmail, accountWho, changePassword, MIN_PASSWORD, passwordChangeProblem } from "@/lib/account";
import { isDanError } from "@/lib/errors";
import { useFormProblem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { orderingSiteLabel, orderingSiteLink } from "@/lib/tables";
import { SubscriptionView } from "./payments-view";
import { SignOutButton } from "./sign-out";
import { Button, buttonClass, Notice, OtherName, TextField } from "./ui";
import { MailDan } from "./mail-dan";
import { usePlan } from "./pro-feature";
import { useVisitor } from "./visitor-view";

/**
 * Settings, Account (RK, 17 Dec 2026, DAN-161): who is signed in (Your
 * account, DAN-176), the owner's password, Dan Plan (the deal on card
 * payments, Dan's terms and the plan, which was Subscription) and signing
 * out. A demo's visitor finds who they are, the shop and Leave the demo, and
 * nothing else. A Dan support session sees the plan, but cannot change the
 * owner's password.
 *
 * Each is a card of its own (RK, 21 Dec 2026, DAN-185: the page was one long
 * run of words and fields, and unclear): a title, a line on what it is, and
 * the one thing to press. The password's fields stay shut until they are
 * asked for.
 */
const CARD = "section-card";
/** A card that is a title and a line with one button beside them: the button drops under on a phone. */
const CARD_HEAD = "flex flex-wrap items-center justify-between gap-x-4 gap-y-3";

export function AccountView() {
  const visitor = useVisitor();
  if (visitor) {
    return (
      <div className="flex max-w-read flex-col gap-4">
        <AccountInfoSection />
        <SignOutSection visitor />
      </div>
    );
  }
  return (
    <div className="flex max-w-read flex-col gap-4" data-testid="account">
      <AccountInfoSection />
      <PasswordSection />
      <DanPlanSection />
      <SignOutSection visitor={false} />
    </div>
  );
}

function SectionTitle({ id, title, gloss }: { id: string; title: string; gloss: string }) {
  return (
    <h2 id={id} className="type-section">
      {title}
      <OtherName className="text-sm font-normal text-ink-soft">{gloss}</OtherName>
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
  // The name of each fact down the left, in soft ink, and the fact beside it; one under the other where the card has little room, as on a phone (DAN-190).
  const row = "grid gap-x-4 gap-y-0.5 py-3 last:pb-0 @min-[27rem]:grid-cols-[9rem_minmax(0,1fr)] @min-[27rem]:items-baseline";
  const name = "type-hint text-ink-soft";
  // A shop with no owner (a demo opened by Dan support) has no email to show.
  const showsEmail = asksEmail && !(email.state === "ready" && !email.email);
  return (
    <section aria-labelledby="account-info-title" className={`@container ${CARD}`} data-testid="account-info">
      <SectionTitle id="account-info-title" title={t("accountInfo")} gloss={t("accountInfoZh")} />
      <dl className="mt-1 divide-y divide-rule-faint">
        {showsEmail ? (
          <div className={row}>
            <dt className={name}>{t(who.kind === "support" ? "accountOwnerEmail" : "accountEmail")}</dt>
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
          <dt className={name}>{t("signedInAs")}</dt>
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
          <dt className={name}>{t("accountShop")}</dt>
          <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2" data-testid="account-shop">
            <span className="break-words">{session.shop.name}</span>
            {session.shop.nameZh ? <span className="font-zh text-ink-soft">{session.shop.nameZh}</span> : null}
          </dd>
        </div>
        {site ? (
          <div className={row}>
            <dt className={name}>{t("accountSite")}</dt>
            <dd className="min-w-0">
              <a href={site} target="_blank" rel="noopener noreferrer" className="-my-2.5 inline-flex min-h-11 items-center gap-1 break-all underline underline-offset-4" data-testid="account-site">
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
  const trouble = useFormProblem();
  const [done, setDone] = useState(false);
  // The three fields stay shut until they are asked for (DAN-185).
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // Shut again: back to the button that opened them, so a keyboard is not left nowhere.
  useEffect(() => {
    if (wasOpen.current && !open) opener.current?.focus();
    wasOpen.current = open;
  }, [open]);

  function shut() {
    // The page can stay in memory after it is left: the passwords do not stay with it.
    setCurrent("");
    setNext("");
    setAgain("");
    trouble.clear();
    setOpen(false);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setDone(false);
    const problem = passwordChangeProblem({ current, next, again });
    if (problem) return trouble.say(t(problem), problem === "accountCurrentNeeded" ? "account-current-password" : problem === "newPasswordMismatch" ? "account-new-password-again" : "account-new-password");
    if (!cloudUrl || !cloudToken) return trouble.say(t("errUnreachable"));
    setBusy(true);
    trouble.clear();
    try {
      await changePassword(cloudUrl, cloudToken, current, next);
      shut();
      setDone(true);
    } catch (caught) {
      const code = isDanError(caught) ? caught.code : undefined;
      trouble.say(messageForError(code, t, caught instanceof Error ? caught.message : undefined), code === "wrong_password" ? "account-current-password" : code === "weak_password" ? "account-new-password" : null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="account-password-title" className={CARD} data-testid="account-password">
      <div className={CARD_HEAD}>
        <div className="min-w-0 flex-1 basis-64">
          <SectionTitle id="account-password-title" title={t("accountPassword")} gloss={t("accountPasswordZh")} />
          {session?.support ? null : <p className="mt-1 type-hint text-ink-soft">{t("accountPasswordLede")}</p>}
        </div>
        {session?.support || open ? null : (
          <button
            type="button"
            ref={opener}
            className={buttonClass("neutral")}
            onClick={() => {
              setDone(false);
              setOpen(true);
            }}
            data-testid="account-password-open"
          >
            {t("accountChangePassword")}
          </button>
        )}
      </div>
      {session?.support ? (
        // Dan support acts as the owner, except for the owner's own sign-in (DAN-62).
        <p className="mt-3 max-w-form notice" role="note" data-testid="account-password-owner-only">
          {t("accountPasswordOwnerOnly")}
        </p>
      ) : null}
      {done && !open ? (
        <Notice tone="ok" className="mt-3 type-hint" data-testid="account-password-changed">
          {t("accountPasswordChanged")}
        </Notice>
      ) : null}
      {open && !session?.support ? (
        <form method="post" className="mt-5 max-w-form space-y-stack" onSubmit={submit} data-testid="account-password-form">
          <TextField
            label={t("accountCurrentPassword")}
            id="account-current-password"
            name="current-password"
            type="password"
            autoComplete="current-password"
            value={current}
            error={trouble.at("account-current-password")}
            errorTestId="account-password-error"
            onChange={(event) => setCurrent(event.target.value)}
            autoFocus
            required
          />
          <TextField
            label={t("newPasswordLabel")}
            id="account-new-password"
            name="new-password"
            type="password"
            autoComplete="new-password"
            value={next}
            error={trouble.at("account-new-password")}
            errorTestId="account-password-error"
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
            error={trouble.at("account-new-password-again")}
            errorTestId="account-password-error"
            onChange={(event) => setAgain(event.target.value)}
            required
          />
          {trouble.rest ? (
            <Notice tone="problem" className="type-hint" data-testid="account-password-error">
              {trouble.rest}
            </Notice>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="accent" busy={busy} busyWords={t("accountChangingPassword")} data-testid="account-password-submit">
              {t("accountChangePassword")}
            </Button>
            <Button type="button" variant="neutral" disabled={busy} onClick={shut}>
              {t("cancel")}
            </Button>
          </div>
          <p className="type-hint text-ink-soft">
            <MailDan words={t("accountPasswordForgot")} subject={t("mailSubjectReset")} />
          </p>
        </form>
      ) : null}
    </section>
  );
}

function DanPlanSection() {
  const { t } = useI18n();
  const basic = usePlan().plan === "BASIC";
  return (
    <section aria-labelledby="account-plan-title" className={CARD} data-testid="account-plan">
      <SectionTitle id="account-plan-title" title={t("accountPlan")} gloss={t("accountPlanZh")} />
      {/* The Dan Pro line at the top of Settings leads here, and cannot hold a link itself (DAN-268): the address to press is here. */}
      {basic ? (
        <p className="mt-2 type-hint text-ink-soft" data-testid="account-plan-pro">
          <MailDan words={t("settingsProNoteBasic")} subject="Dan Pro" />
        </p>
      ) : null}
      <div className="mt-3">
        <SubscriptionView />
      </div>
    </section>
  );
}

/** Signing out, or a demo's visitor leaving the demo: the same thing (DAN-111). A card of one line and its button. */
function SignOutSection({ visitor }: { visitor: boolean }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="account-sign-out-title" className={`${CARD} ${CARD_HEAD}`} data-testid="account-sign-out">
      <div className="min-w-0 flex-1 basis-64">
        <SectionTitle id="account-sign-out-title" title={visitor ? t("leaveDemo") : t("accountSignOut")} gloss={t(visitor ? "accountLeaveDemoZh" : "accountSignOutZh")} />
        <p className="mt-1 type-hint text-ink-soft">{t(visitor ? "accountLeaveDemoHint" : "accountSignOutHint")}</p>
      </div>
      <SignOutButton>
        <LogOut className="size-4" aria-hidden />
        {visitor ? t("leaveDemo") : t("signOut")}
      </SignOutButton>
    </section>
  );
}
