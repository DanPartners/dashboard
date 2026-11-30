"use client";

import { useState } from "react";
import { ALLERGENS_GROUP, draftOf, MAX_ENTRIES, MAX_GROUPS, MAX_NAME, MAX_SENTENCE, nameOf, newDraft, problemOf, type AskWhen, type ConstraintGroup, type GroupDraft, type GroupProblem } from "@/lib/constraints";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { useIsOwner, useShop } from "@/lib/shop-context";
import { Button, TextField } from "./ui";

type Note = { text: string; failed: boolean } | null;

const PROBLEM: Record<GroupProblem, CopyKey> = {
  name: "constraintsNeedName",
  entry_name: "constraintsNeedEntryName",
  sentence: "constraintsNeedSentence",
  entries: "constraintsNeedEntries",
  too_many_entries: "constraintsTooManyEntries",
};

/**
 * Settings, Shop, Constraints (owner only, DAN-69): the groups of things a
 * customer reads and confirms before ordering. Allergens are every shop's,
 * with a fixed list: the owner says whether and when they are asked. The
 * owner's own groups (an age limit, the shop's terms) are made here, and
 * items are tagged with their entries on the menu.
 */
export function ConstraintsSection({ readOnly = false }: { readOnly?: boolean }) {
  const shop = useShop();
  const isOwner = useIsOwner();
  const groups = shop.snapshot?.constraints;
  const [note, setNote] = useState<Note>(null);
  if (!isOwner || !groups) return null;
  // Starts again when the groups change (a save, or the owner's change from another tablet).
  return <ConstraintsForm key={JSON.stringify(groups)} groups={groups} readOnly={readOnly} note={note} setNote={setNote} />;
}

function Switch({ on, label, disabled, onChange, testId }: { on: boolean; label: string; disabled: boolean; onChange: (on: boolean) => void; testId: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      className={`relative h-11 w-20 shrink-0 cursor-pointer border transition-colors active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${on ? "border-ink bg-ink" : "border-rule bg-paper-deep"}`}
      onClick={() => onChange(!on)}
    >
      <span className={`absolute top-1 size-8 bg-paper transition-[left] ${on ? "left-[calc(100%-2.25rem)]" : "left-1"}`} aria-hidden />
    </button>
  );
}

function ConstraintsForm({ groups, readOnly, note, setNote }: { groups: ConstraintGroup[]; readOnly: boolean; note: Note; setNote: (note: Note) => void }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const [drafts, setDrafts] = useState<GroupDraft[]>(() => groups.map(draftOf));
  // A new group has no id yet: its place in the list at the time it was added tells it from the others.
  const [keys, setKeys] = useState<string[]>(() => groups.map((group) => group.id));
  const [busy, setBusy] = useState(false);
  const own = drafts.filter((draft) => draft.id !== ALLERGENS_GROUP).length;
  const label = "font-display text-[0.72rem] tracking-[0.18em] text-ink-soft uppercase";
  const field = "mt-1 min-h-11 w-full border border-rule bg-paper-raised px-3";

  const change = (at: number, next: Partial<GroupDraft>) => {
    setNote(null);
    setDrafts((current) => current.map((draft, index) => (index === at ? { ...draft, ...next } : draft)));
  };
  const changeEntry = (at: number, entryAt: number, next: { nameEn?: string; nameZh?: string }) =>
    change(at, { entries: drafts[at].entries.map((entry, index) => (index === entryAt ? { ...entry, ...next } : entry)) });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const wrong = drafts.filter((draft) => draft.id !== ALLERGENS_GROUP).map(problemOf).find((problem) => problem !== null);
    if (wrong) return setNote({ text: t(PROBLEM[wrong]), failed: true });
    setNote(null);
    setBusy(true);
    try {
      await shop.saveConstraintGroups(drafts);
      setNote({ text: t("constraintsSaved"), failed: false });
    } catch (error) {
      setNote({ text: cloudMessage(error, t), failed: true });
    } finally {
      setBusy(false);
    }
  }

  const askPicker = (at: number, draft: GroupDraft) => (
    <label className="block">
      <span className={label}>{t("constraintsAsk")}</span>
      <select value={draft.ask} disabled={readOnly} name="constraint-ask" className={field} onChange={(event) => change(at, { ask: event.target.value as AskWhen })} data-testid="constraint-ask">
        <option value="every_order">{t("constraintsAskEvery")}</option>
        <option value="when_tagged">{t("constraintsAskTagged")}</option>
      </select>
    </label>
  );

  return (
    <section aria-labelledby="constraints-title" className="no-print mt-10 max-w-3xl border-t border-rule pt-8" data-testid="constraints-section">
      <h2 id="constraints-title" className="font-display text-2xl">
        {t("constraintsTitle")}
      </h2>
      <p className="mt-1 mb-4 text-ink-soft">{t("constraintsLede")}</p>
      <form onSubmit={save} className="space-y-6">
        {drafts.map((draft, at) =>
          draft.id === ALLERGENS_GROUP ? (
            <fieldset key={keys[at]} className="min-w-0 border border-rule p-4" data-testid="constraint-group" data-group={ALLERGENS_GROUP}>
              <legend className="px-2 font-display text-lg">{nameOf(draft, locale)}</legend>
              <p className="text-sm text-ink-soft">{t("constraintsLocked")}</p>
              <p className="mt-2 text-sm">{draft.entries.map((entry) => nameOf(entry, locale)).join(" · ")}</p>
              <div className="mt-4 flex items-center justify-between gap-4 border-y border-rule py-3">
                <p className="min-w-0">{t("constraintsOn")}</p>
                <Switch on={draft.on} label={`${nameOf(draft, locale)}: ${t("constraintsOn")}`} disabled={readOnly} onChange={(on) => change(at, { on })} testId="constraint-on" />
              </div>
              <div className="mt-3">{askPicker(at, draft)}</div>
              <p className="mt-3 text-sm text-ink-soft">
                {t("constraintsSentence")}: {locale === "zh-Hant" ? draft.confirmZh : draft.confirmEn}
              </p>
            </fieldset>
          ) : (
            <fieldset key={keys[at]} className="min-w-0 border border-rule p-4" data-testid="constraint-group" data-group={draft.id ?? "new"}>
              <legend className="px-2 font-display text-lg">{nameOf(draft, locale) || t("constraintsNewGroup")}</legend>
              <div className="grid gap-4 md:grid-cols-2">
                <TextField name={`constraint-name-${at}`} label={t("constraintsName")} value={draft.nameEn} maxLength={MAX_NAME} disabled={readOnly} placeholder={t("constraintsNameExample")} onChange={(event) => change(at, { nameEn: event.target.value })} />
                <TextField name={`constraint-name-zh-${at}`} label={t("constraintsNameZh")} value={draft.nameZh} maxLength={MAX_NAME} disabled={readOnly} lang="zh-Hant" onChange={(event) => change(at, { nameZh: event.target.value })} />
              </div>
              <p className={`mt-5 ${label}`}>{t("constraintsEntries")}</p>
              <p className="text-sm text-ink-soft">{t("constraintsEntriesHint")}</p>
              <ul className="mt-2 divide-y divide-rule border-y border-rule">
                {draft.entries.map((entry, entryAt) => (
                  <li key={entry.id ?? `new-${entryAt}`} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end" data-testid="constraint-entry">
                    <label>
                      <span className={label}>{t("constraintsEntry")}</span>
                      <input value={entry.nameEn} maxLength={MAX_NAME} disabled={readOnly} name="constraint-entry" placeholder={t("constraintsEntryExample")} className={field} onChange={(event) => changeEntry(at, entryAt, { nameEn: event.target.value })} />
                    </label>
                    <label>
                      <span className={label}>{t("constraintsEntryZh")}</span>
                      <input value={entry.nameZh} maxLength={MAX_NAME} disabled={readOnly} name="constraint-entry-zh" lang="zh-Hant" className={`${field} font-zh`} onChange={(event) => changeEntry(at, entryAt, { nameZh: event.target.value })} />
                    </label>
                    <button
                      type="button"
                      disabled={readOnly}
                      className="min-h-11 cursor-pointer px-2 text-sm text-ink-soft underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label={`${t("constraintsRemoveEntry")}: ${entry.nameEn || entry.nameZh}`}
                      onClick={() => change(at, { entries: draft.entries.filter((_, index) => index !== entryAt) })}
                    >
                      {t("constraintsRemoveEntry")}
                    </button>
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                variant="line"
                className="mt-3"
                disabled={readOnly || draft.entries.length >= MAX_ENTRIES}
                onClick={() => change(at, { entries: [...draft.entries, { id: null, nameEn: "", nameZh: "" }] })}
                data-testid="constraint-add-entry"
              >
                {t("constraintsAddEntry")}
              </Button>
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <TextField
                  name={`constraint-sentence-${at}`}
                  label={t("constraintsSentence")}
                  value={draft.confirmEn}
                  maxLength={MAX_SENTENCE}
                  disabled={readOnly}
                  placeholder={t("constraintsSentenceExample")}
                  onChange={(event) => change(at, { confirmEn: event.target.value })}
                />
                <TextField name={`constraint-sentence-zh-${at}`} label={t("constraintsSentenceZh")} value={draft.confirmZh} maxLength={MAX_SENTENCE} disabled={readOnly} lang="zh-Hant" onChange={(event) => change(at, { confirmZh: event.target.value })} />
              </div>
              <div className="mt-4">{askPicker(at, draft)}</div>
              <div className="mt-4 flex items-center justify-between gap-4 border-y border-rule py-3">
                <p className="min-w-0">{t("constraintsOn")}</p>
                <Switch on={draft.on} label={`${nameOf(draft, locale)}: ${t("constraintsOn")}`} disabled={readOnly} onChange={(on) => change(at, { on })} testId="constraint-on" />
              </div>
              <button
                type="button"
                disabled={readOnly}
                className="mt-2 min-h-11 cursor-pointer text-sm text-accent-ink underline underline-offset-4 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => {
                  setNote(null);
                  setDrafts((current) => current.filter((_, index) => index !== at));
                  setKeys((current) => current.filter((_, index) => index !== at));
                }}
                data-testid="constraint-remove-group"
              >
                {t("constraintsRemoveGroup")}
              </button>
            </fieldset>
          ),
        )}
        <Button
          type="button"
          variant="line"
          disabled={readOnly || own >= MAX_GROUPS}
          onClick={() => {
            setNote(null);
            setDrafts((current) => [...current, newDraft()]);
            setKeys((current) => [...current, `new-${Date.now()}`]);
          }}
          data-testid="constraint-add-group"
        >
          {t("constraintsAddGroup")}
        </Button>
        <p className="text-sm text-ink-soft">{t("constraintsRemoveNote")}</p>
        <p className="border-l-2 border-accent-ink pl-3 text-sm" data-testid="constraints-self-declared">
          {t("constraintsSelfDeclared")}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="accent" disabled={busy || readOnly} data-testid="constraints-save">
            {t("constraintsSave")}
          </Button>
          {note ? (
            <p className={`text-sm ${note.failed ? "text-accent-ink" : "text-ink-soft"}`} role={note.failed ? "alert" : "status"} data-testid="constraints-status">
              {note.text}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
