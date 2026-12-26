"use client";

import { useEffect, useState } from "react";
import { signedPence } from "@/lib/addons";
import { dayAndClock, formatPence, orderLabel } from "@/lib/format";
import { lostCall } from "@/lib/ask-again";
import { isDanError } from "@/lib/errors";
import { useAskAgain } from "@/lib/use-ask-again";
import { useFormProblem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import { wayOn } from "@/lib/ordering";
import { wayOf } from "@/lib/paying";
import { featureState } from "@/lib/plans";
import {
  codeTerms,
  formValue,
  fromForm,
  getPromoCodeOrders,
  getPromoCodes,
  MAX_CODE,
  offText,
  PROMO_WAY_WORDS,
  savePromoCode,
  setPromoCodePaused,
  stateText,
  toForm,
  type PromoCode,
  type PromoCodeUse,
  type PromoForm,
} from "@/lib/promo-codes";
import { useShop } from "@/lib/shop-context";
import { FULFILMENTS, type Fulfilment } from "@/lib/types";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { CouldNotLoad } from "./could-not-load";
import { LockIcon, ProFeatureCard, usePlan } from "./pro-feature";
import { Button, Dialog, Pill, SelectField, TextField } from "./ui";
import { useVisitor } from "./visitor-view";

/**
 * Promo codes (RK, 10 Dec 2026, DAN-67), on the Menu page under the charges
 * and discounts: the shop's codes, newest first, each with what it takes off,
 * what it asks of an order, how it stands today and how many orders used it.
 * The owner adds a code, changes one, pauses or resumes one, and opens the
 * orders that used it. A code is never deleted. On Dan Basic the section is
 * locked; codes made on Pro are kept and listed. A demo's visitor looks.
 *
 * A card in the Menu page's rail (RK, 20 Dec 2026, DAN-177): it shows the
 * codes as they stand until Edit is pressed. Edit brings out each code's
 * buttons and Add a code; each change saves by itself, and Done turns the
 * card back. Locked, there is no Edit.
 */
export function PromoCodesSection() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const settings = shop.snapshot?.ordering.settings ?? null;
  const state = featureState(usePlan(), "PROMO_CODES");
  const visitor = useVisitor();
  const [codes, setCodes] = useState<PromoCode[] | null>(null);
  const [editing, setEditing] = useState<PromoForm | null>(null);
  const [viewing, setViewing] = useState<PromoCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [changing, setChanging] = useState(false);
  // The codes could not be loaded (DAN-211, text 72): said in the card, and asked again while the call was lost.
  const [loadFailed, setLoadFailed] = useState<{ lost: object | null } | null>(null);
  const asking = useAskAgain(loadFailed?.lost ?? null);

  useEffect(() => {
    if (!cloudUrl || !cloudToken || state === "soon") return;
    let cancelled = false;
    getPromoCodes({ url: cloudUrl, token: cloudToken })
      .then((next) => {
        if (cancelled) return;
        setCodes(next);
        setLoadFailed(null);
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadFailed({ lost: lostCall(error) ? {} : null });
      });
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken, state, asking.turn]);

  // A Pro shop on a cloud from before codes were built: where they will live, as before.
  if (state === "soon") return <ProFeatureCard feature="PROMO_CODES" />;
  if (!cloudUrl || !cloudToken) return null;
  const cloud = { url: cloudUrl, token: cloudToken };
  const locked = state !== "open";
  const edit = changing && !locked;
  // A new code is for the ways the shop takes orders online; all three when it takes none yet.
  const shopWays = settings ? FULFILMENTS.filter((way) => wayOn(settings, wayOf(way))) : [];
  const failed = (error: unknown) =>
    setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined), failed: true });
  const replace = (saved: PromoCode) => setCodes((list) => (list ?? []).some((code) => code.id === saved.id) ? (list ?? []).map((code) => (code.id === saved.id ? saved : code)) : [saved, ...(list ?? [])]);
  const pause = (code: PromoCode) => {
    setBusy(true);
    setMessage(null);
    void setPromoCodePaused(cloud, code.id, !code.paused)
      .then(replace)
      .catch(failed)
      .finally(() => setBusy(false));
  };

  return (
    <section aria-labelledby="promo-codes-title" className="card p-card" data-testid="promo-codes" data-state={state} data-mode={edit ? "edit" : "view"}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="promo-codes-title" className="flex items-center gap-2 type-section">
          {locked ? <LockIcon className="text-ink-soft" /> : null}
          {t("promoTitle")}
          {locked ? <span className="sr-only">{t("proLocked")}</span> : null}
        </h2>
        {locked || edit ? null : (
          <Button
            type="button"
            variant="neutral"
            size="sm"
            className="shrink-0"
            disabled={codes === null}
            aria-label={`${t("menuRailEdit")}: ${t("promoTitle")}`}
            onClick={() => {
              setMessage(null);
              setChanging(true);
            }}
            data-testid="promo-edit"
          >
            {t("menuRailEdit")}
          </Button>
        )}
      </div>
      {/* What a code is: said while changing them, while there are none, and while locked. */}
      {edit || locked || (codes !== null && codes.length === 0) ? <p className="mt-1 type-hint text-ink-soft">{t("promoLede")}</p> : null}
      {!locked && (edit || (codes !== null && codes.length === 0)) ? (
        <p className="mt-1 type-hint text-ink-soft" data-testid="promo-platforms">
          {t("promoPlatforms")}
        </p>
      ) : null}
      {locked ? (
        <p className="mt-3 notice type-hint text-ink-soft" data-testid="promo-codes-locked">
          {t("promoPro")}
        </p>
      ) : null}
      {codes === null ? (
        loadFailed ? <CouldNotLoad className="mt-3" again={asking.again} testId="promo-load-failed" /> : null
      ) : codes.length === 0 ? (
        locked ? null : (
          <p className="mt-3 notice text-ink-soft" data-testid="promo-codes-none">
            {t("promoNone")}
          </p>
        )
      ) : (
        <ul className="mt-1 divide-y divide-rule-faint *:last:pb-0">
          {codes.map((code) => (
            <PromoRow key={code.id} code={code} offPlan={state === "locked"} shopWays={shopWays} actions={edit} busy={busy} onChange={() => setEditing(toForm(code, shopWays))} onPause={() => pause(code)} onOrders={() => setViewing(code)} visitor={visitor} />
          ))}
        </ul>
      )}
      {edit ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="button" variant="neutral" disabled={busy || codes === null} onClick={() => setEditing(toForm(null, shopWays))} data-testid="promo-add">
            {t("promoAdd")}
          </Button>
          <Button
            type="button"
            variant="accent"
            disabled={busy}
            onClick={() => {
              setMessage(null);
              setChanging(false);
            }}
            data-testid="promo-done"
          >
            {t("menuRailDone")}
          </Button>
          {message ? (
            <p className={`type-hint ${message.failed ? "text-accent-ink" : "text-ink-soft"}`} role={message.failed ? "alert" : "status"} data-testid="promo-status">
              {message.text}
            </p>
          ) : null}
        </div>
      ) : null}
      {editing ? (
        <PromoCodeForm
          start={editing}
          onClose={() => setEditing(null)}
          onSave={(input) => savePromoCode(cloud, input)}
          onSaved={(saved) => {
            replace(saved);
            setEditing(null);
            setMessage({ text: t("shopDetailsSaved"), failed: false });
          }}
        />
      ) : null}
      {viewing ? <PromoCodeOrders code={viewing} load={() => getPromoCodeOrders(cloud, viewing.id)} onClose={() => setViewing(null)} /> : null}
    </section>
  );
}

function PromoRow({
  code,
  offPlan,
  actions,
  busy,
  visitor,
  onChange,
  onPause,
  onOrders,
  shopWays,
}: {
  code: PromoCode;
  /** The shop is on Dan Basic, where checkout takes no code: no code reads as working (DAN-211, text 47). */
  offPlan: boolean;
  shopWays: Fulfilment[];
  actions: boolean;
  busy: boolean;
  visitor: boolean;
  onChange: () => void;
  onPause: () => void;
  onOrders: () => void;
}) {
  const { t, locale } = useI18n();
  const terms = codeTerms(code, t, locale, shopWays);
  const live = code.state === "live" && !offPlan;
  return (
    <li className="py-3" data-testid="promo-code" data-code={code.code} data-state={offPlan ? "not_on_plan" : code.state}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-display text-lg tracking-wide" data-testid="promo-code-name">
          {code.code}
        </span>
        <Pill tone={live ? "ok" : "quiet"} data-testid="promo-code-state">
          <Roll variant="fade">{offPlan ? t("promoNotOnBasic") : stateText(code, t, locale)}</Roll>
        </Pill>
      </div>
      <p className="mt-1" data-testid="promo-code-off">
        {t("promoOff").replace("{amount}", offText(code))}
        {terms.length > 0 ? <span className="text-ink-soft"> · {terms.join(" · ")}</span> : null}
      </p>
      <p className="mt-1 type-hint text-ink-soft" data-testid="promo-code-used">
        {t("promoUsed").replace("{n}", String(code.used))}
        {code.usesLeft != null ? ` · ${t("promoLeft").replace("{n}", String(code.usesLeft))}` : ""}
      </p>
      {actions ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="button" variant="neutral" disabled={busy} aria-label={`${t("promoChange")}: ${code.code}`} onClick={onChange} data-testid="promo-change">
            {t("promoChange")}
          </Button>
          <Button type="button" variant="neutral" disabled={busy} aria-label={`${code.paused ? t("promoResume") : t("promoPause")}: ${code.code}`} onClick={onPause} data-testid="promo-pause">
            {code.paused ? t("promoResume") : t("promoPause")}
          </Button>
          {/* The orders that used it are the owner's to see. */}
          {visitor ? null : (
            <Button type="button" variant="neutral" disabled={busy} aria-label={`${t("promoOrders")}: ${code.code}`} onClick={onOrders} data-testid="promo-orders">
              {t("promoOrders")}
            </Button>
          )}
        </div>
      ) : null}
    </li>
  );
}

/** The field each refusal is about (DAN-302). */
const PROMO_FIELD: Partial<Record<string, string>> = {
  promo_code_format: "promo-code",
  promo_code_taken: "promo-code",
  promo_percent: "promo-amount",
  promo_fixed: "promo-amount",
  promo_minimum: "promo-minimum",
  promo_dates: "promo-ends",
  promo_limit: "promo-max-uses",
};

/** Adding a code, or changing one. Checked here by the cloud's rules; the cloud checks again. */
function PromoCodeForm({
  start,
  onClose,
  onSave,
  onSaved,
}: {
  start: PromoForm;
  onClose: () => void;
  onSave: (input: ReturnType<typeof fromForm>) => Promise<PromoCode>;
  onSaved: (saved: PromoCode) => void;
}) {
  const { t } = useI18n();
  const [form, setForm] = useState<PromoForm>(start);
  const [busy, setBusy] = useState(false);
  const trouble = useFormProblem();
  /** The words at the field they are about. Of the two limits, the first is the one to blame unless it is fine. */
  const say = (error: unknown) => {
    const code = isDanError(error) ? error.code : undefined;
    const field = code === "promo_limit" && /^\s*([1-9]\d*)?\s*$/.test(form.maxUses) ? "promo-max-per-customer" : code ? PROMO_FIELD[code] : undefined;
    trouble.say(messageForError(code, t, error instanceof Error ? error.message : undefined), field ?? null);
  };
  const set = (change: Partial<PromoForm>) => {
    trouble.clear();
    setForm((current) => ({ ...current, ...change }));
  };
  const value = formValue(form);
  const save = () => {
    let input: ReturnType<typeof fromForm>;
    try {
      input = fromForm(form);
    } catch (error) {
      say(error);
      return;
    }
    setBusy(true);
    trouble.clear();
    void onSave(input)
      .then(onSaved)
      .catch(say)
      .finally(() => setBusy(false));
  };
  const wrong = (field: string) => ({ error: trouble.at(field), errorTestId: "promo-problem" });
  const label = "block type-label text-ink-soft";
  return (
    <Dialog open title={form.id ? t("promoChangeTitle") : t("promoAddTitle")} onClose={onClose}>
      <form
        className="grid gap-4 sm:grid-cols-2"
        data-testid="promo-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="sm:col-span-2">
          <TextField
            label={t("promoCode")}
            name="promo-code"
            value={form.code}
            hint={t("promoCodeHint")}
            maxLength={MAX_CODE + 4}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            className="font-display uppercase tracking-wide"
            onChange={(event) => set({ code: event.target.value })}
            {...wrong("promo-code")}
          />
        </div>
        <SelectField label={t("addonsKind")} name="promo-kind" value={form.kind} onChange={(event) => set({ kind: event.target.value === "fixed" ? "fixed" : "percent" })}>
          <option value="percent">{t("addonsPercent")}</option>
          <option value="fixed">{t("addonsFixed")}</option>
        </SelectField>
        <TextField
          label={`${t("promoAmountOff")} (${form.kind === "fixed" ? "£" : "%"})`}
          name="promo-amount"
          value={form.amount}
          inputMode="decimal"
          placeholder={form.kind === "fixed" ? "2.00" : "10"}
          onChange={(event) => set({ amount: event.target.value })}
          {...wrong("promo-amount")}
        />
        <div className="sm:col-span-2">
          <TextField label={t("promoMinimum")} name="promo-minimum" value={form.minimum} hint={t("promoMinimumHint")} inputMode="decimal" placeholder="0.00" onChange={(event) => set({ minimum: event.target.value })} {...wrong("promo-minimum")} />
        </div>
        <TextField label={t("promoStarts")} name="promo-starts" type="date" value={form.startsOn} onChange={(event) => set({ startsOn: event.target.value })} />
        <TextField label={t("promoEnds")} name="promo-ends" type="date" value={form.endsOn} onChange={(event) => set({ endsOn: event.target.value })} {...wrong("promo-ends")} />
        <TextField label={t("promoMaxUses")} name="promo-max-uses" value={form.maxUses} inputMode="numeric" onChange={(event) => set({ maxUses: event.target.value })} {...wrong("promo-max-uses")} />
        <TextField label={t("promoMaxPerCustomer")} name="promo-max-per-customer" value={form.maxUsesPerCustomer} inputMode="numeric" onChange={(event) => set({ maxUsesPerCustomer: event.target.value })} />
        <p className="-mt-2 type-hint text-ink-soft sm:col-span-2">{t("promoPerCustomerHint")}</p>
        <fieldset className="sm:col-span-2">
          <legend className={label}>{t("promoWays")}</legend>
          <div className="mt-1 flex flex-wrap gap-x-5">
            {FULFILMENTS.map((way) => (
              <label key={way} className="flex min-h-control items-center gap-2">
                <input
                  type="checkbox"
                  name="promo-way"
                  value={way}
                  checked={form.ways.includes(way)}
                  onChange={(event) => set({ ways: event.target.checked ? [...form.ways, way] : form.ways.filter((each) => each !== way) })}
                />
                {t(PROMO_WAY_WORDS[way])}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="type-hint text-ink-soft sm:col-span-2">{t("promoKept")}</p>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" variant="accent" busy={busy} data-testid="promo-save">
            {t("promoSave")}
          </Button>
          <Button type="button" variant="neutral" disabled={busy} onClick={onClose}>
            {t("cancel")}
          </Button>
          {/* What it takes off, as the list will say it, so a slip of the keys is seen before it is saved. */}
          <span className="font-display text-ink-soft" data-testid="promo-off-shown">
            {value === null || value <= 0 ? "" : t("promoOff").replace("{amount}", offText({ kind: form.kind, value }))}
          </span>
        </div>
        {trouble.rest ? (
          <p className="notice-bad sm:col-span-2" role="alert" data-testid="promo-problem">
            {trouble.rest}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

/** The orders that used a code, newest first: what it took off, what was paid, and who. */
function PromoCodeOrders({ code, load, onClose }: { code: PromoCode; load: () => Promise<PromoCodeUse[]>; onClose: () => void }) {
  const { t, locale } = useI18n();
  const [uses, setUses] = useState<PromoCodeUse[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    load()
      .then((next) => {
        if (!cancelled) setUses(next);
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailed(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined));
      });
    return () => {
      cancelled = true;
    };
    // Loaded once, when the list opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Dialog open title={t("promoOrdersTitle").replace("{code}", code.code)} onClose={onClose}>
      <div data-testid="promo-code-orders">
        <p className="type-hint text-ink-soft">{t("promoOrdersLede")}</p>
        {failed ? (
          <p className="mt-3 notice-bad" role="alert">
            {failed}
          </p>
        ) : uses === null ? null : uses.length === 0 ? (
          <p className="mt-3 notice text-ink-soft" data-testid="promo-code-orders-none">
            {t("promoOrdersNone")}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-rule-faint">
            {uses.map((use) => (
              <li key={use.orderId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3" data-testid="promo-code-order" data-cancelled={use.cancelled ? "true" : "false"}>
                <span className="min-w-0">
                  <span className="font-display">{orderLabel(use.number)}</span>
                  <span className="text-ink-soft">
                    {" "}
                    · {dayAndClock(use.at, locale)}
                    {use.customerName ? ` · ${use.customerName}` : ""} · {t(PROMO_WAY_WORDS[use.fulfilment])}
                  </span>
                  {use.cancelled ? (
                    <Pill className="ml-2" tone="quiet">
                      {t("statusCancelled")}
                    </Pill>
                  ) : null}
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="text-ink-soft">{signedPence(use.amountPence)}</span> · {formatPence(use.totalPence)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4">
          <Button type="button" variant="neutral" onClick={onClose}>
            {t("commonClose")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
