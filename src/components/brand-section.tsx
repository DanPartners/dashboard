"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { lostCall } from "@/lib/ask-again";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n } from "@/lib/i18n";
import { photoSrc } from "@/lib/photos";
import { useShop } from "@/lib/shop-context";
import { BRAND, resolveTheme } from "@/lib/theme";
import { useAskAgain } from "@/lib/use-ask-again";
import type { Brand } from "@/lib/types";
import { CouldNotLoad } from "./could-not-load";
import { Button } from "./ui";
import { ProFeatureCard } from "./pro-feature";

type Saving = { busy: boolean; message: string | null; failed: boolean };
const IDLE: Saving = { busy: false, message: null, failed: false };

/**
 * Owner only: the shop's colour and logo, for its ordering site (RK, 1 Dec
 * 2026, DAN-92). The dashboard itself is always in Dan's look. The colour is
 * shown on a small sample of the ordering site, with the text on it kept
 * readable as the site keeps it; the logo is kept by the Dan cloud like a
 * item photo.
 */
export function BrandSection() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  // Undefined while it loads; null where the cloud is from before the shop's colour and logo.
  const [brand, setBrand] = useState<Brand | null | undefined>(undefined);
  const [colour, setColour] = useState<string>(BRAND.vermilion);
  const [colourState, setColourState] = useState<Saving>(IDLE);
  const [logoState, setLogoState] = useState<Saving>(IDLE);
  const file = useRef<HTMLInputElement>(null);

  // The load failed (DAN-211, text 72): only a cloud that says it does not know the question is "from before" (null above).
  const [loadFailed, setLoadFailed] = useState<{ lost: object | null } | null>(null);
  const asking = useAskAgain(loadFailed?.lost ?? null);

  const load = useEffectEvent(() => shop.loadBrand());
  useEffect(() => {
    let stale = false;
    load().then(
      (loaded) => {
        if (stale) return;
        setBrand(loaded);
        setColour(loaded?.colour ?? BRAND.vermilion);
        setLoadFailed(null);
      },
      (error: unknown) => {
        if (!stale) setLoadFailed({ lost: lostCall(error) ? {} : null });
      },
    );
    return () => {
      stale = true;
    };
  }, [asking.turn]);

  if (!session) return null;
  const failed = (error: unknown) => messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined);
  // The sample paints as the ordering site will: Dan's paper and ink, the shop's colour, its text kept readable.
  const sample = resolveTheme({ paper: BRAND.ivory, ink: BRAND.ink, accent: colour, chrome: "paper" }).page;
  const logo = photoSrc(session, brand?.logo, "thumb");

  const saveColour = (next: string | null) => {
    setColourState({ busy: true, message: null, failed: false });
    shop
      .setBrandColour(next)
      .then((saved) => {
        setBrand(saved);
        setColour(saved.colour ?? BRAND.vermilion);
        setColourState({ busy: false, message: t("brandColourSaved"), failed: false });
      })
      .catch((error: unknown) => setColourState({ busy: false, message: failed(error), failed: true }));
  };

  const upload = (picked: File | undefined) => {
    if (!picked) return;
    setLogoState({ busy: true, message: null, failed: false });
    shop
      .uploadLogo(picked)
      .then((saved) => {
        setBrand(saved);
        setLogoState({ busy: false, message: t("brandLogoSaved"), failed: false });
      })
      .catch((error: unknown) => setLogoState({ busy: false, message: failed(error), failed: true }))
      .finally(() => {
        if (file.current) file.current.value = "";
      });
  };

  const remove = () => {
    setLogoState({ busy: true, message: null, failed: false });
    shop
      .removeLogo()
      .then((saved) => {
        setBrand(saved);
        setLogoState({ busy: false, message: t("brandLogoSaved"), failed: false });
      })
      .catch((error: unknown) => setLogoState({ busy: false, message: failed(error), failed: true }));
  };

  return (
    <section aria-labelledby="brand-title" className="no-print @container section-card" data-testid="brand-section">
      <h2 id="brand-title" className="type-section">
        {t("brandTitle")}
      </h2>
      <p className="mt-1 mb-4 text-ink-soft">{t("brandLede")}</p>
      {brand === null ? (
        <p className="notice" data-testid="brand-needs-cloud">
          {t("brandNeedsCloud")}
        </p>
      ) : brand === undefined && loadFailed ? (
        <CouldNotLoad again={asking.again} testId="brand-load-failed" />
      ) : (
        <div className="grid gap-6 @min-[32rem]:grid-cols-2">
          <div className="space-y-stack">
            <div>
              <label htmlFor="brand-colour" className="block type-label text-ink-soft">
                {t("brandColour")}
              </label>
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <input
                  id="brand-colour"
                  type="color"
                  value={colour}
                  disabled={brand === undefined || colourState.busy}
                  onChange={(event) => setColour(event.target.value)}
                  className="h-control w-16 cursor-pointer rounded-control border border-rule bg-paper-raised"
                  data-testid="brand-colour"
                />
                <span className="font-mono text-sm" data-testid="brand-colour-hex">
                  {colour}
                </span>
              </div>
              <p className="mt-1 type-hint text-ink-soft">{t("brandColourHint")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="accent" busy={colourState.busy} disabled={brand === undefined} onClick={() => saveColour(colour)} data-testid="brand-colour-save">
                {t("brandColourSave")}
              </Button>
              {brand?.colour ? (
                <Button type="button" variant="neutral" disabled={colourState.busy} onClick={() => saveColour(null)} data-testid="brand-colour-reset">
                  {t("brandColourReset")}
                </Button>
              ) : null}
            </div>
            {colourState.message ? (
              <p className={`type-hint ${colourState.failed ? "text-accent-ink" : "text-ink-soft"}`} role={colourState.failed ? "alert" : "status"} data-testid="brand-colour-status">
                {colourState.message}
              </p>
            ) : null}
          </div>

          {/* A sample of the ordering site: Dan's look, with the shop's colour and logo. */}
          <div className="self-start rounded-tile p-5" style={{ background: sample.paper, color: sample.ink }} aria-hidden data-testid="brand-sample">
            <div className="flex items-center gap-3">
              {/* The cloud's own photo address, already sized: not through Next's image optimiser, as the item photos. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logo ? <img src={logo} alt="" className="size-12 shrink-0 rounded-small bg-white object-contain" /> : null}
              <div className="min-w-0">
                <p className="font-display text-xl leading-tight">{session.shop.name}</p>
                <p className="font-zh text-sm" style={{ color: sample["accent-ink"] }}>
                  {session.shop.nameZh}
                </p>
              </div>
            </div>
            <span className="mt-4 inline-flex min-h-control items-center rounded-control px-4.5 font-semibold whitespace-nowrap" style={{ background: sample.accent, color: sample["on-accent"] }}>
              {t("brandPreviewButton")}
            </span>
          </div>

          <div className="space-y-stack @min-[32rem]:col-span-2">
            <div>
              <p className="type-label text-ink-soft">{t("brandLogo")}</p>
              <div className="mt-2 flex flex-wrap items-center gap-4">
                {logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logo} alt={t("brandLogo")} className="size-20 rounded-small border border-rule bg-white object-contain" data-testid="brand-logo" />
                ) : (
                  <p className="text-ink-soft" data-testid="brand-logo-none">
                    {t("brandLogoNone")}
                  </p>
                )}
                {/* Chosen with the button beside it, which is what a keyboard and a screen reader meet. */}
                <input ref={file} type="file" accept="image/*" className="sr-only" id="brand-logo-file" tabIndex={-1} aria-hidden onChange={(event) => upload(event.target.files?.[0])} data-testid="brand-logo-file" />
                <Button variant="neutral" busy={logoState.busy} disabled={brand === undefined} onClick={() => file.current?.click()} data-testid="brand-logo-upload">
                  {t(brand?.logo ? "brandLogoReplace" : "brandLogoUpload")}
                </Button>
                {brand?.logo ? (
                  <Button type="button" variant="danger" disabled={logoState.busy} onClick={remove} data-testid="brand-logo-remove">
                    {t("brandLogoRemove")}
                  </Button>
                ) : null}
              </div>
              <p className="mt-1 type-hint text-ink-soft">{t("brandLogoHint")}</p>
            </div>
            {logoState.message ? (
              <p className={`type-hint ${logoState.failed ? "text-accent-ink" : "text-ink-soft"}`} role={logoState.failed ? "alert" : "status"} data-testid="brand-logo-status">
                {logoState.message}
              </p>
            ) : null}
          </div>
        </div>
      )}
      {/* Dan Pro (DAN-109, DAN-125): the shop's own ordering site, designed and changed by Dan. Coming soon. */}
      <ProFeatureCard feature="ORDERING_PAGE_CONTENT" className="mt-6" />
    </section>
  );
}
