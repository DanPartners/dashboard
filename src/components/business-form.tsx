"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { lostCall } from "@/lib/ask-again";
import {
  asksWhere,
  BUSINESS_KINDS,
  BUSINESS_PROBLEM_FIELD,
  draftOf,
  inputOf,
  needsTick,
  REGISTERED_IN,
  registers,
  type Business,
  type BusinessDraft,
  type BusinessKind,
  type RegisteredIn,
} from "@/lib/business";
import { isDanError } from "@/lib/errors";
import { useFormProblem } from "@/lib/form-problem";
import { cloudMessage, messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { same } from "@/lib/own-changes";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import { CouldNotLoad } from "./could-not-load";
import { UnsavedBar } from "./leave-guard";
import { Button, SelectField, TextField } from "./ui";

/** Each kind of business: its name, what it is, and what its legal name is. */
const KINDS: Record<BusinessKind, { label: CopyKey; hint: CopyKey; name: CopyKey }> = {
  company: { label: "businessCompany", hint: "businessCompanyHint", name: "businessLegalNameCompany" },
  sole_trader: { label: "businessSoleTrader", hint: "businessSoleTraderHint", name: "businessLegalNameSole" },
  partnership: { label: "businessPartnership", hint: "businessPartnershipHint", name: "businessLegalNamePartners" },
  other: { label: "businessOther", hint: "businessOtherHint", name: "businessLegalNameOther" },
};
const PLACES: Record<RegisteredIn, CopyKey> = { england_and_wales: "businessEnglandWales", scotland: "businessScotland", northern_ireland: "businessNorthernIreland" };

/**
 * Who runs the shop (DAN-312), as it is kept and as it is being typed: the one
 * form of the guided setup and of Settings, Shop. `id` starts the ids of its
 * fields.
 */
export function useBusinessForm(id: string) {
  const { t } = useI18n();
  const shop = useShop();
  const problem = useFormProblem();
  // Undefined while it loads, null until the owner has said.
  const [saved, setSaved] = useState<Business | null | undefined>(undefined);
  const [typed, setTyped] = useState<Partial<BusinessDraft>>({});
  const [allowed, setAllowed] = useState(false);
  // The cloud wants the tick though this page did not ask for it: another device has changed the business meanwhile.
  const [asked, setAsked] = useState(false);
  const [loadFailed, setLoadFailed] = useState<{ lost: object | null } | null>(null);
  const asking = useAskAgain(loadFailed?.lost ?? null);
  const load = useEffectEvent(() => shop.loadBusiness());
  useEffect(() => {
    let stale = false;
    load().then(
      (found) => {
        if (stale) return;
        setSaved(found);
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

  const kept = draftOf(saved ?? null);
  const draft: BusinessDraft = { ...kept, ...typed };
  const dirty = !same(kept, draft);
  const tick = saved !== undefined && draft.kind !== null && (asked || needsTick(saved, draft));

  return {
    id,
    draft,
    dirty,
    tick,
    allowed,
    setAllowed,
    problem,
    ready: saved !== undefined,
    /** What to do where it could not be loaded: null when it was, or is on its way. */
    again: saved === undefined && loadFailed ? asking.again : null,
    type: (patch: Partial<BusinessDraft>) => setTyped((was) => ({ ...was, ...patch })),
    /** Saves what is typed. False when something is wrong, which is then said at its field; a refusal about no field is thrown. */
    async save(): Promise<boolean> {
      const input = inputOf(draft, tick && allowed);
      if (!input) return false;
      if (saved && !dirty) return true;
      if (tick && !allowed) {
        problem.say(t("errBusinessAllowed"), `${id}-${BUSINESS_PROBLEM_FIELD.business_allowed}`);
        return false;
      }
      problem.clear();
      try {
        setSaved(await shop.saveBusiness(input));
      } catch (caught) {
        const code = isDanError(caught) ? caught.code : "";
        const field = BUSINESS_PROBLEM_FIELD[code];
        if (!field) throw caught;
        if (code === "business_allowed") setAsked(true);
        problem.say(messageForError(code, t), `${id}-${field}`);
        return false;
      }
      setTyped({});
      setAllowed(false);
      setAsked(false);
      return true;
    },
  };
}

/**
 * The kind of business, then what a business of that kind fills in: a company
 * where it is registered, something else only once it has a number. What was
 * typed stays when another kind is chosen, and only what the chosen one has
 * is sent.
 */
export function BusinessFields({ form }: { form: ReturnType<typeof useBusinessForm> }) {
  const { t } = useI18n();
  const { id, draft, type, problem } = form;
  if (form.again) return <CouldNotLoad again={form.again} testId={`${id}-load-failed`} />;
  const must = registers(draft.kind) === "must";
  const notAllowed = problem.at(`${id}-allowed`);
  const choose = (kind: BusinessKind) => {
    problem.clear();
    type({ kind });
  };
  return (
    <div className="@container space-y-stack">
      <div role="radiogroup" aria-label={t("businessTitle")} className="grid gap-3 @min-[28rem]:grid-cols-2">
        {BUSINESS_KINDS.map((kind) => {
          const on = draft.kind === kind;
          return (
            <label key={kind} className={`flex cursor-pointer flex-col rounded-tile p-4 transition-[background-color,box-shadow] duration-150 choice-card ${on ? "bg-paper-raised ring-2 ring-ink" : "bg-tint-1 hover:bg-tint-2"}`}>
              <span className="flex items-center gap-3 type-sub leading-tight">
                <input id={`${id}-kind-${kind}`} type="radio" name={`${id}-kind`} value={kind} checked={on} disabled={!form.ready} onChange={() => choose(kind)} className="size-5 shrink-0" />
                {t(KINDS[kind].label)}
              </span>
              {/* Under the kind's name, past the radio. */}
              <span className="mt-1 block pl-8 type-hint text-ink-soft">{t(KINDS[kind].hint)}</span>
            </label>
          );
        })}
      </div>
      {/* New fields for each kind: what one said of itself (an empty number) is not true of the next kind. */}
      {draft.kind ? (
        <div key={draft.kind} className="grid gap-4 @min-[28rem]:grid-cols-2 [&>.wide]:col-span-full">
          <div className="wide">
            <TextField name={`${id}-legal-name`} label={t("businessLegalName")} hint={t(KINDS[draft.kind].name)} value={draft.legalName} error={problem.at(`${id}-legal-name`)} maxLength={300} autoComplete="off" onChange={(event) => type({ legalName: event.target.value })} required />
          </div>
          {registers(draft.kind) === "no" ? null : (
            <TextField name={`${id}-number`} label={t("businessNumber")} hint={t(must ? "businessNumberHint" : "businessNumberOther")} value={draft.companyNumber} error={problem.at(`${id}-number`)} maxLength={20} autoComplete="off" onChange={(event) => type({ companyNumber: event.target.value })} required={must} />
          )}
          {asksWhere(draft) ? (
            <>
              <SelectField name={`${id}-registered-in`} label={t("businessRegisteredIn")} value={draft.registeredIn} error={problem.at(`${id}-registered-in`)} onChange={(event) => type({ registeredIn: event.target.value as RegisteredIn | "" })} required>
                <option value="">{t("chooseOne")}</option>
                {REGISTERED_IN.map((place) => (
                  <option key={place} value={place}>
                    {t(PLACES[place])}
                  </option>
                ))}
              </SelectField>
              <div className="wide">
                <TextField name={`${id}-office`} label={t("businessOffice")} hint={t("businessOfficeHint")} value={draft.registeredOffice} error={problem.at(`${id}-office`)} maxLength={200} autoComplete="off" onChange={(event) => type({ registeredOffice: event.target.value })} required />
              </div>
            </>
          ) : null}
          <div className="wide">
            <TextField name={`${id}-address`} label={t("businessAddress")} hint={t("businessAddressHint")} value={draft.businessAddress} error={problem.at(`${id}-address`)} maxLength={200} autoComplete="off" onChange={(event) => type({ businessAddress: event.target.value })} required />
          </div>
          {/* Not filled in by the browser, which would put the owner's own address there. */}
          <TextField name={`${id}-email`} label={t("businessEmail")} hint={t("businessEmailHint")} value={draft.email} error={problem.at(`${id}-email`)} type="email" maxLength={200} autoComplete="off" onChange={(event) => type({ email: event.target.value })} required />
          <TextField name={`${id}-vat`} label={t("businessVat")} value={draft.vatNumber} error={problem.at(`${id}-vat`)} maxLength={30} autoComplete="off" onChange={(event) => type({ vatNumber: event.target.value })} />
        </div>
      ) : null}
      {form.tick ? (
        <div>
          <label className="flex min-h-control cursor-pointer items-start gap-3">
            <input
              id={`${id}-allowed`}
              type="checkbox"
              className="mt-1 size-5 shrink-0"
              checked={form.allowed}
              onChange={(event) => form.setAllowed(event.target.checked)}
              aria-invalid={notAllowed ? true : undefined}
              aria-describedby={notAllowed ? `${id}-allowed-error` : undefined}
            />
            <span>{t("businessAllowed")}</span>
          </label>
          {notAllowed ? (
            <p id={`${id}-allowed-error`} className="type-hint font-medium text-accent-ink" role="alert">
              {notAllowed}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Settings, Shop: who runs the shop, as the setup asks it. Not there where the cloud is from before it. */
export function BusinessSection() {
  return useShop().snapshot?.ordering.waysReady?.businessNeeded === undefined ? null : <BusinessCard />;
}

function BusinessCard() {
  const { t } = useI18n();
  const form = useBusinessForm("business");
  const { ready, dirty } = form;
  const [state, setState] = useState<{ busy: boolean; message: string | null; failed: boolean }>({ busy: false, message: null, failed: false });
  // Sent here to fill it in (Orders, the end of the setup): the card is on the screen, with its first question in hand.
  useEffect(() => {
    if (!ready || window.location.hash !== "#business") return;
    const card = document.getElementById("business");
    (card?.querySelector<HTMLInputElement>("input:checked") ?? card?.querySelector<HTMLInputElement>("input"))?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "start" });
  }, [ready]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setState({ busy: true, message: null, failed: false });
    try {
      setState({ busy: false, message: (await form.save()) ? t("shopDetailsSaved") : null, failed: false });
    } catch (caught) {
      setState({ busy: false, message: cloudMessage(caught, t), failed: true });
    }
  }

  return (
    <section id="business" aria-labelledby="business-title" className="no-print scroll-mt-20 section-card" data-testid="business-section">
      <h2 id="business-title" className="type-section">
        {t("businessTitle")}
      </h2>
      <p className="mt-1 mb-4 text-ink-soft">{t("businessWhy")}</p>
      <form id="business-form" onSubmit={save} className="space-y-stack">
        <BusinessFields form={form} />
        {form.again ? null : (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="accent" busy={state.busy} why={ready && form.draft.kind === null && t("whyBusinessKind")}>
              {t("businessSave")}
            </Button>
            {/* "Saved." goes as soon as something else is typed. */}
            {state.message && (state.failed || !dirty) ? (
              <p className={`type-hint ${state.failed ? "text-accent-ink" : "text-ink-soft"}`} role={state.failed ? "alert" : "status"} data-testid="business-status">
                {state.message}
              </p>
            ) : null}
          </div>
        )}
      </form>
      <UnsavedBar dirty={dirty} busy={state.busy} form="business-form" />
    </section>
  );
}
