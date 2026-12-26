"use client";

import { MAX_OPTION_CHOICES, MAX_OPTION_GROUPS, MAX_OPTION_NAME, newId } from "@/lib/addons";
import { parsePoundsToPence } from "@/lib/format";
import { ALLERGENS_GROUP, allergensOf, carried, labels, type ConstraintGroup } from "@/lib/constraints";
import { useI18n } from "@/lib/i18n";
import type { OptionGroup, OptionKind } from "@/lib/types";
import { ConstraintPicker } from "./constraint-picker";
import { Button } from "./ui";

/** A choice being edited. A new one has no id until the item is saved; its price change is typed as people write it. */
/** `none`: the owner says this choice has none of the 14 allergens (DAN-211, text 55). */
export type ChoiceRow = { id: string | null; nameEn: string; nameZh: string; price: string; constraints: string[]; none?: boolean };
export type GroupRow = { id: string | null; nameEn: string; nameZh: string; kind: OptionKind; choices: ChoiceRow[] };

const priceText = (pence: number) => (pence === 0 ? "" : `${pence < 0 ? "-" : ""}${(Math.abs(pence) / 100).toFixed(2)}`);

export const toOptionRows = (groups: OptionGroup[]): GroupRow[] =>
  groups.map((group) => ({
    id: group.id,
    nameEn: group.nameEn,
    nameZh: group.nameZh === group.nameEn ? "" : group.nameZh,
    kind: group.kind,
    choices: group.choices.map((choice) => ({
      id: choice.id,
      nameEn: choice.nameEn,
      nameZh: choice.nameZh === choice.nameEn ? "" : choice.nameZh,
      price: priceText(choice.pricePence),
      // Everything it brings, from any of the shop's groups (DAN-69): its allergens too.
      constraints: carried(choice),
      none: choice.noAllergens === true,
    })),
  }));

/** A price change as typed: nothing for no change, "1.50" or "+1.50" to add, "-0.50" to take off. Null when it cannot be read. */
export function parsePriceChange(typed: string): number | null {
  const text = typed.trim();
  if (!text) return 0;
  const minus = text.startsWith("-");
  const size = parsePoundsToPence(text.replace(/^[+-]/, ""));
  return size === null ? null : minus ? -size : size;
}

/**
 * The rows as the server takes them. A new group or choice gets its id from
 * its name here, once, and keeps it: orders name choices by it. Null when a
 * price change cannot be read.
 */
export function fromOptionRows(rows: GroupRow[]): OptionGroup[] | null {
  const groupIds = rows.map((row) => row.id).filter((id): id is string => id !== null);
  const choiceIds = rows.flatMap((row) => row.choices.map((choice) => choice.id)).filter((id): id is string => id !== null);
  const groups: OptionGroup[] = [];
  for (const row of rows) {
    let id = row.id;
    if (!id) {
      id = newId(row.nameEn || row.nameZh, groupIds, "group");
      groupIds.push(id);
    }
    const choices = [];
    for (const choice of row.choices) {
      const pricePence = parsePriceChange(choice.price);
      if (pricePence === null) return null;
      let choiceId = choice.id;
      if (!choiceId) {
        choiceId = newId(choice.nameEn || choice.nameZh, choiceIds, "choice");
        choiceIds.push(choiceId);
      }
      choices.push({ id: choiceId, nameEn: choice.nameEn, nameZh: choice.nameZh, pricePence, allergens: allergensOf(choice.constraints), noAllergens: choice.none === true && allergensOf(choice.constraints).length === 0, constraints: choice.constraints });
    }
    groups.push({ id, nameEn: row.nameEn, nameZh: row.nameZh, kind: row.kind, choices });
  }
  return groups;
}

/**
 * An item's options, inside the item form: groups of choices ("Size",
 * "Extras"), each "choose one" or "choose any". A choice can change the
 * price and can bring allergens of its own, or an entry of any of the shop's
 * groups of constraints.
 */
export function OptionsEditor({ rows, onChange, groups }: { rows: GroupRow[]; onChange: (rows: GroupRow[]) => void; groups: ConstraintGroup[] }) {
  const { t, locale } = useI18n();
  // Only where the shop asks about allergens is a blank choice worth a word.
  const asksAllergens = groups.some((group) => group.id === ALLERGENS_GROUP && group.on !== false);
  const setGroup = (at: number, change: Partial<GroupRow>) => onChange(rows.map((row, index) => (index === at ? { ...row, ...change } : row)));
  const setChoice = (at: number, choiceAt: number, change: Partial<ChoiceRow>) =>
    setGroup(at, { choices: rows[at].choices.map((choice, index) => (index === choiceAt ? { ...choice, ...change } : choice)) });
  const field = "mt-1 field";
  const label = "block type-label text-ink-soft";

  return (
    <fieldset data-testid="options-editor">
      <legend className={label}>{t("optionsTitle")}</legend>
      <p className="mt-1 type-hint text-ink-soft">{t("optionsLede")}</p>
      {rows.map((group, at) => (
        <div key={group.id ?? `new-${at}`} className="mt-3 tile p-4" data-testid="option-group">
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className={label}>{t("optionsGroupName")}</span>
              <input value={group.nameEn} maxLength={MAX_OPTION_NAME} name="option-group-name" className={field} onChange={(event) => setGroup(at, { nameEn: event.target.value })} />
            </label>
            <label>
              <span className={label}>{t("optionsGroupNameZh")}</span>
              <input value={group.nameZh} maxLength={MAX_OPTION_NAME} name="option-group-name-zh" className={`${field} font-zh`} onChange={(event) => setGroup(at, { nameZh: event.target.value })} />
            </label>
            <label className="sm:col-span-2">
              <span className="sr-only">{t("optionsTitle")}</span>
              <select value={group.kind} name="option-group-kind" className={field} onChange={(event) => setGroup(at, { kind: event.target.value === "any" ? "any" : "one" })}>
                <option value="one">{t("chooseOne")}</option>
                <option value="any">{t("chooseAny")}</option>
              </select>
              {group.kind === "one" ? <span className="mt-1 block type-hint text-ink-soft">{t("optionsFirstDefault")}</span> : null}
            </label>
          </div>
          <ul className="mt-3 divide-y divide-rule-faint">
            {group.choices.map((choice, choiceAt) => (
              <li key={choice.id ?? `new-${choiceAt}`} className="py-3" data-testid="option-choice">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem]">
                  <label>
                    <span className={label}>{t("optionsChoiceName")}</span>
                    <input value={choice.nameEn} maxLength={MAX_OPTION_NAME} name="option-choice-name" className={field} onChange={(event) => setChoice(at, choiceAt, { nameEn: event.target.value })} />
                  </label>
                  <label>
                    <span className={label}>{t("optionsChoiceNameZh")}</span>
                    <input value={choice.nameZh} maxLength={MAX_OPTION_NAME} name="option-choice-name-zh" className={`${field} font-zh`} onChange={(event) => setChoice(at, choiceAt, { nameZh: event.target.value })} />
                  </label>
                  <label>
                    <span className={label}>{t("optionsChoicePrice")}</span>
                    <input value={choice.price} inputMode="decimal" placeholder="0.00" name="option-choice-price" className={field} onChange={(event) => setChoice(at, choiceAt, { price: event.target.value })} />
                  </label>
                </div>
                <details className="mt-2">
                  <summary className="min-h-control cursor-pointer py-2 type-hint text-ink-soft">
                    {t("optionsChoiceConstraints")}
                    {choice.constraints.length > 0 ? `: ${labels(choice.constraints, groups, locale).join(", ")}` : ""}
                    {/* A choice left blank does not make the item blank: said here, beside the choice. */}
                    {asksAllergens && allergensOf(choice.constraints).length === 0 ? ` · ${t(choice.none ? "allergensNone" : "allergensChoiceBlank")}` : ""}
                  </summary>
                  <div className="space-y-2">
                    <ConstraintPicker groups={groups} value={choice.constraints} onChange={(constraints) => setChoice(at, choiceAt, { constraints })} legendClass={label} idPrefix="choice-constraints" none={choice.none === true} onNone={(none, constraints) => setChoice(at, choiceAt, { none, constraints })} />
                  </div>
                </details>
                <Button
                  type="button"
                  variant="neutral"
                  aria-label={`${t("optionsRemoveChoice")}: ${choice.nameEn || choice.nameZh}`}
                  onClick={() => setGroup(at, { choices: group.choices.filter((_, index) => index !== choiceAt) })}
                >
                  {t("optionsRemoveChoice")}
                </Button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="neutral"
              why={group.choices.length >= MAX_OPTION_CHOICES && t("whyMost").replace("{n}", String(MAX_OPTION_CHOICES))}
              onClick={() => setGroup(at, { choices: [...group.choices, { id: null, nameEn: "", nameZh: "", price: "", constraints: [] }] })}
              data-testid="option-add-choice"
            >
              {t("optionsAddChoice")}
            </Button>
            <Button type="button" variant="neutral" onClick={() => onChange(rows.filter((_, index) => index !== at))} data-testid="option-remove-group">
              {t("optionsRemoveGroup")}
            </Button>
          </div>
        </div>
      ))}
      <Button
        type="button"
        variant="neutral"
        className="mt-3"
        why={rows.length >= MAX_OPTION_GROUPS && t("whyMost").replace("{n}", String(MAX_OPTION_GROUPS))}
        onClick={() => onChange([...rows, { id: null, nameEn: "", nameZh: "", kind: "one", choices: [{ id: null, nameEn: "", nameZh: "", price: "", constraints: [] }] }])}
        data-testid="option-add-group"
      >
        {t("optionsAddGroup")}
      </Button>
    </fieldset>
  );
}
