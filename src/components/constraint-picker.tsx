"use client";

import { ALLERGENS_GROUP, nameOf, refOf, withoutAllergens, type ConstraintGroup } from "@/lib/constraints";
import { useI18n } from "@/lib/i18n";

/**
 * What an item or an option choice carries (DAN-69): one list of ticks per
 * group of the shop's constraints, allergens first. A group with no entries
 * (a notice asked on every order) has nothing to tick, so it is not shown.
 *
 * With `onNone`, the allergens have one more tick under the fourteen: "None
 * of the 14" (DAN-211, text 55). It is the owner's own statement. It empties
 * the fourteen boxes, and ticking one of them takes it off.
 */
export function ConstraintPicker({
  groups,
  value,
  onChange,
  legendClass,
  idPrefix,
  none = false,
  onNone,
}: {
  groups: ConstraintGroup[];
  value: string[];
  onChange: (next: string[]) => void;
  legendClass: string;
  idPrefix: string;
  none?: boolean;
  /** Told with what is carried after it, in one call: the tick and the boxes change together. */
  onNone?: (none: boolean, value: string[]) => void;
}) {
  const { t, locale } = useI18n();
  const toggle = (ref: string) => {
    const on = !value.includes(ref);
    const next = on ? [...value, ref] : value.filter((held) => held !== ref);
    if (onNone && on && none && ref.startsWith(`${ALLERGENS_GROUP}/`)) onNone(false, next);
    else onChange(next);
  };
  const toggleNone = () => onNone?.(!none, none ? value : withoutAllergens(value));
  return (
    <>
      {groups
        .filter((group) => group.entries.length > 0)
        .map((group) => (
          <fieldset key={group.id} data-testid={`${idPrefix}-${group.id}`}>
            <legend className={legendClass}>{nameOf(group, locale)}</legend>
            <div className="mt-2 grid grid-cols-2 gap-x-2">
              {group.entries.map((entry) => {
                const ref = refOf(group.id, entry.id);
                return (
                  <label key={entry.id} className="flex min-h-control items-center gap-2">
                    <input type="checkbox" className="shrink-0" checked={value.includes(ref)} onChange={() => toggle(ref)} data-ref={ref} />
                    <span className="min-w-0 break-words">{nameOf(entry, locale)}</span>
                  </label>
                );
              })}
            </div>
            {onNone && group.id === ALLERGENS_GROUP ? (
              <label className="mt-1 flex min-h-control items-center gap-2 border-t border-rule-faint pt-1">
                <input type="checkbox" className="shrink-0" checked={none} onChange={toggleNone} data-testid={`${idPrefix}-none`} />
                <span className="min-w-0 break-words">{t("allergensNone")}</span>
              </label>
            ) : null}
          </fieldset>
        ))}
    </>
  );
}
