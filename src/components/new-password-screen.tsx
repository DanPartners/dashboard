"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getReset, resetPassword } from "@/lib/cloud";
import { isDanError } from "@/lib/errors";
import { useFormProblem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import { forgetLink } from "@/lib/kept-link";
import { afterSignInRoute } from "@/lib/setup";
import { useShop } from "@/lib/shop-context";
import { SignedOutPage } from "./brand-header";
import { LinkMaybeUsed, LinkNotReady, useLinkToken } from "./join-screen";
import { Button, Kicker, TextField } from "./ui";

/** Opened from a reset link Dan sent: the owner chooses a new password. */
export function NewPasswordScreen() {
  const link = useLinkToken("reset", getReset);
  return <SignedOutPage>{link.name === "ready" ? <NewPasswordForm token={link.token} email={link.email} /> : <LinkNotReady state={link} kind="reset" />}</SignedOutPage>;
}

function NewPasswordForm({ token, email }: { token: string; email: string }) {
  const { t } = useI18n();
  const shop = useShop();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const problem = useFormProblem();
  // The link was refused as used or too old after a press: the new password may be saved already (DAN-269).
  const [maybeSaved, setMaybeSaved] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password.length < 10) return problem.say(t("errPasswordWeak"), "reset-password");
    if (password !== again) return problem.say(t("newPasswordMismatch"), "reset-password-again");
    setBusy(true);
    problem.clear();
    try {
      // Signing in here replaces whoever was signed in on this device.
      const cloud = await resetPassword(token, password);
      // The link is used: it is not kept any longer.
      forgetLink("reset");
      await shop.adoptCloudSession(cloud);
      // The page can stay in memory after it is left: the password does not stay with it.
      setPassword("");
      setAgain("");
      const next = await afterSignInRoute(cloud, "/shop/orders");
      if (next) router.push(next);
    } catch (caught) {
      const code = isDanError(caught) ? caught.code : undefined;
      if (code === "link_invalid") {
        forgetLink("reset");
        problem.clear();
        setMaybeSaved(true);
        setBusy(false);
        return;
      }
      problem.say(messageForError(code, t, caught instanceof Error ? caught.message : undefined), code === "weak_password" ? "reset-password" : null);
      setBusy(false);
    }
  }

  return (
    <form method="post" className="mt-6 card p-6" onSubmit={submit} data-testid="new-password">
      <Kicker>{t("signInKicker")}</Kicker>
      <h1 className="mt-1 type-page">{t("newPasswordTitle")}</h1>
      <p className="mt-3 text-ink-soft">
        {t("newPasswordFor")} <span className="text-ink">{email}</span>
      </p>
      <div className="mt-5 space-y-stack">
        <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
        <TextField
          label={t("newPasswordLabel")}
          id="reset-password"
          name="new-password"
          type="password"
          autoComplete="new-password"
          value={password}
          error={problem.at("reset-password")}
          errorTestId="new-password-error"
          onChange={(event) => setPassword(event.target.value)}
          hint={t("joinPasswordHint")}
          minLength={10}
          required
        />
        <TextField
          label={t("newPasswordAgain")}
          id="reset-password-again"
          name="new-password-again"
          type="password"
          autoComplete="new-password"
          value={again}
          error={problem.at("reset-password-again")}
          errorTestId="new-password-error"
          onChange={(event) => setAgain(event.target.value)}
          required
        />
      </div>
      {maybeSaved ? <LinkMaybeUsed words={t("newPasswordMaybeSaved")} testId="new-password-maybe-saved" /> : null}
      {problem.rest ? (
        <p className="mt-4 notice-bad type-hint" role="alert" data-testid="new-password-error">
          {problem.rest}
        </p>
      ) : null}
      <Button type="submit" variant="accent" className="mt-5 w-full" busy={busy} busyWords={t("loginSubmitting")}>
        {t("newPasswordSubmit")}
      </Button>
    </form>
  );
}
