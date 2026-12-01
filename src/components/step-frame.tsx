"use client";

import { useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { Kicker } from "./ui";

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
  className = "max-w-2xl",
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
      {/* Clear of the corner tools, where the page has them (--corner, DAN-78). */}
      <div className="flex min-h-11 items-center justify-between gap-3 pr-[var(--corner,0px)]">
        {onBack ? (
          <button type="button" className="min-h-11 cursor-pointer font-display text-ink-soft underline active:text-ink" onClick={onBack} data-testid="step-back">
            ← {backLabel ?? t("stepBack")}
          </button>
        ) : (
          <span />
        )}
        {total > 1 ? (
          <span data-testid="step-place">
            <Kicker>{t("stepOf").replace("{n}", String(n)).replace("{total}", String(total))}</Kicker>
          </span>
        ) : null}
      </div>
      <h1 ref={heading} tabIndex={-1} className="mt-1 border-b-[3px] border-ink pb-2 font-display text-2xl leading-tight outline-none md:mt-2 md:pb-3 md:text-4xl">
        {title}
      </h1>
      {lede ? <p className="mt-3 text-lg leading-relaxed text-ink-soft">{lede}</p> : null}
      <div className="mt-4 md:mt-5">{children}</div>
    </section>
  );
}
