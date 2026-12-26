"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { inSentence, stepWords, STRIPE_ROUTE, stripeTrouble, type FirstDay, type NextStep } from "@/lib/setup-next";
import { isVisitor } from "@/lib/visitor";
import { useShop } from "@/lib/shop-context";
import { writePersisted } from "@/lib/storage";
import { useFirstDay } from "@/lib/use-first-day";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
import { Button, buttonClass } from "./ui";
import { WAY_LABEL } from "./way-payments";

/*
 * What stands between a new shop and its first customer (DAN-220): one list,
 * at the top of Orders and at the end of the setup. The rule is
 * lib/setup-next. A tick is only ever for something that is done.
 */

/** A step's button: a link, or `onGo` where something has to be saved before the page is left (the end of the setup). */
export function StepButton({ step, filled, onGo, busy }: { step: NextStep; filled: boolean; onGo?: (href: string) => void; busy?: boolean }) {
  const { t } = useI18n();
  if (!step.href || !step.action) return null;
  const look = `${buttonClass(filled ? "accent" : "neutral")} shrink-0`;
  const href = step.href;
  if (onGo) {
    return (
      <button type="button" className={look} disabled={busy} onClick={() => onGo(href)} data-testid={`next-${step.id}-go`}>
        {t(step.action)}
      </button>
    );
  }
  return (
    <Link href={href} className={look} data-testid={`next-${step.id}-go`}>
      {t(step.action)}
    </Link>
  );
}

/** One step still to do, or a suggestion: its mark, its words, and its button beside them, or under them on a phone. */
export function StepRow({ step, mark, children }: { step: NextStep; mark: "next" | "later" | "suggestion"; children?: React.ReactNode }) {
  const { t } = useI18n();
  const ring = { next: "border-2 border-accent", later: "border-2 border-edge", suggestion: "" }[mark];
  return (
    <li className="flex items-start gap-3 py-3.5" data-testid={`next-${step.id}`} data-state={step.state}>
      <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${ring}`} aria-hidden>
        {mark === "suggestion" ? <span className="size-1.5 rounded-full bg-ink-soft" /> : null}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-60">
          <p className="type-sub leading-snug">{t(step.title)}</p>
          {step.body ? <p className="mt-0.5 max-w-form text-ink-soft">{t(step.body)}</p> : null}
        </div>
        {children}
      </div>
    </li>
  );
}

/** What is done, ticked in a line, then what is left, one after the other. The one filled button is on the next job. */
export function StepsToOpen({ day, onGo, busy }: { day: FirstDay; onGo?: (href: string) => void; busy?: boolean }) {
  const { t } = useI18n();
  const finished = day.steps.filter((step) => step.state === "done");
  const total = finished.length + day.missing.length;
  return (
    <>
      <div className="flex items-center gap-3">
        {/* A piece for each: green for what is done, red for the next, as in the setup itself. */}
        <span className="flex flex-1 gap-1" aria-hidden>
          {Array.from({ length: total }, (_, index) => (
            <span key={index} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${index < finished.length ? "bg-ok" : index === finished.length ? "bg-accent" : "bg-tint-3"}`} />
          ))}
        </span>
        <span className="shrink-0 type-hint text-ink-soft tabular-nums" data-testid="first-day-count">
          {t("firstDayDone").replace("{done}", String(finished.length)).replace("{total}", String(total))}
        </span>
      </div>
      {finished.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5" data-testid="first-day-done">
          {finished.map((step) => (
            <li key={step.id} className="flex items-center gap-1.5 type-hint" data-testid={`next-${step.id}`} data-state="done">
              <span className="grid size-4.5 shrink-0 place-items-center rounded-full bg-ok text-on-status" aria-hidden>
                <Check className="size-3" strokeWidth={3} />
              </span>
              {step.ways ? t("firstDayWays").replace("{step}", t(step.title)).replace("{ways}", step.ways.map((way) => t(WAY_LABEL[way])).join(t("langListJoin"))) : t(step.title)}
              <span className="sr-only">, {t("firstDayStepDone")}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <ol className="mt-1.5 divide-y divide-rule-faint *:last:pb-0">
        {day.missing.map((step, index) => (
          <StepRow key={step.id} step={step} mark={index === 0 ? "next" : "later"}>
            <StepButton step={step} filled={index === 0} onGo={onGo} busy={busy} />
          </StepRow>
        ))}
      </ol>
    </>
  );
}

/** One line for one or for more: "1 thing", "2 things". */
export const forCount = (count: number, one: string, many: string) => (count === 1 ? one : many.replace("{count}", String(count)));

/**
 * At the top of Orders until customers can order; it folds away by itself
 * when the last job is done, and comes back if they no longer can. Once they
 * can, one line says what the owner chose and has not finished (a restaurant
 * whose tables order while collection waits for card payments), until it is
 * done or hidden on this device.
 */
export function FirstDayOnOrders() {
  const { t } = useI18n();
  const shop = useShop();
  const day = useFirstDay();
  // Stripe stopped cards that worked, or holds the payouts (DAN-271): said first, with no "Hide", until Stripe is satisfied.
  const session = shop.persisted.session;
  const trouble = session && !isVisitor(session) ? stripeTrouble(shop.snapshot?.ordering.waysReady) : null;
  // The line about connecting cards is for a shop that never did: it is not said beside this one.
  const next = day?.canOrder ? day.left.find((step) => !(trouble === "stopped" && step.id === "connect_card")) : undefined;
  const nextKey = next ? `${shop.persisted.session?.shop.id}:${next.id}` : null;
  const left = shop.persisted.leftHidden === nextKey ? undefined : next;
  const count = day?.missing.length ?? 0;
  return (
    <>
      <Collapse open={Boolean(trouble)}>
        {trouble ? (
          <div className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 notice-bad" role="alert" data-testid="stripe-trouble" data-trouble={trouble}>
              <p className="min-w-0 flex-1 basis-60">{t(trouble === "stopped" ? "stripeStoppedCards" : "stripeHoldsPayouts")}</p>
              <Link href={STRIPE_ROUTE} className={`${buttonClass(trouble === "stopped" ? "accent" : "neutral")} shrink-0`} data-testid="stripe-trouble-go">
                {t(trouble === "stopped" ? "paymentsFinishButton" : "stripeOpen")}
              </Link>
            </div>
          </div>
        ) : null}
      </Collapse>
      <Collapse open={Boolean(day && !day.canOrder)}>
        {day && !day.canOrder ? (
          <div className="pb-5">
            <section className="card p-card" aria-labelledby="first-day-title" data-testid="first-day">
              <h2 id="first-day-title" className="type-section">
                {forCount(count, t("firstDayOne"), t("firstDayMany"))}
              </h2>
              <p className="mt-1 mb-4 text-ink-soft">{t(count === 1 ? "firstDayLedeOne" : "firstDayLedeMany")}</p>
              <StepsToOpen day={day} />
            </section>
          </div>
        ) : null}
      </Collapse>
      <Collapse open={Boolean(left)}>
        {left ? (
          <div className="pb-4">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 notice" role="status" data-testid="first-day-left">
              <p className="min-w-0 flex-1 basis-60">
                <span className="font-medium">{t("leftNow")}</span> {t("leftOne").replace("{step}", inSentence(t(stepWords(left))))}
                {left.id === "phone" ? ` ${t("phoneUse")}` : left.id === "business" ? ` ${t("businessWhy")}` : null}
              </p>
              <span className="flex flex-wrap gap-2">
                <StepButton step={left} filled={false} />
                {/* The phone number is asked for until it is there: customers are told to call it (DAN-273). So is who runs the shop, which they must see (DAN-312). */}
                {left.id === "phone" || left.id === "business" ? null : (
                  <Button type="button" variant="neutral" onClick={() => writePersisted({ leftHidden: nextKey })} data-testid="first-day-left-hide">
                    {t("leftHide")}
                  </Button>
                )}
              </span>
            </div>
          </div>
        ) : null}
      </Collapse>
    </>
  );
}
