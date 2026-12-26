"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { applyShopType, getShopType, homeRoute, kindOf, TYPE_CARDS, type ShopType } from "@/lib/flows";
import { BUSINESS_FORM, type NextStepId } from "@/lib/setup-next";
import { shopAddressOf } from "@/lib/tables";
import { useFormProblem } from "@/lib/form-problem";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { settingsRoute } from "@/lib/settings";
import {
  cardChosen,
  getSetup,
  leaveStep,
  previousStep,
  resumeStep,
  saveSetup,
  savedStep,
  visibleSteps,
  type SetupProgress,
  type SetupStep,
  type SetupView,
} from "@/lib/setup";
import { useShop } from "@/lib/shop-context";
import { useFirstDay } from "@/lib/use-first-day";
import { markSetupFinished, useSetupAccess } from "@/lib/use-setup";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { announce } from "@/lib/announce";
import { forCount, StepButton, StepRow, StepsToOpen } from "./first-day";
import { BusinessFields, useBusinessForm } from "./business-form";
import { ItemsStep, OrderingStep, PaymentsStep } from "./setup-steps";
import { StepFrame, type SetupFlow } from "./setup-frame";
import { Button, buttonClass, Kicker, PageTitle, TextField } from "./ui";
import { useTerms } from "./terms-provider";

/** Where a step that was skipped is done later. */
const LATER: Record<SetupStep, { href: string; label: CopyKey }> = {
  type: { href: settingsRoute("ordering"), label: "setupLaterType" },
  details: { href: settingsRoute("shop"), label: "setupLaterDetails" },
  business: { href: BUSINESS_FORM, label: "setupLaterBusiness" },
  ordering: { href: settingsRoute("ordering"), label: "setupLaterOrdering" },
  payments: { href: `${settingsRoute("integrations")}/stripe`, label: "setupLaterPayments" },
  items: { href: "/shop/menu", label: "setupLaterItems" },
};

/**
 * The guided setup for a new owner: how the shop serves (collection or table
 * service), shop details, who runs it, how customers order and each way is
 * paid, card payments (only if a way takes card), and the shop's items (it starts with
 * none). Where the owner got to is kept in the Dan cloud after every step,
 * so it can be left and picked up later, on any device. The demo is sent to
 * the orders screen.
 */
export function SetupScreen() {
  const { t } = useI18n();
  const shop = useShop();
  const router = useRouter();
  const access = useSetupAccess();
  const cloudUrl = access?.cloudUrl ?? null;
  const cloudToken = access?.cloudToken ?? null;
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  // What the owner has moved to since the screen opened, and the skipped list as they left it.
  const [moved, setMoved] = useState<{ view: SetupView; skipped: SetupStep[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Not for the demo, or a sign-in with no Dan cloud behind it.
  useEffect(() => {
    if (shop.ready && !access) router.replace("/shop/orders");
  }, [shop.ready, access, router]);

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    getSetup(cloudUrl, cloudToken)
      .then((found) => {
        if (cancelled) return;
        // Finished already (or a shop from before the setup): nothing to do here.
        if (found.done) router.replace("/shop/orders");
        else setProgress(found);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setLoadError(caught);
      });
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken, attempt, router]);

  // Card as the shop has it saved: it decides whether the card step is on the path. Unknown until the shop has loaded.
  const stripeOn = shop.snapshot ? shop.snapshot.ordering.settings.stripe : null;
  const skipped = moved?.skipped ?? progress?.skipped ?? [];
  const view: SetupView | null = moved?.view ?? (progress && stripeOn !== null ? resumeStep(progress.step, cardChosen(stripeOn, progress.skipped)) : null);

  // Each step starts from its top: the last one may have been left scrolled to its buttons.
  useEffect(() => {
    if (view) window.scrollTo({ top: 0 });
  }, [view]);

  if (!access) return null;

  if (!view) {
    return (
      <div className="max-w-read" data-testid="setup-loading">
        <PageTitle title={t("setupTitle")} />
        {loadError ? (
          <div className="space-y-stack">
            <p className="notice-bad" role="alert">
              {cloudMessage(loadError, t)}
            </p>
            <Button
              variant="neutral"
              onClick={() => {
                setLoadError(null);
                setAttempt((count) => count + 1);
              }}
            >
              {t("setupRetry")}
            </Button>
          </div>
        ) : (
          <p className="text-ink-soft" role="status">
            {t("setupLoading")}
          </p>
        )}
      </div>
    );
  }

  const card = cardChosen(stripeOn ?? false, skipped);
  const steps = visibleSteps(card);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setBusy(false);
    }
  };

  const open = async (next: SetupView, nextSkipped: SetupStep[]) => {
    const saved = await saveSetup(access.cloudUrl, access.cloudToken, { done: false, step: savedStep(next), skipped: nextSkipped });
    // Finished on another device: it stays finished, and this page goes to Orders (DAN-211, text 36).
    if (saved.done) {
      markSetupFinished(access.cloudToken, shop.persisted.session?.token);
      router.replace("/shop/orders");
      return;
    }
    setMoved({ view: next, skipped: nextSkipped });
  };

  const flow: SetupFlow = {
    cloudUrl: access.cloudUrl,
    cloudToken: access.cloudToken,
    run,
    busy,
    first: previousStep(view, card) === null,
    setError,
    async leave(how, stripe) {
      if (view === "done") return;
      const result = leaveStep(view, how, skipped, stripe ?? stripeOn ?? false);
      await open(result.next, result.skipped);
    },
    async back() {
      const before = previousStep(view, card);
      if (before) await open(before, skipped);
    },
    finish: (to) =>
      run(async () => {
        await saveSetup(access.cloudUrl, access.cloudToken, { done: true, step: "items", skipped });
        // The cloud closes a new shop here that still needs a phone number (DAN-273): the page it goes to says so at once.
        await shop.retryRemote().catch(() => undefined);
        markSetupFinished(access.cloudToken, shop.persisted.session?.token);
        // Where Dan opens for the kind of shop picked (DAN-143).
        const ordering = shop.snapshot?.ordering;
        router.push(to ?? homeRoute(kindOf(ordering?.shopType, ordering?.settings ?? { table: false })));
      }),
  };

  return (
    <div className="max-w-read" data-testid="setup" data-step={view}>
      <PageTitle title={t("setupTitle")} />
      {view === "done" ? null : (
        <div className="mb-6">
          <p className="text-ink-soft">{t("setupLede")}</p>
          <div className="mt-4" data-testid="setup-step-of">
            <Kicker>
              {t("setupStepOf")
                .replace("{n}", String(Math.max(1, steps.indexOf(view) + 1)))
                .replace("{total}", String(steps.length))}
            </Kicker>
          </div>
          <ol className="mt-2 flex gap-1" aria-label={t("setupProgress")}>
            {steps.map((step, index) => (
              <li
                key={step}
                aria-current={step === view ? "step" : undefined}
                className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${index < steps.indexOf(view) ? "bg-ok" : index === steps.indexOf(view) ? "bg-accent" : "bg-tint-3"}`}
              />
            ))}
          </ol>
        </div>
      )}
      {/* Keyed by the step, so each one arrives: nothing is swapped in one frame (DAN-68). */}
      <div key={view} className={view === "done" ? undefined : "step-arrive"}>
        {view === "type" ? <TypeStep flow={flow} /> : null}
        {view === "details" ? <DetailsStep flow={flow} /> : null}
        {view === "business" ? <BusinessStep flow={flow} /> : null}
        {view === "ordering" ? <OrderingStep flow={flow} /> : null}
        {view === "payments" ? <PaymentsStep flow={flow} /> : null}
        {view === "items" ? <ItemsStep flow={flow} /> : null}
        {view === "done" ? <DoneStep flow={flow} skipped={skipped} /> : null}
      </div>
      {error ? (
        <p className="mt-4 notice-bad type-hint" role="alert" data-testid="setup-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Step 1: the kind of shop (DAN-143): a stall, an e-commerce shop, a takeaway, a
 * cafe or a restaurant, each saying what it starts with. Picking one and
 * continuing starts the shop's ordering from it in the cloud
 * (`applyShopType`): which ways are on and how each is paid, which the
 * ordering step shows the ways that kind uses. The first pick needs no
 * confirmation. It can be picked again later in Settings, after a warning.
 */
function TypeStep({ flow }: { flow: SetupFlow }) {
  const { t } = useI18n();
  const shop = useShop();
  // The kind the shop picked: undefined until the cloud has said, null when none was picked yet.
  const [current, setCurrent] = useState<ShopType | null | undefined>(undefined);
  const [choice, setChoice] = useState<ShopType | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const { cloudUrl, cloudToken } = flow;

  useEffect(() => {
    let cancelled = false;
    getShopType(cloudUrl, cloudToken)
      .then((found) => {
        if (!cancelled) setCurrent(found);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setLoadError(caught);
      });
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken]);

  const selected = choice ?? current ?? null;

  const next = () =>
    flow.run(async () => {
      let stripe: boolean | undefined;
      if (selected && selected !== current) {
        const settings = await applyShopType(cloudUrl, cloudToken, selected);
        stripe = settings.stripe;
        setCurrent(selected);
        // What the kind starts with is on the page at once, also when the line drops before the shop is read again (DAN-211, text 36).
        shop.shopTypeApplied(selected, settings);
        // The kind, the ordering settings and whether customers check allergens (DAN-199) changed: read them again, so the next steps show them.
        await shop.retryRemote().catch(() => undefined);
      }
      // Whether card is part of what the kind starts with decides if the card payments step is on the path.
      await flow.leave("continue", stripe);
    });

  return (
    <StepFrame step="type" title={t("setupTypeTitle")} lede={t("setupTypeLede")} flow={flow} onContinue={() => void next()} whyNot={selected === null && t("whyShopType")}>
      <div role="radiogroup" aria-label={t("setupTypeTitle")} className="grid gap-3 md:grid-cols-2">
        {TYPE_CARDS.map((option) => {
          const on = selected === option.type;
          return (
            <label
              key={option.type}
              className={`flex cursor-pointer flex-col rounded-panel bg-paper-raised p-card transition-[background-color,box-shadow] duration-150 choice-card ${on ? "ring-2 ring-ink" : "shadow-card hover:bg-paper-raised-tint"}`}
              data-testid={`setup-type-${option.type}`}
            >
              <span className="flex items-center gap-3 type-sub leading-tight">
                <input type="radio" name="setup-type" value={option.type} checked={on} onChange={() => setChoice(option.type)} className="size-5 shrink-0" />
                {t(option.label)}
              </span>
              <span className="mt-2 mb-3 block text-ink-soft">{t(option.hint)}</span>
              {/* What it starts with, set apart: the part owners choose by. */}
              <span className="mt-auto block rounded-row bg-tint-1 px-3.5 py-2.5 type-hint">{t(option.starts)}</span>
            </label>
          );
        })}
      </div>
      {loadError ? (
        <p className="notice-bad type-hint" role="alert">
          {cloudMessage(loadError, t)}
        </p>
      ) : null}
    </StepFrame>
  );
}

/**
 * Step 2: the shop's name (and its Chinese name, as Settings has both),
 * address and phone. Saved the way Settings, Shop saves them.
 */
function DetailsStep({ flow }: { flow: SetupFlow }) {
  const { t } = useI18n();
  const shop = useShop();
  const current = shop.persisted.session?.shop;
  const [name, setName] = useState(current?.name ?? "");
  const [nameZh, setNameZh] = useState(current?.nameZh ?? "");
  const [address, setAddress] = useState(current?.address ?? "");
  const [city, setCity] = useState(current?.city ?? "");
  const [phone, setPhone] = useState(current?.phone ?? "");

  const problem = useFormProblem();
  const save = () =>
    flow.run(async () => {
      if (!name.trim()) {
        problem.say(t("fieldEmpty"), "setup-name");
        return;
      }
      await shop.saveShop({ name, nameZh, address, city, phone });
      await flow.leave("continue");
    });

  return (
    <StepFrame step="details" title={t("setupDetailsTitle")} lede={t("setupDetailsLede")} flow={flow} onContinue={() => void save()} form>
      <div className="section-card grid gap-stack sm:grid-cols-2">
        <TextField name="setup-name" label={t("shopDetailsName")} value={name} error={problem.at("setup-name")} maxLength={80} onChange={(event) => setName(event.target.value)} required />
        <TextField name="setup-name-zh" label={t("shopDetailsNameZh")} value={nameZh} maxLength={40} onChange={(event) => setNameZh(event.target.value)} />
        <TextField name="setup-address" label={t("shopDetailsAddress")} value={address} maxLength={200} autoComplete="street-address" onChange={(event) => setAddress(event.target.value)} />
        <TextField name="setup-city" label={t("shopDetailsCity")} value={city} maxLength={80} autoComplete="address-level2" onChange={(event) => setCity(event.target.value)} />
        <TextField name="setup-phone" label={t("shopDetailsPhone")} hint={t("phoneUse")} value={phone} maxLength={30} inputMode="tel" autoComplete="tel" onChange={(event) => setPhone(event.target.value)} />
      </div>
    </StepFrame>
  );
}

/**
 * Step 3: who runs the shop (DAN-312), which the law wants customers to see:
 * the form that Settings, Shop keeps (`business-form.tsx`).
 */
function BusinessStep({ flow }: { flow: SetupFlow }) {
  const { t } = useI18n();
  const form = useBusinessForm("setup-business");
  const next = () =>
    flow.run(async () => {
      if (await form.save()) await flow.leave("continue");
    });

  return (
    <StepFrame step="business" title={t("businessTitle")} lede={t("businessWhy")} flow={flow} onContinue={() => void next()} whyNot={form.draft.kind === null && t("whyBusinessKind")} form>
      <div className="section-card">
        <BusinessFields form={form} />
      </div>
    </StepFrame>
  );
}

/**
 * The end of the setup, chosen from the shop as it stands (DAN-68, DAN-220).
 * While something is still between the shop and its first customer, it says
 * how much is left and lists it, the next job's button filled; only a shop
 * customers can order from is called ready. Under that, what the owner can do
 * when they like: suggestions, never ticked. Steps skipped in the setup stay
 * listed. Every way out finishes the setup for good first (`flow.finish`), or
 * the dashboard would send the owner straight back here.
 */
function DoneStep({ flow, skipped }: { flow: SetupFlow; skipped: SetupStep[] }) {
  const { t } = useI18n();
  const shop = useShop();
  const day = useFirstDay(true);
  const [copied, setCopied] = useState(false);
  const address = shopAddressOf(shop.persisted.session);
  const count = day?.missing.length ?? 0;
  const go = (href: string) => void flow.finish(href);
  const suggestions = [...(day?.left ?? []), ...(day?.steps.filter((step) => step.state === "ready") ?? [])];
  // A skipped step that is ticked or listed above is not listed twice.
  const listed = (id: NextStepId) => day?.steps.some((step) => step.id === id);
  const later = skipped.filter((step) => !((step === "details" && listed("details")) || (step === "business" && listed("business")) || (step === "payments" && listed("connect_card")) || (step === "items" && listed("publish"))));
  // After the heading has landed, one at a time.
  const delay = (index: number) => ({ animationDelay: `${380 + index * 90}ms` });

  const [copyFailed, setCopyFailed] = useState(false);
  const copy = () => {
    setCopyFailed(false);
    // A browser that has no clipboard, or refuses: said, with what to do (DAN-211, text 36).
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(address))
      .then(() => {
        setCopied(true);
        announce(t("nextCopied"));
        window.setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => setCopyFailed(true));
  };
  // Ready, and closed: the page says so, with the button that opens it (DAN-211, text 36).
  const opening = shop.snapshot?.ordering.opening ?? null;
  const closed = Boolean(day) && count === 0 && opening !== null && !opening.open;
  const { openShop } = useTerms();
  const [opens, setOpens] = useState(false);
  const [openProblem, setOpenProblem] = useState<string | null>(null);
  const openNow = () => {
    setOpens(true);
    setOpenProblem(null);
    void openShop()
      .catch((error: unknown) => setOpenProblem(cloudMessage(error, t)))
      .finally(() => setOpens(false));
  };

  return (
    <div className="space-y-6" data-testid="setup-done" data-left={count}>
      {count > 0 ? (
        <div className="step-arrive">
          <h2 className="type-section">{forCount(count, t("setupDoneLeftOne"), t("setupDoneLeftMany"))}</h2>
          <p className="mt-1 max-w-form type-lede text-ink-soft">{t(count === 1 ? "setupDoneLeftLedeOne" : "setupDoneLeftLedeMany")}</p>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          <span className="done-mark" aria-hidden>
            <svg viewBox="0 0 48 48" width="44" height="44" fill="none">
              <path className="done-tick" d="M14 25l7 7 13-15" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
            </svg>
          </span>
          <div className="done-words">
            <h2 className="type-section">{t(day ? "setupDoneNow" : "setupDoneSaved")}</h2>
            <p className="mt-1 max-w-form type-lede text-ink-soft" data-testid="setup-done-lede">
              {t(closed ? "setupDoneClosedLede" : day ? "setupDoneLede" : "setupDoneSavedLede")}
            </p>
            {closed ? (
              <Button type="button" variant="accent" className="mt-3" busy={opens} onClick={openNow} data-testid="setup-done-open">
                {t("openShop")}
              </Button>
            ) : null}
            {openProblem ? (
              <p role="alert" className="mt-2 type-hint text-accent-ink" data-testid="setup-done-open-problem">
                {openProblem}
              </p>
            ) : null}
          </div>
        </div>
      )}

      {day && count > 0 ? (
        <section className="step-arrive section-card" style={delay(0)} aria-label={t("setupProgress")} data-testid="setup-left">
          <StepsToOpen day={day} onGo={go} busy={flow.busy} />
        </section>
      ) : null}

      {suggestions.length > 0 ? (
        <section className="step-arrive" style={delay(1)} aria-labelledby="setup-next" data-testid="setup-next">
          <h3 id="setup-next" className="type-label text-ink-soft">
            {t("setupDoneNext")}
          </h3>
          <ol className="mt-2 list-card py-1">
            {suggestions.map((step) => (
              <StepRow key={step.id} step={step} mark={step.state === "todo" ? "later" : "suggestion"}>
                {step.id === "link" ? (
                  <div className="flex w-full flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 basis-full rounded-field bg-tint-1 px-4 py-3 font-mono text-sm break-all select-all sm:basis-0" data-testid="next-link-address">
                      {address.replace(/^https?:\/\//, "")}
                    </span>
                    <a href={address} target="_blank" rel="noopener noreferrer" className={buttonClass("neutral")} data-testid="next-link-open">
                      {t("nextOpen")}
                    </a>
                    <Button type="button" variant="neutral" onClick={copy} data-testid="next-link-copy">
                      <Roll variant="fade">{t(copied ? "nextCopied" : "nextCopy")}</Roll>
                    </Button>
                    {copyFailed ? (
                      <p role="alert" className="basis-full type-hint text-accent-ink" data-testid="next-link-copy-failed">
                        {t("domainCopyFailed")}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <StepButton step={step} filled={false} onGo={go} busy={flow.busy} />
                )}
              </StepRow>
            ))}
          </ol>
        </section>
      ) : null}

      {later.length > 0 ? (
        <div className="step-arrive" style={delay(2)} data-testid="setup-later">
          <p className="type-sub">{t("setupDoneLater")}</p>
          <ul className="mt-2 list-card">
            {later.map((step) => (
              <li key={step}>
                <button type="button" className="list-row flex min-h-control cursor-pointer items-center justify-between gap-3 py-2.5 text-left" disabled={flow.busy} onClick={() => go(LATER[step].href)}>
                  <span>{t(LATER[step].label)}</span>
                  <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="neutral" disabled={flow.busy} onClick={() => void flow.run(flow.back)} data-testid="setup-back">
          {t("setupBack")}
        </Button>
        {/* Filled only when nothing is left: the next job has the filled button until then. */}
        <Button type="button" variant={count > 0 ? "neutral" : "accent"} className="sm:min-w-48" busy={flow.busy} busyWords={t("setupFinishing")} onClick={() => void flow.finish()} data-testid="setup-finish">
          {t("setupDoneButton")}
        </Button>
      </div>
    </div>
  );
}
