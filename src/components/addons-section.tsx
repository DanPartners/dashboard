"use client";

import { useState } from "react";
import { amountLabel, categoryExtras, checkAddons, MAX_ADDON_NAME, MAX_ADDONS, newId } from "@/lib/addons";
import { isDanError } from "@/lib/errors";
import { parsePoundsToPence, primaryName } from "@/lib/format";
import { messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { useIsOwner, useShop } from "@/lib/shop-context";
import type { Addon, Category, MenuItem } from "@/lib/types";
import { Button, IconButton } from "./ui";
import { useSettingsReadOnly } from "./settings-view";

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
const COPY: Record<"bill" | "extras", { none: CopyKey; add: CopyKey; save: CopyKey; fresh: CopyKey; ownerOnly: CopyKey; invalid: CopyKey }> = {
  bill: { none: "addonsNone", add: "addonsAdd", save: "addonsSave", fresh: "addonsNew", ownerOnly: "addonsOwnerOnly", invalid: "addonsInvalid" },
  extras: { none: "extrasNone", add: "extrasAdd", save: "extrasSave", fresh: "extrasNew", ownerOnly: "extrasOwnerOnly", invalid: "extrasInvalid" },
};

/** What a row's amount is in the server's units: pence, or hundredths of a percent. Null when it cannot be read. */
function valueOf(row: Row): number | null {
  const typed = row.amount.trim().replace(/%$/, "");
  const size = row.kind === "fixed" ? parsePoundsToPence(typed) : /^\d{1,3}(\.\d{1,2})?$/.test(typed) ? Math.round(Number(typed) * 100) : null;
  if (size === null || size <= 0) return null;
  return row.minus ? -size : size;
}

/**
 * The catalog page's charges and discounts: named amounts on the whole
 * bill, plus or minus, fixed or a percentage. The counter PIN sees the
 * list, read-only.
 */
export function AddonsSection() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="addons-title" className="mt-section max-w-list border-t border-rule pt-8" data-testid="addons-section">
      <h2 id="addons-title" className="type-section">
        {t("addonsTitle")}
      </h2>
      <p className="mt-1 mb-4 text-ink-soft">{t("addonsLede")}</p>
      <AddonsEditor place={BILL} />
    </section>
  );
}

const BILL: AddonPlace = { level: "bill" };

/** An item's own extras, with what it gets from its category shown under them. */
export function ItemExtras({ item }: { item: Pick<MenuItem, "id" | "categoryId"> }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const inherited = categoryExtras(shop.snapshot?.addons ?? [], item.categoryId);
  return (
    <section data-testid="item-extras">
      <p className="mb-4 text-ink-soft">{t("extrasItemLede")}</p>
      <AddonsEditor place={{ level: "item", item }} />
      {inherited.length > 0 ? (
        <div className="mt-section" data-testid="extras-from-category">
          <h3 className="type-sub">{t("extrasFromCategory")}</h3>
          <p className="mt-1 type-hint text-ink-soft">{t("extrasFromCategoryHint")}</p>
          <ul className="mt-2 divide-y divide-rule border-y border-rule">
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
export function CategoryExtras({ category }: { category: Pick<Category, "id"> }) {
  const { t } = useI18n();
  return (
    <div className="mt-3 border-l-2 border-rule pl-3" data-testid="category-extras">
      <p className="mb-3 type-hint text-ink-soft">{t("extrasCategoryLede")}</p>
      <AddonsEditor place={{ level: "category", category }} />
    </div>
  );
}

/**
 * The add-ons set up in one place: the bill, a category or an item. For
 * each: its name, its amount, whether it is ticked by default, whether it is
 * required, and where it is used. Saving sends the shop's whole list, with
 * everything set up elsewhere as it was.
 */
function AddonsEditor({ place }: { place: AddonPlace }) {
  const { t } = useI18n();
  const shop = useShop();
  // While the shop's settings cannot be saved (DAN-34) the owner sees the add-ons as the counter does.
  const owner = useIsOwner();
  const readOnly = useSettingsReadOnly() !== null;
  const isOwner = owner && !readOnly;
  const all = shop.snapshot?.addons ?? [];
  const saved = all.filter((addon) => belongs(addon, place));
  const copy = COPY[place.level === "bill" ? "bill" : "extras"];
  const [draft, setDraft] = useState<Row[] | null>(null);
  const rows = draft ?? toRows(saved);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (change: (rows: Row[]) => Row[]) => {
    setMessage(null);
    setDraft(change(rows.map((row) => ({ ...row }))));
  };
  const set = (index: number, change: Partial<Row>) => edit((list) => list.map((entry, at) => (at === index ? { ...entry, ...change } : entry)));
  const failed = (error: unknown) =>
    setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined), failed: true });

  const save = () => {
    setMessage(null);
    let next: Addon[];
    try {
      // A new add-on gets its id from its name here, once, and keeps it: orders name add-ons by it.
      const taken = [...all.map((addon) => addon.id), ...rows.map((row) => row.id).filter((id): id is string => id !== null)];
      const mine = rows.map((row): Addon => {
        const value = valueOf(row);
        if (value === null) throw new Error("amount");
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
          kind: row.kind,
          value,
          auto: row.auto,
          required: row.required,
          channels: row.channels,
        };
      });
      next = checkAddons(merged(all, mine, place));
    } catch (error) {
      if (isDanError(error)) failed(error);
      else setMessage({ text: t(copy.invalid), failed: true });
      return;
    }
    setBusy(true);
    void shop
      .saveAddons(next)
      .then(() => {
        setDraft(null);
        setMessage({ text: t("shopDetailsSaved"), failed: false });
      })
      .catch(failed)
      .finally(() => setBusy(false));
  };

  const field = "mt-1 field disabled:opacity-70";
  const label = "block type-label text-ink-soft";

  return (
    <div data-testid="addons-editor" data-level={place.level}>
      {!owner ? <p className="mb-4 type-hint text-ink-soft" data-testid="addons-owner-only">{t(copy.ownerOnly)}</p> : null}
      {rows.length === 0 ? (
        <p className="border-y border-rule py-6 text-ink-soft" data-testid="addons-none">
          {t(copy.none)}
        </p>
      ) : (
        <ul className="divide-y divide-rule border-y border-rule">
          {rows.map((row, index) => {
            const name = row.nameEn || row.nameZh || t(copy.fresh);
            const value = valueOf(row);
            return (
              <li key={row.id ?? `new-${index}`} className="py-4" data-testid="addon-row" data-addon={row.id ?? ""}>
                <fieldset disabled={!isOwner} className="grid gap-3 sm:grid-cols-2">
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
                    <label className="sm:col-span-2">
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
                    <input value={row.amount} inputMode="decimal" placeholder={row.kind === "fixed" ? "0.00" : "10"} className={field} name="addon-amount" onChange={(event) => set(index, { amount: event.target.value })} />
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
                  <div className="sm:col-span-2">
                    {/* Required is always on, so it is ticked by default too: the first box follows the second. */}
                    <label className="flex min-h-control items-center gap-2">
                      <input type="checkbox" name="addon-auto" checked={row.auto || row.required} disabled={row.required} onChange={(event) => set(index, { auto: event.target.checked })} />
                      {t("addonsAuto")}
                    </label>
                    <label className="flex min-h-control items-center gap-2">
                      <input type="checkbox" name="addon-required" checked={row.required} onChange={(event) => set(index, { required: event.target.checked, auto: row.auto || event.target.checked })} />
                      {t("addonsRequired")}
                    </label>
                  </div>
                </fieldset>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {isOwner ? (
                    <>
                      <IconButton
                        label={`${t("menuCategoryUp")}: ${name}`}
                        disabled={busy || index === 0}
                        onClick={() =>
                          edit((list) => {
                            [list[index - 1], list[index]] = [list[index], list[index - 1]];
                            return list;
                          })
                        }
                      >
                        ↑
                      </IconButton>
                      <IconButton
                        label={`${t("menuCategoryDown")}: ${name}`}
                        disabled={busy || index === rows.length - 1}
                        onClick={() =>
                          edit((list) => {
                            [list[index + 1], list[index]] = [list[index], list[index + 1]];
                            return list;
                          })
                        }
                      >
                        ↓
                      </IconButton>
                      <Button type="button" variant="line" disabled={busy} aria-label={`${t("menuCategoryRemove")}: ${name}`} onClick={() => edit((list) => list.filter((_, at) => at !== index))}>
                        {t("menuCategoryRemove")}
                      </Button>
                    </>
                  ) : null}
                  {/* The amount as an order will show it, so a slip of the keys is seen before it is saved. */}
                  <span className="font-display text-ink-soft" data-testid="addon-amount-shown">
                    {value === null ? "" : amountLabel({ kind: row.kind, value })}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 type-hint text-ink-soft">{t("addonsKept")}</p>
      {isOwner ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="line"
            disabled={busy || all.length - saved.length + rows.length >= MAX_ADDONS}
            onClick={() => edit((list) => [...list, { id: null, nameEn: "", nameZh: "", kind: "fixed", minus: false, amount: "", auto: false, required: false, channels: "both", where: "this", targets: [] }])}
            data-testid="addons-add"
          >
            {t(copy.add)}
          </Button>
          <Button type="button" variant="accent" disabled={busy || draft === null} onClick={save} data-testid="addons-save">
            {t(copy.save)}
          </Button>
          {draft !== null && !message ? <span className="type-hint text-ink-soft">{t("stationsUnsaved")}</span> : null}
          {message ? (
            <p className={`type-hint ${message.failed ? "text-accent-ink" : "text-ink-soft"}`} role={message.failed ? "alert" : "status"} data-testid="addons-status">
              {message.text}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
