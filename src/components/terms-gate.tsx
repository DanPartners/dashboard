"use client";

import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { acceptDanTerms, canAccept, getDanTerms, type DanTerms, type TermsText } from "@/lib/dan-terms";
import { isDanError } from "@/lib/errors";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { downloadTerms } from "@/lib/terms-copy";
import { LanguageToggle } from "./language-toggle";
import { DanGlyph } from "./mark";
import { Button, Dialog, TextField } from "./ui";

/** Dan's terms in a box the owner can scroll, as on Settings, Account, Dan Plan. */
export function TermsBox({ text, label }: { text: string; label: string }) {
  return (
    <div className="max-h-80 overflow-y-auto tile p-4 type-hint whitespace-pre-line" tabIndex={0} data-testid="terms-text" aria-label={label}>
      {text}
    </div>
  );
}

/**
 * Under Dan's terms wherever they are read (DAN-288): the language that
 * applies, and a copy to keep. `accepting`: where the owner is about to accept
 * them, which emails them a copy too (DAN-292).
 */
export function TermsCopy({ terms, accepting = false }: { terms: TermsText; accepting?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="type-hint text-ink-soft" data-testid="terms-english">
      <p>{t("termsEnglish")}</p>
      <div className="flex flex-wrap items-center gap-x-3">
        <button type="button" className="min-h-control font-medium text-ink underline underline-offset-4" onClick={() => downloadTerms(terms)} data-testid="terms-download">
          {t("termsDownload")}
        </button>
        {accepting ? <p>{t("termsEmailed")}</p> : null}
      </div>
    </div>
  );
}

/**
 * Why the terms are on the screen: `read`, from the band while the shop is at
 * work; `opening`, asked as the shop is opened; `page`, before anything else.
 */
type TermsWhy = "read" | "opening" | "page";

/**
 * The owner reads Dan's terms and accepts them (RK, 30 Nov 2026, DAN-73), over
 * the page that is open and without taking it away (DAN-270). `onBack` goes
 * back to it. Null once the shop is closed and nothing is left to finish: then
 * nothing else opens until they are accepted, and signing out is always there.
 */
export function TermsLayer({
  status,
  cloudUrl,
  cloudToken,
  shopName,
  why,
  onBack,
  onAccepted,
  onSignOut,
}: {
  status: DanTerms;
  cloudUrl: string;
  cloudToken: string;
  shopName: string;
  why: TermsWhy;
  onBack: (() => void) | null;
  onAccepted: (next: DanTerms) => void;
  onSignOut: () => void;
}) {
  const { t } = useI18n();
  // The terms on screen: a newer version takes their place if one was published meanwhile.
  const [shown, setShown] = useState(status);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // The first words, and not a button: they can come while someone types, whose next key must press nothing.
  const lede = useRef<HTMLParagraphElement>(null);
  useEffect(() => lede.current?.focus(), []);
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
      .then(onAccepted)
      .catch(async (error: unknown) => {
        if (isDanError(error) && (error.code === "terms_changed" || error.code === "terms_missing")) {
          // Dan published a newer version while this page was open, or took its terms back (DAN-211, text 74): show what there is now, or let the owner in when none are left.
          const next = await getDanTerms(cloudUrl, cloudToken).catch(() => null);
          if (next && !next.needsAcceptance) return onAccepted(next);
          if (next?.terms) setShown(next);
          setAgreed(false);
          setMessage(t("termsChanged"));
        } else {
          setMessage(cloudMessage(error, t));
        }
        setBusy(false);
      });
  };

  const accepted = shown.accepted;
  const says = accepted ? t(why === "page" ? "termsGateChanged" : "termsLayerChanged").replace("{version}", accepted.termsVersion) : t(why === "page" ? "termsGateFirst" : "termsLayerFirst");

  return (
    <Dialog
      open
      full
      title={t("dealTermsTitle")}
      onClose={onBack ?? undefined}
      data-testid="terms-gate"
      top={
        <div className="flex min-h-control flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {onBack ? (
            <Button type="button" variant="neutral" onClick={onBack} data-testid="terms-back">
              <ArrowLeft className="size-4 shrink-0" aria-hidden />
              {t("stepBack")}
            </Button>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-3">
                <DanGlyph />
                <span className="truncate font-display text-lg">{shopName}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <LanguageToggle />
                <Button type="button" variant="neutral" onClick={onSignOut} data-testid="sign-out">
                  {t("signOut")}
                </Button>
              </div>
            </>
          )}
        </div>
      }
    >
      <form className="space-y-stack" onSubmit={accept}>
        <p ref={lede} tabIndex={-1} className="read-out type-lede text-ink-soft" data-testid="terms-gate-lede">
          {says}
        </p>
        {why === "page" ? null : <p data-testid="terms-gate-why">{t(why === "opening" ? "termsBeforeOpening" : "termsMeanwhile")}</p>}
        <p className="type-hint text-ink-soft">
          {t("dealTermsVersion")} <span data-testid="terms-version">{terms.version}</span>
        </p>
        <TermsBox text={terms.text} label={t("dealTermsTitle")} />
        <TermsCopy terms={terms} accepting />
        <div className="max-w-sm">
          <TextField label={t("dealYourName")} id="terms-name" name="name" autoComplete="name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
        </div>
        <label className="flex min-h-control cursor-pointer items-start gap-3">
          <input type="checkbox" className="mt-1 size-5" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} data-testid="terms-agree" />
          <span>{t("termsAgree")}</span>
        </label>
        {message ? (
          <p className="notice-bad type-hint" role="alert" data-testid="terms-gate-message">
            {message}
          </p>
        ) : null}
        <Button type="submit" variant="accent" className="px-4" busy={busy} busyWords={t("termsAccepting")} data-testid="terms-accept">
          {t(why === "opening" ? "termsAcceptAndOpen" : "termsAccept")}
        </Button>
      </form>
    </Dialog>
  );
}
