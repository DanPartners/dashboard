"use client";

import { allStations } from "@/lib/focus";
import { useI18n } from "@/lib/i18n";
import { stationGloss, stationName } from "@/lib/stations";
import type { Station } from "@/lib/types";
import { Toggle } from "./ui";

/**
 * The kitchen's station filter: one or more of the shop's stations, or all.
 * A shop with fewer than two stations has nothing to filter by.
 */
export function StationPicker({
  stations,
  picked,
  onToggle,
  onAll,
}: {
  stations: Station[];
  /** The stations shown large here (all of them when the tablet picked none). */
  picked: string[];
  onToggle: (station: string) => void;
  onAll: () => void;
}) {
  const { t, locale } = useI18n();
  if (stations.length < 2) return null;
  const all = allStations(picked, stations);
  return (
    <fieldset className="flex flex-wrap items-center gap-2" data-testid="station-picker">
      <legend className="mb-1 type-label text-ink-soft">{t("kitchenStations")}</legend>
      <Toggle pressed={all} className="text-lg leading-none" onClick={onAll}>
        {t("kitchenAllStations")}
      </Toggle>
      {stations.map((station) => {
        // With all on, a tap picks just that station; after that, taps add and remove.
        const on = !all && picked.includes(station.id);
        return (
          <Toggle key={station.id} pressed={on} className="text-lg leading-none" onClick={() => onToggle(station.id)} data-station={station.id}>
            {stationName(stations, station.id, locale)} <span className="font-zh text-sm opacity-80">{stationGloss(stations, station.id, locale)}</span>
          </Toggle>
        );
      })}
    </fieldset>
  );
}
