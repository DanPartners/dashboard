"use client";

import { Minus, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { amountLabel, plusPence } from "@/lib/addons";
import { formatPence, primaryName, secondaryName } from "@/lib/format";
import { carried, labels } from "@/lib/constraints";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { asApplied, lineFromMenu, lineTotal, optionsFor, withAddons } from "@/lib/pricing";
import type { Addon, MenuItem } from "@/lib/types";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { Button, Dialog, IconButton, OtherName } from "./ui";

/** What was chosen for an item: the ids of its option choices and of the add-ons on it, and how many. */
export type DishChoice = { options: string[]; addons: string[]; qty: number };

/** The choices an item starts with: the first of each "choose one" group, and the add-ons ticked by default or required. */
export function defaultChoice(item: MenuItem, dishAddons: Addon[]): Omit<DishChoice, "qty"> {
  return {
    options: optionsFor(item, []).map((option) => option.choiceId),
    addons: dishAddons.filter((addon) => addon.auto || addon.required).map((addon) => addon.id),
  };
}

/**
 * Choosing how an item is taken: one of each "choose one" group, any of each
 * "choose any" group, and the add-ons offered on an item. `lockRequired`:
 * whoever creates an order cannot take a required add-on off (the owner,
 * changing an order afterwards, can).
 */
export function DishChooser({
  item,
  menu,
  dishAddons,
  lockRequired,
  start,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  item: MenuItem;
  menu: MenuItem[];
  /** The add-ons that may go on an item here, in the owner's order. */
  dishAddons: Addon[];
  lockRequired: boolean;
  /** What is chosen to begin with. Left out: the defaults. */
  start?: DishChoice;
  confirmLabel: string;
  onConfirm: (choice: DishChoice) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  // What a choice brings is named from the shop's groups of constraints (DAN-69).
  const constraintGroups = useShop().snapshot?.constraints ?? [];
  const initial = useMemo(() => start ?? { ...defaultChoice(item, dishAddons), qty: 1 }, [start, item, dishAddons]);
  const [options, setOptions] = useState<string[]>(initial.options);
  const [addons, setAddons] = useState<string[]>(initial.addons);
  const [qty, setQty] = useState(initial.qty);
  const groups = item.options ?? [];

  // What it comes to, by the same rule the server uses.
  const total = useMemo(() => {
    try {
      const line = lineFromMenu(item.number, qty, options, menu);
      return lineTotal(withAddons(line, dishAddons.filter((addon) => addons.includes(addon.id)).map(asApplied)));
    } catch {
      return null;
    }
  }, [item.number, qty, options, addons, dishAddons, menu]);

  const pick = (groupId: string, choiceId: string, one: boolean) => {
    const group = groups.find((entry) => entry.id === groupId);
    if (!group) return;
    const others = options.filter((id) => !group.choices.some((choice) => choice.id === id));
    if (one) return setOptions([...others, choiceId]);
    setOptions(options.includes(choiceId) ? options.filter((id) => id !== choiceId) : [...options, choiceId]);
  };
  const row = "flex min-h-control cursor-pointer items-center gap-3 py-1";

  return (
    <Dialog open title={`${item.number} ${primaryName(item.nameEn, item.nameZh, locale)}`} onClose={onClose}>
      <form
        className="space-y-stack"
        data-testid="dish-chooser"
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm({ options, addons, qty });
        }}
      >
        {secondaryName(item.nameEn, item.nameZh, locale) ? <p className="-mt-2 font-zh text-ink-soft">{secondaryName(item.nameEn, item.nameZh, locale)}</p> : null}
        {groups.map((group) => (
          <fieldset key={group.id} data-testid="chooser-group" data-group={group.id}>
            <legend className="type-sub">
              {primaryName(group.nameEn, group.nameZh, locale)}
              <OtherName>{secondaryName(group.nameEn, group.nameZh, locale)}</OtherName>
              <span className="ml-2 type-label text-ink-soft">{t(group.kind === "one" ? "chooseOne" : "chooseAny")}</span>
            </legend>
            <div className="mt-1 list-tile">
              {group.choices.map((choice) => (
                <label key={choice.id} className={row}>
                  <input
                    type={group.kind === "one" ? "radio" : "checkbox"}
                    name={`${item.id}-${group.id}`}
                    checked={options.includes(choice.id)}
                    onChange={() => pick(group.id, choice.id, group.kind === "one")}
                    data-testid="chooser-choice"
                    data-choice={choice.id}
                  />
                  <span className="min-w-0 flex-1">
                    {primaryName(choice.nameEn, choice.nameZh, locale)}
                    <OtherName>{secondaryName(choice.nameEn, choice.nameZh, locale)}</OtherName>
                    {labels(carried(choice), constraintGroups, locale).length > 0 ? (
                      <span className="block text-xs text-ink-soft">{labels(carried(choice), constraintGroups, locale).join(" · ")}</span>
                    ) : null}
                  </span>
                  <span className="font-display">{plusPence(choice.pricePence)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        {dishAddons.length > 0 ? (
          <fieldset data-testid="chooser-addons">
            <legend className="type-sub">{t("chooseAddons")}</legend>
            <div className="mt-1 list-tile">
              {dishAddons.map((addon) => {
                const locked = lockRequired && addon.required;
                return (
                  <label key={addon.id} className={`${row} ${locked ? "cursor-default" : ""}`}>
                    <input
                      type="checkbox"
                      checked={locked || addons.includes(addon.id)}
                      disabled={locked}
                      onChange={() => setAddons(addons.includes(addon.id) ? addons.filter((id) => id !== addon.id) : [...addons, addon.id])}
                      data-testid="chooser-addon"
                      data-addon={addon.id}
                    />
                    <span className="min-w-0 flex-1">
                      {primaryName(addon.nameEn, addon.nameZh, locale)}
                      <OtherName>{secondaryName(addon.nameEn, addon.nameZh, locale)}</OtherName>
                      {locked ? <span className="block type-hint text-ink-soft">{t("chooseRequired")}</span> : null}
                    </span>
                    <span className="font-display">{amountLabel(addon)}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <span className="type-label text-ink-soft">{t("chooseQty")}</span>
          <span className="flex items-center gap-1">
            <IconButton label="−" onClick={() => setQty(Math.max(1, qty - 1))}>
              <Minus className="size-5" aria-hidden />
            </IconButton>
            <span className="w-8 text-center font-display text-xl tabular-nums" data-testid="chooser-qty">
              <Roll>{String(qty)}</Roll>
            </span>
            <IconButton label="+" onClick={() => setQty(Math.min(99, qty + 1))}>
              <Plus className="size-5" aria-hidden />
            </IconButton>
          </span>
        </div>
        {/* Each as wide as its words at least, so none stacks them (Chinese may break between any two characters); with no
            room for both, on two lines (DAN-190). */}
        <div className="flex flex-wrap gap-2 *:min-w-fit">
          <Button type="button" variant="neutral" className="flex-1" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="accent" className="flex-1" why={total === null && t("whyChoices")} data-testid="chooser-confirm">
            {confirmLabel}
            {total !== null ? <span className="ml-1 whitespace-nowrap tabular-nums">· <Roll>{formatPence(total)}</Roll></span> : null}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
