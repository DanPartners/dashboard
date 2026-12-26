"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { askLeave, type Held } from "@/lib/unsaved";
import { rowsOnTop } from "@/lib/own-changes";
import { addonNotes, amountLabel, categoryExtras, checkAddons, MAX_ADDON_NAME, MAX_ADDONS, newId, reachOf, startsTicked, typedAmount, type AddonNote, type AddonReach } from "@/lib/addons";
import { ALLERGENS_GROUP, allergensOf, carried, labels } from "@/lib/constraints";
import { isDanError } from "@/lib/errors";
import { primaryName, secondaryName } from "@/lib/format";
import { messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import type { Addon, Category, MenuItem } from "@/lib/types";
import { ConstraintPicker } from "./constraint-picker";
import { useUnsaved } from "./leave-guard";
import { Button, IconButton, OtherName } from "./ui";

/**
 * What the add-ons being edited are on (DAN-86): the whole bill, one
 * category, or one item. The dashboard calls the first "charges and
 * discounts" and the other two "extras".
 */
export type AddonPlace = { level: "bill" } | { level: "category"; category: Pick<Category, "id"> } | { level: "item"; item: Pick<MenuItem, "id" | "categoryId"> };

/** The id an extra names for this place; null for the bill. */
const idOf = (place: AddonPlace) => (place.level === "category" ? place.category.id : place.level === "item" ? place.item.id : null);

/** Whether an add-on is set up here: an extra on every category is set up in each of them. */
function belongs(addon: Addon, place: AddonPlace): boolean {
  if (addon.level !== place.level) return false;
  if (place.level === "bill") return true;
  if (place.level === "category") return addon.targets.length === 0 || addon.targets.includes(place.category.id);
  return addon.targets.includes(place.item.id);
}

/**
 * A row being edited. A new add-on has no id until it is saved; its amount is
 * typed as people write it. `where` is a category's choice: this category,
 * every category, or the several it already names (set outside this page).
 */
type Row = {
  id: string | null;
  nameEn: string;
  nameZh: string;
  kind: Addon["kind"];
  minus: boolean;
  amount: string;
  auto: boolean;
  required: boolean;
  channels: Addon["channels"];
  where: "this" | "every" | "several";
  targets: string[];
  /** What an extra brings to its item (DAN-310), and whether the owner says that it has none of the 14 allergens. */
  constraints: string[];
  none: boolean;
};

const toRows = (addons: Addon[]): Row[] =>
  addons.map((addon) => ({
    id: addon.id,
    nameEn: addon.nameEn,
    nameZh: addon.nameZh === addon.nameEn ? "" : addon.nameZh,
    kind: addon.kind,
    minus: addon.value < 0,
    // Pounds for a fixed amount, a plain percentage otherwise: 12.5 for 12.5%.
    amount: addon.kind === "fixed" ? (Math.abs(addon.value) / 100).toFixed(2) : String(Number((Math.abs(addon.value) / 100).toFixed(2))),
    auto: addon.auto,
    required: addon.required,
    channels: addon.channels,
    where: addon.targets.length === 0 ? "every" : addon.targets.length === 1 ? "this" : "several",
    targets: addon.targets,
    constraints: carried(addon),
    none: addon.noAllergens === true,
  }));

/** The items or categories a row names once saved. */
function targetsOf(row: Row, place: AddonPlace): string[] {
  const here = idOf(place);
  if (here === null) return [];
  if (place.level === "category") return row.where === "every" ? [] : row.where === "several" ? row.targets : [here];
  // An extra that names other items too keeps them.
  return row.targets.includes(here) ? row.targets : [here];
}

/**
 * The whole list as it would be saved: the rows in place of what was set up
 * here, everything else as it was. One taken off here that also names
 * another item or category stays, for those.
 */
function merged(saved: Addon[], rows: Addon[], place: AddonPlace): Addon[] {
  const here = idOf(place);
  const kept = new Set(rows.map((row) => row.id));
  const out: Addon[] = [];
  let placed = false;
  for (const addon of saved) {
    if (!belongs(addon, place)) {
      out.push(addon);
      continue;
    }
    if (!placed) {
      out.push(...rows);
      placed = true;
    }
    if (!kept.has(addon.id) && here !== null && addon.targets.length > 1) out.push({ ...addon, targets: addon.targets.filter((id) => id !== here) });
  }
  return placed ? out : [...out, ...rows];
}

/** The words for charges and discounts, and for extras. */
const COPY: Record<"bill" | "extras", { none: CopyKey; add: CopyKey; save: CopyKey; fresh: CopyKey; invalid: CopyKey }> = {
  bill: { none: "addonsNone", add: "addonsAdd", save: "addonsSave", fresh: "addonsNew", invalid: "addonsInvalid" },
  extras: { none: "extrasNone", add: "extrasAdd", save: "extrasSave", fresh: "extrasNew", invalid: "extrasInvalid" },
};

/** What a row's amount is in the server's units: pence, or hundredths of a percent. Null when it cannot be read. */
function valueOf(row: Row): number | null {
  const size = typedAmount(row.amount, row.kind).value;
  return size === null ? null : row.minus ? -size : size;
}

/** The kind an amount is: the sign that was typed says so, whatever the box above it says (DAN-211, text 88). */
const kindOf = (row: Row) => typedAmount(row.amount, row.kind).kind;

/** The amount without its sign, once the box "Amount is" has taken the sign over. */
const figuresOf = (amount: string) =>
  amount
    .normalize("NFKC")
    .trim()
    .replace(/^£\s*/, "")
    .replace(/\s*%$/, "");

/** A row that cannot be saved, with the sentence that says which and why. */
class Wrong extends Error {}

const WAY_WORDS: Record<"table" | "collection" | "delivery", CopyKey> = { table: "addonsWayTable", collection: "addonsWayCollection", delivery: "addonsWayDelivery" };
const REACH_WORDS: Record<Exclude<AddonReach, "required">, CopyKey> = { auto: "addonsReachAuto", choice: "addonsReachChoice", local: "addonsReachLocal" };

/** "at a table, collection and delivery" / 「枱邊落單、自取及外送」. */
function listed(words: string[], locale: string): string {
  if (words.length < 2) return words.join("");
  const [last, ...before] = [...words].reverse();
  return locale === "en" ? `${before.reverse().join(", ")} and ${last}` : `${before.reverse().join("、")}及${last}`;
}

/** How a charge is used, in the words of its editor. */
const NOTE_WORDS: Record<AddonNote, CopyKey> = { required: "addonsNoteRequired", auto: "addonsAuto", online: "addonsOnline", local: "addonsLocal" };

/**
 * The Menu page's charges and discounts: named amounts on the whole bill,
 * plus or minus, fixed or a percentage. A card in the page's rail (RK,
 * 20 Dec 2026, DAN-177): it shows what is set, each with its amount and how
 * it is used, until Edit is pressed; Edit turns it into the editor, and Save
 * or Cancel turns it back.
 */
export function AddonsSection() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const saved = (shop.snapshot?.addons ?? []).filter((addon) => belongs(addon, BILL));
  const [editing, setEditing] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  return (
    <section aria-labelledby="addons-title" className="card p-card" data-testid="addons-section" data-mode={editing ? "edit" : "view"}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="addons-title" className="type-section">
          {t("addonsTitle")}
        </h2>
        {editing ? null : (
          <Button
            type="button"
            variant="neutral"
            size="sm"
            className="shrink-0"
            aria-label={`${t("menuRailEdit")}: ${t("addonsTitle")}`}
            onClick={() => {
              setJustSaved(false);
              setEditing(true);
            }}
            data-testid="addons-edit"
          >
            {t("menuRailEdit")}
          </Button>
        )}
      </div>
      {editing ? (
        <>
          <p className="mt-1 mb-4 type-hint text-ink-soft">{t("addonsLede")}</p>
          <AddonsEditor
            place={BILL}
            onSaved={() => {
              setEditing(false);
              setJustSaved(true);
            }}
            onCancel={() => setEditing(false)}
          />
        </>
      ) : saved.length === 0 ? (
        <>
          <p className="mt-1 type-hint text-ink-soft">{t("addonsLede")}</p>
          <p className="mt-3 notice text-ink-soft" data-testid="addons-none">
            {t("addonsNone")}
          </p>
        </>
      ) : (
        <ul className="mt-1 divide-y divide-rule-faint *:last:pb-0">
          {saved.map((addon) => {
            const other = secondaryName(addon.nameEn, addon.nameZh, locale);
            const notes = addonNotes(addon);
            return (
              <li key={addon.id} className="py-2.5" data-testid="addon-line" data-addon={addon.id}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0" data-testid="addon-line-name">
                    {primaryName(addon.nameEn, addon.nameZh, locale)}
                    <OtherName>{other}</OtherName>
                  </span>
                  <span className="shrink-0 font-display" data-testid="addon-line-amount">
                    {amountLabel(addon)}
                  </span>
                </div>
                {notes.length > 0 ? (
                  <p className="type-hint text-ink-soft" data-testid="addon-line-notes">
                    {notes.map((note) => t(NOTE_WORDS[note])).join(" · ")}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {!editing && justSaved ? (
        <p className="mt-3 type-hint text-ink-soft" role="status" data-testid="addons-status">
          {t("shopDetailsSaved")}
        </p>
      ) : null}
    </section>
  );
}

const BILL: AddonPlace = { level: "bill" };

/** An item's own extras, with what it gets from its category shown under them. */
export function ItemExtras({ item, held }: { item: Pick<MenuItem, "id" | "categoryId">; held?: React.RefObject<Held> }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const inherited = categoryExtras(shop.snapshot?.addons ?? [], item.categoryId);
  return (
    <section data-testid="item-extras">
      <p className="mb-4 text-ink-soft">{t("extrasItemLede")}</p>
      <div className="section-card">
        <AddonsEditor place={{ level: "item", item }} held={held} />
      </div>
      {inherited.length > 0 ? (
        <div className="mt-section" data-testid="extras-from-category">
          <h3 className="type-sub">{t("extrasFromCategory")}</h3>
          <p className="mt-1 type-hint text-ink-soft">{t("extrasFromCategoryHint")}</p>
          <ul className="mt-2 list-card">
            {inherited.map((addon) => (
              <li key={addon.id} className="flex min-h-control items-center justify-between gap-3 py-2" data-testid="extra-inherited" data-addon={addon.id}>
                <span>{primaryName(addon.nameEn, addon.nameZh, locale)}</span>
                <span className="font-display text-ink-soft">{amountLabel(addon)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** The extras a category gives every item in it. */
export function CategoryExtras({ category, held }: { category: Pick<Category, "id">; held?: React.RefObject<Held> }) {
  const { t } = useI18n();
  return (
    <div className="mt-3 tile p-4" data-testid="category-extras">
      <p className="mb-3 type-hint text-ink-soft">{t("extrasCategoryLede")}</p>
      <AddonsEditor place={{ level: "category", category }} held={held} />
    </div>
  );
}

/**
 * The add-ons set up in one place: the bill, a category or an item. For
 * each: its name, its amount, whether it is ticked by default, whether it is
 * required, and where it is used. Saving sends the shop's whole list, with
 * everything set up elsewhere as it was. The Menu page's card (DAN-177)
 * passes `onSaved` and `onCancel`: a save hands back to the card, and Cancel
 * drops what was typed. Its fields sit two to a row where there is room for
 * them (in a dialog), one under another where there is not (in the rail).
 */
function AddonsEditor({ place, onSaved, onCancel, held }: { place: AddonPlace; onSaved?: () => void; onCancel?: () => void; held?: React.RefObject<Held> }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const all = shop.snapshot?.addons ?? [];
  const saved = all.filter((addon) => belongs(addon, place));
  const copy = COPY[place.level === "bill" ? "bill" : "extras"];
  const [draft, setDraft] = useState<Row[] | null>(null);
  // The list as it stood at the first touch (DAN-211, text 35): Save puts only the rows added, changed, moved or removed since then on top of the list as the shop has it now.
  const [began, setBegan] = useState<Addon[] | null>(null);
  const rows = draft ?? toRows(saved);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const notes = useId();
  const groups = shop.snapshot?.constraints ?? [];
  // Only where the shop asks about allergens is an extra left blank worth a word.
  const asksAllergens = groups.some((group) => group.id === ALLERGENS_GROUP && group.on !== false);
  // The line under the boxes names only the ways to order that the shop has.
  const ordering = shop.snapshot?.ordering.settings;
  const ways = listed(
    (["table", "collection", "delivery"] as const).filter((way) => !ordering || ordering[way]).map((way) => t(WAY_WORDS[way])),
    locale,
  );

  const edit = (change: (rows: Row[]) => Row[]) => {
    setMessage(null);
    if (draft === null) setBegan(saved);
    setDraft(change(rows.map((row) => ({ ...row }))));
  };
  const set = (index: number, change: Partial<Row>) => edit((list) => list.map((entry, at) => (at === index ? { ...entry, ...change } : entry)));
  const failed = (error: unknown) =>
    setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined), failed: true });

  /** Saves what is typed; false when it is refused, with the reason shown. */
  const saveNow = async (): Promise<boolean> => {
    setMessage(null);
    let next: Addon[];
    try {
      // A new add-on gets its id from its name here, once, and keeps it: orders name add-ons by it.
      const taken = [...all.map((addon) => addon.id), ...rows.map((row) => row.id).filter((id): id is string => id !== null)];
      const asAddon = (row: Row): Addon => {
        // The message names the row that is wrong (DAN-211, text 88).
        const called = primaryName(row.nameEn.trim(), row.nameZh.trim(), locale);
        if (!called) throw new Wrong(t("addonsNoName"));
        const value = valueOf(row);
        if (value === null) throw new Wrong(t("addonsAmountOf").replace("{name}", called));
        let id = row.id;
        if (!id) {
          id = newId(row.nameEn || row.nameZh, taken, "addon");
          taken.push(id);
        }
        return {
          id,
          nameEn: row.nameEn,
          nameZh: row.nameZh,
          scope: place.level === "bill" ? "bill" : "item",
          level: place.level,
          targets: targetsOf(row, place),
          kind: kindOf(row),
          value,
          auto: row.auto,
          required: row.required,
          channels: row.channels,
          constraints: row.constraints,
          noAllergens: row.none && allergensOf(row.constraints).length === 0,
        };
      };
      const typed = rows.map(asAddon);
      // Both sides through the same rows, so a row nobody touched reads as unchanged.
      const mine = began ? rowsOnTop(toRows(saved).map(asAddon), toRows(began).map(asAddon), typed) : typed;
      next = checkAddons(merged(all, mine, place));
    } catch (error) {
      if (isDanError(error)) failed(error);
      else setMessage({ text: error instanceof Wrong ? error.message : t(copy.invalid), failed: true });
      return false;
    }
    setBusy(true);
    try {
      await shop.saveAddons(next);
      setDraft(null);
      setBegan(null);
      return true;
    } catch (error) {
      failed(error);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    void saveNow().then((taken) => {
      if (!taken) return;
      if (onSaved) onSaved();
      else setMessage({ text: t("shopDetailsSaved"), failed: false });
    });
  // What is typed here is asked about before it is left (DAN-211, text 25), and the form this editor stands in saves it with its own Save.
  const unsaved = draft !== null;
  useUnsaved(unsaved);
  const saveLatest = useRef(saveNow);
  useEffect(() => {
    saveLatest.current = saveNow;
  });
  useEffect(() => {
    const list = held?.current;
    if (!unsaved || !list) return;
    list.set(notes, () => saveLatest.current());
    return () => {
      list.delete(notes);
    };
  }, [unsaved, held, notes]);

  const field = "mt-1 field disabled:opacity-70";
  const label = "block type-label text-ink-soft";

  return (
    <div className="@container" data-testid="addons-editor" data-level={place.level}>
      {/* Above the charges' names: a surcharge for a way to pay is against the law, whatever it is called (DAN-288). */}
      {place.level === "bill" && rows.some((row) => !row.minus) ? (
        <p className="mb-4 type-hint text-ink-soft" data-testid="addons-no-surcharge">
          {t("addonsNoSurcharge")}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="notice text-ink-soft" data-testid="addons-none">
          {t(copy.none)}
        </p>
      ) : (
        <ul className="divide-y divide-rule-faint *:first:pt-0">
          {rows.map((row, index) => {
            const name = row.nameEn || row.nameZh || t(copy.fresh);
            const value = valueOf(row);
            const reach = reachOf(row);
            // Adds money and can be refused: the customer ticks it, never Dan (DAN-288).
            const paidChoice = !row.minus && !row.required;
            return (
              <li key={row.id ?? `new-${index}`} className="py-4" data-testid="addon-row" data-addon={row.id ?? ""}>
                <fieldset className="grid gap-3 @md:grid-cols-2">
                  <legend className="sr-only">{name}</legend>
                  <label>
                    <span className={label}>{t("menuCategoryName")}</span>
                    <input value={row.nameEn} maxLength={MAX_ADDON_NAME} className={field} name="addon-name" onChange={(event) => set(index, { nameEn: event.target.value })} />
                  </label>
                  <label>
                    <span className={label}>{t("menuCategoryNameZh")}</span>
                    <input value={row.nameZh} maxLength={MAX_ADDON_NAME} className={`${field} font-zh`} name="addon-name-zh" onChange={(event) => set(index, { nameZh: event.target.value })} />
                  </label>
                  {place.level === "category" ? (
                    <label className="@md:col-span-2">
                      <span className={label}>{t("extrasWhere")}</span>
                      <select
                        value={row.where}
                        className={field}
                        name="addon-where"
                        onChange={(event) => set(index, { where: event.target.value === "every" ? "every" : event.target.value === "several" ? "several" : "this" })}
                      >
                        <option value="this">{t("extrasWhereThis")}</option>
                        <option value="every">{t("extrasWhereEvery")}</option>
                        {/* More than one category, set outside this page: kept as it is unless changed. */}
                        {row.targets.length > 1 ? <option value="several">{t("extrasWhereSeveral")}</option> : null}
                      </select>
                    </label>
                  ) : null}
                  <label>
                    <span className={label}>{t("addonsDirection")}</span>
                    <select value={row.minus ? "minus" : "plus"} className={field} name="addon-direction" onChange={(event) => set(index, { minus: event.target.value === "minus" })}>
                      <option value="plus">{t("addonsPlus")}</option>
                      <option value="minus">{t("addonsMinus")}</option>
                    </select>
                  </label>
                  <label>
                    <span className={label}>{t("addonsKind")}</span>
                    <select value={row.kind} className={field} name="addon-kind" onChange={(event) => set(index, { kind: event.target.value === "percent" ? "percent" : "fixed" })}>
                      <option value="fixed">{t("addonsFixed")}</option>
                      <option value="percent">{t("addonsPercent")}</option>
                    </select>
                  </label>
                  <label>
                    <span className={label}>
                      {t("addonsAmount")} ({row.kind === "fixed" ? "£" : "%"})
                    </span>
                    <input value={row.amount} inputMode="decimal" placeholder={row.kind === "fixed" ? "0.00" : "10"} className={field}
                      name="addon-amount"
                      onChange={(event) => set(index, { amount: event.target.value })}
                      // A sign typed with the amount turns "Amount is" to its kind as soon as the box is left, where the owner sees it (DAN-211, text 88).
                      onBlur={() => {
                        const typed = typedAmount(row.amount, row.kind);
                        if (typed.signed) set(index, { kind: typed.kind, amount: figuresOf(row.amount) });
                      }}
                    />
                  </label>
                  <label>
                    <span className={label}>{t("addonsChannels")}</span>
                    <select
                      value={row.channels}
                      className={field}
                      name="addon-channels"
                      onChange={(event) => set(index, { channels: event.target.value === "online" ? "online" : event.target.value === "local" ? "local" : "both" })}
                    >
                      <option value="both">{t("addonsBoth")}</option>
                      <option value="online">{t("addonsOnline")}</option>
                      <option value="local">{t("addonsLocal")}</option>
                    </select>
                  </label>
                  <div className="@md:col-span-2">
                    {/* Required is always on, so it is ticked by default too: the first box follows the second. */}
                    <label className="flex min-h-control items-center gap-2">
                      <input
                        type="checkbox"
                        name="addon-auto"
                        checked={startsTicked({ value: row.minus ? -1 : 1, auto: row.auto, required: row.required })}
                        disabled={row.required || !row.minus}
                        aria-describedby={paidChoice ? `${notes}-${index}` : undefined}
                        onChange={(event) => set(index, { auto: event.target.checked })}
                      />
                      {t("addonsAuto")}
                    </label>
                    {paidChoice ? (
                      <p id={`${notes}-${index}`} className="mb-3 type-hint text-ink-soft" data-testid="addon-unticked">
                        {t("addonsPaidUnticked")}
                      </p>
                    ) : null}
                    <label className="flex min-h-control items-center gap-2">
                      <input type="checkbox" name="addon-required" checked={row.required} onChange={(event) => set(index, { required: event.target.checked, auto: row.auto || event.target.checked })} />
                      {t("addonsRequired")}
                    </label>
                    {/* Who will meet it, before it is saved: it follows the boxes at once (DAN-211, text 88). Only for the bill's own. */}
                    {place.level === "bill" ? (
                      <p className="mt-1 type-hint text-ink-soft" role="status" data-testid="addon-reach" data-reach={reach}>
                        {reach === "required" ? t(row.minus ? "addonsReachRequiredMinus" : "addonsReachRequired").replace("{ways}", ways) : t(REACH_WORDS[reach])}
                      </p>
                    ) : null}
                  </div>
                  {/* What it adds to its item, as an option's choice says it (DAN-310). Money off, and a charge on the whole bill, bring nothing. */}
                  {place.level === "bill" || row.minus ? null : (
                    <details className="@md:col-span-2" data-testid="extra-brings">
                      <summary className="min-h-control cursor-pointer py-2 type-hint text-ink-soft">
                        {t("extraBrings")}
                        {row.constraints.length > 0 ? `: ${labels(row.constraints, groups, locale).join(", ")}` : ""}
                        {asksAllergens && allergensOf(row.constraints).length === 0 ? ` · ${t(row.none ? "allergensNone" : "allergensChoiceBlank")}` : ""}
                      </summary>
                      <div className="space-y-2">
                        <ConstraintPicker
                          groups={groups}
                          value={row.constraints}
                          onChange={(constraints) => set(index, { constraints })}
                          legendClass={label}
                          idPrefix="extra-constraints"
                          none={row.none}
                          onNone={(none, constraints) => set(index, { none, constraints })}
                        />
                      </div>
                    </details>
                  )}
                </fieldset>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <IconButton
                    label={`${t("menuCategoryUp")}: ${name}`}
                    disabled={busy}
                    why={index === 0 && t("whyFirst")}
                    onClick={() =>
                      edit((list) => {
                        [list[index - 1], list[index]] = [list[index], list[index - 1]];
                        return list;
                      })
                    }
                  >
                    <ArrowUp className="size-5" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={`${t("menuCategoryDown")}: ${name}`}
                    disabled={busy}
                    why={index === rows.length - 1 && t("whyLast")}
                    onClick={() =>
                      edit((list) => {
                        [list[index + 1], list[index]] = [list[index], list[index + 1]];
                        return list;
                      })
                    }
                  >
                    <ArrowDown className="size-5" aria-hidden />
                  </IconButton>
                  <Button type="button" variant="neutral" disabled={busy} aria-label={`${t("menuCategoryRemove")}: ${name}`} onClick={() => edit((list) => list.filter((_, at) => at !== index))}>
                    {t("menuCategoryRemove")}
                  </Button>
                  {/* The amount as an order will show it, so a slip of the keys is seen before it is saved. */}
                  <span className="font-display text-ink-soft" data-testid="addon-amount-shown">
                    {value === null ? "" : amountLabel({ kind: kindOf(row), value })}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 type-hint text-ink-soft">{t("addonsKept")}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="neutral"
          disabled={busy}
          why={all.length - saved.length + rows.length >= MAX_ADDONS && t("whyMost").replace("{n}", String(MAX_ADDONS))}
          onClick={() => edit((list) => [...list, { id: null, nameEn: "", nameZh: "", kind: "fixed", minus: false, amount: "", auto: false, required: false, channels: "both", where: "this", targets: [], constraints: [], none: false }])}
          data-testid="addons-add"
        >
          {t(copy.add)}
        </Button>
        <Button type="button" variant="accent" busy={busy} why={draft === null && t("whyNoChange")} onClick={save} data-testid="addons-save">
          {t(copy.save)}
        </Button>
        {onCancel ? (
          <Button
            type="button"
            variant="neutral"
            disabled={busy}
            onClick={() =>
              void askLeave(unsaved).then((yes) => {
                if (yes) onCancel();
              })
            }
            data-testid="addons-cancel"
          >
            {t("cancel")}
          </Button>
        ) : null}
        {draft !== null && !message ? <span className="type-hint text-ink-soft">{t("changesUnsaved")}</span> : null}
        {message ? (
          <p className={`type-hint ${message.failed ? "text-accent-ink" : "text-ink-soft"}`} role={message.failed ? "alert" : "status"} data-testid="addons-status">
            {message.text}
          </p>
        ) : null}
      </div>
    </div>
  );
}
