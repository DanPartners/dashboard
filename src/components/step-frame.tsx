"use client";

import { ArrowLeft } from "lucide-react";
import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { Button, Kicker } from "./ui";

/**
 * One section of a flow, as the whole page (RK, 30 Nov 2026, DAN-77): where
 * the person is ("Step 2 of 3"), what this page is for, and a way back to the
 * step before. Reading moves to the heading when the step changes.
 */
export function StepFrame({
  step,
  n,
  total,
  title,
  lede,
  onBack,
  backLabel,
  children,
  className = "max-w-read",
}: {
  step: string;
  n: number;
  total: number;
  title: string;
  lede?: string;
  onBack?: () => void;
  backLabel?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    // Not on the first paint: only when the person moved to another step.
    if (shown.current !== null && shown.current !== step) heading.current?.focus();
    shown.current = step;
  }, [step]);

  return (
    <section className={`mx-auto w-full ${className}`} data-testid="step" data-step={step}>
      {/* Clear of the corner tools, where the page has them (--corner, DAN-78). With no room for both, the step goes beneath the way back (DAN-190). */}
      <div className="flex min-h-control flex-wrap items-center justify-between gap-x-3 gap-y-1 pr-[var(--corner,0px)]">
        {onBack ? (
          <Button type="button" variant="neutral" onClick={onBack} data-testid="step-back">
            <ArrowLeft className="size-4 shrink-0" aria-hidden />
            {backLabel ?? t("stepBack")}
          </Button>
        ) : (
          <span />
        )}
        {total > 1 ? (
          <span data-testid="step-place">
            <Kicker>{t("stepOf").replace("{n}", String(n)).replace("{total}", String(total))}</Kicker>
          </span>
        ) : null}
      </div>
      <h1 ref={heading} tabIndex={-1} className="mt-1 pb-2 type-page outline-none md:mt-2 md:pb-3">
        {title}
      </h1>
      {lede ? <p className="mt-3 type-lede text-ink-soft">{lede}</p> : null}
      <div className="mt-4 md:mt-5">{children}</div>
    </section>
  );
}
