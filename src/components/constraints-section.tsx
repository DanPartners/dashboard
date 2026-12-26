"use client";

import { useState } from "react";
import { AGE_GROUP, ALLERGENS_GROUP, draftOf, isFixed, isOwn, MAX_ENTRIES, MAX_GROUPS, MAX_NAME, MAX_SENTENCE, nameOf, newDraft, problemOf, type AskWhen, type ConstraintGroup, type GroupDraft, type GroupProblem } from "@/lib/constraints";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { kindOf } from "@/lib/flows";
import { sellsFood } from "@/lib/shop-capabilities";
import { useShop } from "@/lib/shop-context";
import { Button, Switch, TextField } from "./ui";

type Note = { text: string; failed: boolean } | null;

const PROBLEM: Record<GroupProblem, CopyKey> = {
  name: "constraintsNeedName",
  entry_name: "constraintsNeedEntryName",
  sentence: "constraintsNeedSentence",
  entries: "constraintsNeedEntries",
  too_many_entries: "constraintsTooManyEntries",
};

/**
 * Settings, Shop, Constraints (DAN-69): the groups of things a
 * customer reads and confirms before ordering. Allergens are every shop's,
 * with a fixed list. A shop that sells food or drink asks about them on every
 * order, and the page says so in place of a switch (DAN-309); in a shop of
 * goods the owner says whether and when. Any other group the cloud has fixed
 * is shown with nothing to change. The owner's own groups (the shop's terms)
 * are made here, and items are tagged with their entries on the menu.
 */
export function ConstraintsSection() {
  const shop = useShop();
  const groups = shop.snapshot?.constraints;
  const [note, setNote] = useState<Note>(null);
  if (!groups) return null;
  // Starts again when the groups change (a save, or the owner's change from another tablet).
  return <ConstraintsForm key={JSON.stringify(groups)} groups={groups} note={note} setNote={setNote} />;
}

function GroupSwitch({ on, label, onChange, testId }: { on: boolean; label: string; onChange: (on: boolean) => void; testId: string }) {
  return <Switch on={on} aria-label={label} data-testid={testId} onClick={() => onChange(!on)} />;
}

function ConstraintsForm({ groups, note, setNote }: { groups: ConstraintGroup[]; note: Note; setNote: (note: Note) => void }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const [drafts, setDrafts] = useState<GroupDraft[]>(() => groups.map(draftOf));
  // A new group has no id yet: its place in the list at the time it was added tells it from the others.
  const [keys, setKeys] = useState<string[]>(() => groups.map((group) => group.id));
  const [busy, setBusy] = useState(false);
  const own = drafts.filter(isOwn).length;
  const ordering = shop.snapshot?.ordering;
  // Why every order is asked about allergens: the kind of shop, or in a shop of goods what it sells.
  const always: CopyKey = sellsFood(kindOf(ordering?.shopType, ordering?.settings ?? { table: false })) ? "constraintsAlways" : "constraintsAlwaysGoods";
  const label = "type-label text-ink-soft";
  const field = "mt-1 field";

  const change = (at: number, next: Partial<GroupDraft>) => {
    setNote(null);
    setDrafts((current) => current.map((draft, index) => (index === at ? { ...draft, ...next } : draft)));
  };
  const changeEntry = (at: number, entryAt: number, next: { nameEn?: string; nameZh?: string }) =>
    change(at, { entries: drafts[at].entries.map((entry, index) => (index === entryAt ? { ...entry, ...next } : entry)) });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const wrong = drafts.filter(isOwn).map(problemOf).find((problem) => problem !== null);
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
      <select value={draft.ask} name="constraint-ask" className={field} onChange={(event) => change(at, { ask: event.target.value as AskWhen })} data-testid="constraint-ask">
        <option value="every_order">{t("constraintsAskEvery")}</option>
        <option value="when_tagged">{t("constraintsAskTagged")}</option>
      </select>
    </label>
  );

  return (
    <section aria-labelledby="constraints-title" className="no-print section-card" data-testid="constraints-section">
      <h2 id="constraints-title" className="type-section">
        {t("constraintsTitle")}
      </h2>
      <p className="mt-1 mb-4 text-ink-soft">{t("constraintsLede")}</p>
      <form onSubmit={save} className="space-y-6">
        {drafts.map((draft, at) =>
          !isOwn(draft) ? (
            <fieldset key={keys[at]} className="min-w-0 tile p-4 sm:p-5" data-testid="constraint-group" data-group={draft.id}>
              {/* Floated, so the tile starts above its name and not half way down it, as a legend's box does. */}
              <legend className="float-left w-full type-sub">{nameOf(draft, locale)}</legend>
              <p className="clear-both pt-1 type-hint text-ink-soft">{t(draft.id === ALLERGENS_GROUP ? "constraintsLocked" : "constraintsFixed")}</p>
              {draft.id === ALLERGENS_GROUP && isFixed(draft) ? (
                <p className="mt-2 type-hint text-ink-soft" data-testid="constraints-always">
                  {t(always)}
                </p>
              ) : null}
              {draft.id === AGE_GROUP ? <p className="mt-2 type-hint text-ink-soft">{t("constraintsAgeCheck")}</p> : null}
              <p className="mt-2 type-hint">{draft.entries.map((entry) => nameOf(entry, locale)).join(" · ")}</p>
              {isFixed(draft) ? null : (
                <>
                  <div className="mt-4 flex items-center justify-between gap-4">
                    <p className="min-w-0">{t("constraintsOn")}</p>
                    <GroupSwitch on={draft.on} label={`${nameOf(draft, locale)}: ${t("constraintsOn")}`} onChange={(on) => change(at, { on })} testId="constraint-on" />
                  </div>
                  <div className="mt-3">{askPicker(at, draft)}</div>
                </>
              )}
              <p className="mt-3 type-hint text-ink-soft">
                {t("constraintsSentence")}: {locale === "zh-Hant" ? draft.confirmZh : draft.confirmEn}
              </p>
            </fieldset>
          ) : (
            <fieldset key={keys[at]} className="min-w-0 tile p-4 sm:p-5" data-testid="constraint-group" data-group={draft.id ?? "new"}>
              <legend className="float-left w-full type-sub">{nameOf(draft, locale) || t("constraintsNewGroup")}</legend>
              <div className="clear-both grid gap-4 pt-3 md:grid-cols-2">
                <TextField name={`constraint-name-${at}`} label={t("constraintsName")} value={draft.nameEn} maxLength={MAX_NAME} placeholder={t("constraintsNameExample")} onChange={(event) => change(at, { nameEn: event.target.value })} />
                <TextField name={`constraint-name-zh-${at}`} label={t("constraintsNameZh")} value={draft.nameZh} maxLength={MAX_NAME} lang="zh-Hant" onChange={(event) => change(at, { nameZh: event.target.value })} />
              </div>
              <p className={`mt-5 ${label}`}>{t("constraintsEntries")}</p>
              <p className="type-hint text-ink-soft">{t("constraintsEntriesHint")}</p>
              <ul className="mt-2 divide-y divide-rule-faint">
                {draft.entries.map((entry, entryAt) => (
                  <li key={entry.id ?? `new-${entryAt}`} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end" data-testid="constraint-entry">
                    <label>
                      <span className={label}>{t("constraintsEntry")}</span>
                      <input value={entry.nameEn} maxLength={MAX_NAME} name="constraint-entry" placeholder={t("constraintsEntryExample")} className={field} onChange={(event) => changeEntry(at, entryAt, { nameEn: event.target.value })} />
                    </label>
                    <label>
                      <span className={label}>{t("constraintsEntryZh")}</span>
                      <input value={entry.nameZh} maxLength={MAX_NAME} name="constraint-entry-zh" lang="zh-Hant" className={`${field} font-zh`} onChange={(event) => changeEntry(at, entryAt, { nameZh: event.target.value })} />
                    </label>
                    <Button
                      type="button"
                      variant="neutral"
                      size="sm"
                      aria-label={`${t("constraintsRemoveEntry")}: ${entry.nameEn || entry.nameZh}`}
                      onClick={() => change(at, { entries: draft.entries.filter((_, index) => index !== entryAt) })}
                    >
                      {t("constraintsRemoveEntry")}
                    </Button>
                  </li>
                ))}
              </ul>
              <Button
                type="button"
                variant="neutral"
                className="mt-3"
                why={draft.entries.length >= MAX_ENTRIES && t("whyMost").replace("{n}", String(MAX_ENTRIES))}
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
                  placeholder={t("constraintsSentenceExample")}
                  onChange={(event) => change(at, { confirmEn: event.target.value })}
                />
                <TextField name={`constraint-sentence-zh-${at}`} label={t("constraintsSentenceZh")} value={draft.confirmZh} maxLength={MAX_SENTENCE} lang="zh-Hant" onChange={(event) => change(at, { confirmZh: event.target.value })} />
              </div>
              <div className="mt-4">{askPicker(at, draft)}</div>
              <div className="mt-4 flex items-center justify-between gap-4">
                <p className="min-w-0">{t("constraintsOn")}</p>
                <GroupSwitch on={draft.on} label={`${nameOf(draft, locale)}: ${t("constraintsOn")}`} onChange={(on) => change(at, { on })} testId="constraint-on" />
              </div>
              <Button
                type="button"
                variant="neutral"
                className="mt-2"
                onClick={() => {
                  setNote(null);
                  setDrafts((current) => current.filter((_, index) => index !== at));
                  setKeys((current) => current.filter((_, index) => index !== at));
                }}
                data-testid="constraint-remove-group"
              >
                {t("constraintsRemoveGroup")}
              </Button>
            </fieldset>
          ),
        )}
        <Button
          type="button"
          variant="neutral"
          why={own >= MAX_GROUPS && t("whyMost").replace("{n}", String(MAX_GROUPS))}
          onClick={() => {
            setNote(null);
            setDrafts((current) => [...current, newDraft()]);
            setKeys((current) => [...current, `new-${Date.now()}`]);
          }}
          data-testid="constraint-add-group"
        >
          {t("constraintsAddGroup")}
        </Button>
        <p className="type-hint text-ink-soft">{t("constraintsRemoveNote")}</p>
        <p className="notice type-hint" data-testid="constraints-self-declared">
          {t("constraintsSelfDeclared")}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="accent" busy={busy} data-testid="constraints-save">
            {t("constraintsSave")}
          </Button>
          {note ? (
            <p className={`type-hint ${note.failed ? "text-accent-ink" : "text-ink-soft"}`} role={note.failed ? "alert" : "status"} data-testid="constraints-status">
              {note.text}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
