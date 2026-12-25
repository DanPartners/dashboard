"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { SetupStep } from "@/lib/setup";
import { Button } from "./ui";

/**
 * What the screen of the guided setup gives each step: the owner's cloud
 * sign-in, and the ways to save, move on, skip and go back. A step does its
 * own saving inside `run`, then calls `leave`.
 */
export type SetupFlow = {
  cloudUrl: string;
  cloudToken: string;
  /** Runs a step's work: busy while it runs, any error shown above the buttons. */
  run: (work: () => Promise<void>) => Promise<void>;
  /** Saves the progress and moves on (or skips). `stripeOn`: card as just saved, when this step changed it. */
  leave: (how: "continue" | "skip", stripeOn?: boolean) => Promise<void>;
  back: () => Promise<void>;
  /**
   * Finishes the setup, then opens a page: `to`, or where Dan opens. Every
   * link out of the setup goes through it: until the setup is finished, the
   * dashboard sends any other page back to it.
   */
  finish: (to?: string) => Promise<void>;
  busy: boolean;
  first: boolean;
  setError: (message: string | null) => void;
};

/**
 * One step's page: its title and words, what the owner fills in, and the
 * buttons at the foot. On a phone the main button comes first and is the
 * full width; on a tablet the buttons share a row. `form`: Enter continues
 * (not for a step with buttons of its own inside).
 */
export function StepFrame({
  step,
  title,
  lede,
  flow,
  children,
  onContinue,
  whyNot = null,
  form = false,
}: {
  step: SetupStep;
  title: string;
  lede?: string;
  flow: SetupFlow;
  children: React.ReactNode;
  onContinue: () => void;
  /** What the step still needs before Continue can be pressed (DAN-302). Nothing when it can. */
  whyNot?: string | null | false;
  form?: boolean;
}) {
  const { t } = useI18n();
  // Which of the three was pressed: that one says it is at work.
  const [pressed, setPressed] = useState<"back" | "skip" | "on">("on");
  const Wrapper = form ? "form" : "div";
  return (
    <Wrapper
      className="space-y-6"
      data-testid={`setup-step-${step}`}
      {...(form
        ? {
            onSubmit: (event: React.FormEvent) => {
              event.preventDefault();
              if (whyNot || flow.busy) return;
              setPressed("on");
              onContinue();
            },
          }
        : {})}
    >
      <div>
        <h2 className="type-section">{title}</h2>
        {lede ? <p className="mt-2 max-w-form type-lede text-ink-soft">{lede}</p> : null}
      </div>
      {children}
      <div className="pt-2">
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-2">
            {flow.first ? null : (
              <Button
                type="button"
                variant="neutral"
                className="flex-1 sm:flex-none"
                busy={flow.busy && pressed === "back"}
                disabled={flow.busy && pressed !== "back"}
                onClick={() => {
                  setPressed("back");
                  void flow.run(flow.back);
                }}
                data-testid="setup-back"
              >
                {t("setupBack")}
              </Button>
            )}
            <Button
              type="button"
              variant="neutral"
              className="flex-1 sm:flex-none"
              busy={flow.busy && pressed === "skip"}
              disabled={flow.busy && pressed !== "skip"}
              onClick={() => {
                setPressed("skip");
                void flow.run(() => flow.leave("skip"));
              }}
              data-testid="setup-skip"
            >
              {t("setupSkip")}
            </Button>
          </div>
          <Button
            type={form ? "submit" : "button"}
            variant="accent"
            className="sm:min-w-48"
            busy={flow.busy && pressed === "on"}
            busyWords={t("setupSaving")}
            disabled={flow.busy && pressed !== "on"}
            why={whyNot}
            onClick={
              form
                ? undefined
                : () => {
                    setPressed("on");
                    onContinue();
                  }
            }
            data-testid="setup-continue"
          >
            {t("setupContinue")}
          </Button>
        </div>
        <p className="mt-3 type-hint text-ink-soft">{t("setupSkipNote")}</p>
      </div>
    </Wrapper>
  );
}

/** A choice the owner ticks: a big touch target with a line saying what it means. */
export function ChoiceRow({
  id,
  checked,
  onChange,
  label,
  hint,
  type = "checkbox",
  name,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint?: string;
  type?: "checkbox" | "radio";
  name?: string;
}) {
  return (
    <label
      htmlFor={id}
      className={`flex min-h-control cursor-pointer items-start gap-3 rounded-tile bg-paper-raised px-4 py-3.5 transition-[background-color,box-shadow] duration-150 choice-card ${checked ? "ring-2 ring-ink" : "shadow-card hover:bg-paper-raised-tint"}`}
    >
      <input id={id} type={type} name={name} checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-1 size-5 shrink-0" />
      <span className="min-w-0">
        <span className="block type-sub leading-tight">{label}</span>
        {hint ? <span className="mt-1 block type-hint text-ink-soft">{hint}</span> : null}
      </span>
    </label>
  );
}
