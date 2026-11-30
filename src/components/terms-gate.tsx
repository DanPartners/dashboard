"use client";

import { useState } from "react";
import { acceptDanTerms, canAccept, getDanTerms, type DanTerms } from "@/lib/dan-terms";
import { isDanError } from "@/lib/errors";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { DanGlyph } from "./mark";
import { Button, TextField } from "./ui";

/** Dan's terms in a box the owner can scroll, as on Settings, Subscription. */
export function TermsBox({ text, label }: { text: string; label: string }) {
  return (
    <div className="max-h-80 overflow-y-auto border border-rule bg-paper-raised p-3 text-sm leading-relaxed whitespace-pre-line" tabIndex={0} data-testid="terms-text" aria-label={label}>
      {text}
    </div>
  );
}

/**
 * The owner reads Dan's terms and accepts them before carrying on (RK, 30 Nov
 * 2026, DAN-73): shown in place of the dashboard to an owner whose shop has
 * not accepted the terms in force. Nothing else opens until they accept;
 * signing out is always there. Staff with a PIN never see this.
 */
export function TermsGateScreen({
  status,
  cloudUrl,
  cloudToken,
  shopName,
  onAccepted,
  onSignOut,
  signOutLabel,
  languageToggle,
}: {
  status: DanTerms;
  cloudUrl: string;
  cloudToken: string;
  shopName: string;
  onAccepted: () => void;
  onSignOut: () => void;
  signOutLabel: string;
  languageToggle: React.ReactNode;
}) {
  const { t } = useI18n();
  // The terms on screen: a newer version takes their place if one was published meanwhile.
  const [shown, setShown] = useState(status);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const terms = shown.terms;
  if (!terms) return null;

  const accept = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canAccept(name, agreed)) {
      setMessage(t("dealNeedNameAndTick"));
      return;
    }
    setBusy(true);
    setMessage(null);
    acceptDanTerms(cloudUrl, cloudToken, terms.version, name)
      .then(() => onAccepted())
      .catch(async (error: unknown) => {
        if (isDanError(error) && error.code === "terms_changed") {
          // Dan published a newer version while this page was open: show it, and ask again.
          const next = await getDanTerms(cloudUrl, cloudToken).catch(() => null);
          if (next && !next.needsAcceptance) return onAccepted();
          if (next?.terms) setShown(next);
          setAgreed(false);
          setMessage(t("termsChanged"));
        } else {
          setMessage(cloudMessage(error, t));
        }
        setBusy(false);
      });
  };

  return (
    <div className="min-h-dvh bg-paper text-ink" data-testid="terms-gate">
      <header className="flex items-center justify-between gap-3 border-b border-rule px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <DanGlyph />
          <span className="truncate font-display text-lg">{shopName}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="w-36">{languageToggle}</div>
          <Button variant="line" onClick={onSignOut} data-testid="sign-out">
            {signOutLabel}
          </Button>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        <form className="space-y-5" onSubmit={accept}>
          <h1 className="font-display text-4xl leading-none">{t("dealTermsTitle")}</h1>
          <p className="text-lg leading-relaxed text-ink-soft" data-testid="terms-gate-lede">
            {shown.accepted ? t("termsGateChanged").replace("{version}", shown.accepted.termsVersion) : t("termsGateFirst")}
          </p>
          <p className="text-sm text-ink-soft">
            {t("dealTermsVersion")} <span data-testid="terms-version">{terms.version}</span>
          </p>
          <TermsBox text={terms.text} label={t("dealTermsTitle")} />
          <div className="max-w-sm">
            <TextField label={t("dealYourName")} id="terms-name" name="name" autoComplete="name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
          </div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 size-5" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} data-testid="terms-agree" />
            <span>{t("termsAgree")}</span>
          </label>
          {message ? (
            <p className="border-l-2 border-accent pl-3 text-sm" role="alert" data-testid="terms-gate-message">
              {message}
            </p>
          ) : null}
          <Button type="submit" variant="accent" className="min-h-12 px-6" disabled={busy} data-testid="terms-accept">
            {busy ? t("termsAccepting") : t("termsAccept")}
          </Button>
          <p className="text-sm text-ink-soft">{t("termsGateStaff")}</p>
        </form>
      </main>
    </div>
  );
}
