"use client";

import { nameOf, refOf, type ConstraintGroup } from "@/lib/constraints";
import { useI18n } from "@/lib/i18n";

/**
 * What an item or an option choice carries (DAN-69): one list of ticks per
 * group of the shop's constraints, allergens first. A group with no entries
 * (a notice asked on every order) has nothing to tick, so it is not shown.
 */
export function ConstraintPicker({
  groups,
  value,
  onChange,
  legendClass,
  idPrefix,
}: {
  groups: ConstraintGroup[];
  value: string[];
  onChange: (next: string[]) => void;
  legendClass: string;
  idPrefix: string;
}) {
  const { locale } = useI18n();
  const toggle = (ref: string) => onChange(value.includes(ref) ? value.filter((held) => held !== ref) : [...value, ref]);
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
          </fieldset>
        ))}
    </>
  );
}
