"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { applyFlow, FLOW_GROUPS, getShopFlow, type OrderFlow } from "@/lib/flows";
import { isDanError } from "@/lib/errors";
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
import { markSetupFinished, useSetupAccess } from "@/lib/use-setup";
import { ItemsStep, OrderingStep, PaymentsStep } from "./setup-steps";
import { StepFrame, type SetupFlow } from "./setup-frame";
import { Button, Kicker, PageTitle, TextField } from "./ui";

/** Where a step that was skipped is done later. */
const LATER: Record<SetupStep, { href: string; label: CopyKey }> = {
  type: { href: settingsRoute("flow"), label: "setupLaterType" },
  details: { href: settingsRoute("shop"), label: "setupLaterDetails" },
  ordering: { href: settingsRoute("ordering"), label: "setupLaterOrdering" },
  payments: { href: `${settingsRoute("integrations")}/stripe`, label: "setupLaterPayments" },
  items: { href: "/shop/menu", label: "setupLaterItems" },
};

/**
 * The guided setup for a new owner: how the shop works (a template), shop
 * details, how customers order and each way is paid, card payments (only if
 * a way takes card), and the starter items. Where the owner got to is kept in the Dan cloud after every step,
 * so it can be left and picked up later, on any device. Only the owner has
 * it: the counter PIN and the demo are sent to the orders screen.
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

  // Not for staff, the demo, or a sign-in with no Dan cloud behind it.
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

  if (!access) return null;

  if (!view) {
    return (
      <div className="max-w-2xl" data-testid="setup-loading">
        <PageTitle title={t("setupTitle")} />
        {loadError ? (
          <div className="space-y-4">
            <p className="border-l-2 border-accent pl-3" role="alert">
              {cloudMessage(loadError, t)}
            </p>
            <Button
              variant="line"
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
    await saveSetup(access.cloudUrl, access.cloudToken, { done: false, step: savedStep(next), skipped: nextSkipped });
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
  };

  const finish = () =>
    run(async () => {
      await saveSetup(access.cloudUrl, access.cloudToken, { done: true, step: "items", skipped });
      markSetupFinished(access.cloudToken, shop.persisted.session?.token);
      router.push("/shop/orders");
    });

  return (
    <div className="max-w-2xl" data-testid="setup" data-step={view}>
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
                className={`h-2 flex-1 ${index <= steps.indexOf(view) ? "bg-ink" : "bg-rule"}`}
              />
            ))}
          </ol>
        </div>
      )}
      <div key={view}>
        {view === "type" ? <TypeStep flow={flow} /> : null}
        {view === "details" ? <DetailsStep flow={flow} /> : null}
        {view === "ordering" ? <OrderingStep flow={flow} /> : null}
        {view === "payments" ? <PaymentsStep flow={flow} /> : null}
        {view === "items" ? <ItemsStep flow={flow} /> : null}
        {view === "done" ? <DoneStep flow={flow} skipped={skipped} onFinish={() => void finish()} /> : null}
      </div>
      {error ? (
        <p className="mt-4 border-l-2 border-accent pl-3 text-sm" role="alert" data-testid="setup-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Step 1: how the shop works (DAN-63). One list of templates in two groups,
 * each saying who it is for and how each way of ordering is paid. Picking one
 * and continuing starts the shop from it in the cloud: its business type
 * (screens, words, starter items) and its ordering and payment settings,
 * which the next steps show for the owner to change. Once the shop has an
 * order the cloud refuses (`template_locked`): its message is shown and the
 * owner carries on with the shop as it is.
 */
function TypeStep({ flow }: { flow: SetupFlow }) {
  const { t } = useI18n();
  const shop = useShop();
  // The flow the shop was started from: undefined until the cloud has said, null when none was picked yet.
  const [current, setCurrent] = useState<OrderFlow | null | undefined>(undefined);
  const [choice, setChoice] = useState<OrderFlow | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const { cloudUrl, cloudToken } = flow;

  useEffect(() => {
    let cancelled = false;
    getShopFlow(cloudUrl, cloudToken)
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
      if (selected && selected !== current && !locked) {
        try {
          stripe = (await applyFlow(cloudUrl, cloudToken, selected)).stripe;
        } catch (caught) {
          if (isDanError(caught) && caught.code === "template_locked") {
            setChoice(null);
            setLocked(true);
            setNote(`${cloudMessage(caught, t)} ${t("setupFlowKeep")}`);
            return;
          }
          throw caught;
        }
        setCurrent(selected);
        // The settings and starter items changed: read them again, so the next steps show them.
        await shop.retryRemote().catch(() => undefined);
      }
      // Whether card is part of the flow picked decides if the card payments step is on the path.
      await flow.leave("continue", stripe);
    });

  return (
    <StepFrame step="type" title={t("setupFlowTitle")} lede={t("setupFlowLede")} flow={flow} onContinue={() => void next()} canContinue={selected !== null || locked}>
      <div role="radiogroup" aria-label={t("setupFlowTitle")} className="space-y-6">
        {FLOW_GROUPS.map((group) => (
          <section key={group.title} aria-label={t(group.title)}>
            <h3 className="mb-2 font-display text-sm tracking-[0.16em] text-ink-soft uppercase">{t(group.title)}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {group.flows.map((option) => {
                const on = selected === option.flow;
                return (
                  <label
                    key={option.flow}
                    className={`flex cursor-pointer flex-col border-2 p-4 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${on ? "border-ink bg-paper-deep" : "border-rule bg-paper-raised"} ${locked ? "cursor-not-allowed opacity-60" : ""}`}
                    data-testid={`setup-flow-${option.flow}`}
                  >
                    <span className="flex items-center gap-3 font-display text-xl leading-tight">
                      <input
                        type="radio"
                        name="setup-flow"
                        value={option.flow}
                        checked={on}
                        disabled={locked}
                        onChange={() => {
                          setChoice(option.flow);
                          setNote(null);
                        }}
                        className="size-5 shrink-0"
                      />
                      {t(option.label)}
                    </span>
                    <span className="mt-2 block text-ink-soft">{t(option.hint)}</span>
                    {/* How it is paid, set apart: the part owners choose a template by. */}
                    <span className="mt-2 block border-t border-rule pt-2 text-sm">{t(option.pays)}</span>
                  </label>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      {loadError ? (
        <p className="border-l-2 border-accent pl-3 text-sm" role="alert">
          {cloudMessage(loadError, t)}
        </p>
      ) : null}
      {note ? (
        <p className="border-l-2 border-accent pl-3 text-sm" role="status" data-testid="setup-type-note">
          {note}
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

  const save = () =>
    flow.run(async () => {
      if (!name.trim()) {
        flow.setError(t("errGeneric"));
        return;
      }
      await shop.saveShop({ name, nameZh, address, city, phone });
      await flow.leave("continue");
    });

  return (
    <StepFrame step="details" title={t("setupDetailsTitle")} lede={t("setupDetailsLede")} flow={flow} onContinue={() => void save()} form>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="setup-name" label={t("shopDetailsName")} value={name} maxLength={80} onChange={(event) => setName(event.target.value)} required />
        <TextField name="setup-name-zh" label={t("shopDetailsNameZh")} value={nameZh} maxLength={40} onChange={(event) => setNameZh(event.target.value)} />
        <TextField name="setup-address" label={t("shopDetailsAddress")} value={address} maxLength={200} autoComplete="street-address" onChange={(event) => setAddress(event.target.value)} />
        <TextField name="setup-city" label={t("shopDetailsCity")} value={city} maxLength={80} autoComplete="address-level2" onChange={(event) => setCity(event.target.value)} />
        <TextField name="setup-phone" label={t("shopDetailsPhone")} value={phone} maxLength={30} inputMode="tel" autoComplete="tel" onChange={(event) => setPhone(event.target.value)} />
      </div>
    </StepFrame>
  );
}

/** Done: finish (the setup does not open again), then the orders screen. Skipped steps are listed with where to do them. */
function DoneStep({ flow, skipped, onFinish }: { flow: SetupFlow; skipped: SetupStep[]; onFinish: () => void }) {
  const { t } = useI18n();
  return (
    <div className="space-y-6" data-testid="setup-done">
      <div>
        <h2 className="font-display text-3xl leading-tight">{t("setupDoneTitle")}</h2>
        <p className="mt-2 max-w-xl text-lg text-ink-soft">{t("setupDoneLede")}</p>
      </div>
      {skipped.length > 0 ? (
        <div data-testid="setup-later">
          <p className="font-display text-lg">{t("setupDoneLater")}</p>
          <ul className="mt-2 divide-y divide-rule border-y border-rule">
            {skipped.map((step) => (
              <li key={step}>
                <Link href={LATER[step].href} className="flex min-h-12 items-center justify-between gap-3 py-2 text-accent-ink underline">
                  <span>{t(LATER[step].label)}</span>
                  <span aria-hidden>›</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-col-reverse gap-3 border-t border-rule pt-6 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="line" disabled={flow.busy} onClick={() => void flow.run(flow.back)} data-testid="setup-back">
          {t("setupBack")}
        </Button>
        <Button type="button" variant="accent" className="min-h-12 px-8 sm:min-w-48" disabled={flow.busy} onClick={onFinish} data-testid="setup-finish">
          {flow.busy ? t("setupFinishing") : t("setupDoneButton")}
        </Button>
      </div>
    </div>
  );
}
