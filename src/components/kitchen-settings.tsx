"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useFormProblem } from "@/lib/form-problem";
import { lostCall } from "@/lib/ask-again";
import { cloudMessage, useI18n } from "@/lib/i18n";
import {
  delayChoices,
  getKitchen,
  KITCHEN_ROUTE,
  MAX_STATION_NAME,
  MAX_STATIONS,
  onKitchen,
  removeKitchenStation,
  saveKitchenStation,
  setKitchenDelay,
  stationProblem,
  untaken,
  type Kitchen,
  type KitchenStation,
  type StationDraft,
} from "@/lib/kitchen";
import { featureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import { LockIcon, PlanUnknown, usePlan } from "./pro-feature";
import { CouldNotLoad } from "./could-not-load";
import { Button, Dialog, Hint, Label, Segment, Segmented, SelectField, TextField, Toggle } from "./ui";

/**
 * Settings, Kitchen screens (RK, 8 Dec 2026, DAN-133), on Dan Pro: the
 * kitchen's stations, each a name and the menu categories it makes (none:
 * whole orders, for a pass), and how long a ticket waits before it is late.
 * Owner only: a demo's visitor is told it is the owner's (the cloud refuses
 * anyway). On Basic the stations are kept, locked, and the board is the only
 * screen.
 */
export function KitchenSettings() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const plan = usePlan();
  const state = featureState(plan, "KITCHEN_SCREENS");
  const [kitchen, setKitchen] = useState<Kitchen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The first call was lost (DAN-211, text 72): asked again by itself.
  const [lost, setLost] = useState<object | null>(null);
  const asking = useAskAgain(lost);
  // `opened` tells one opening of the form from the next.
  const [editing, setEditing] = useState<{ opened: number; draft: StationDraft; whole: boolean } | null>(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const lostNow = useRef(false);

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    const load = () =>
      void getKitchen({ url: cloudUrl, token: cloudToken })
        .then((next) => {
          if (cancelled) return;
          setKitchen(next);
          // The words of a load that failed go with it; a later refusal of a save is not this effect's to clear.
          if (lostNow.current) setError(null);
          lostNow.current = false;
          setLost(null);
        })
        .catch((caught: unknown) => {
          if (cancelled) return;
          setError(cloudMessage(caught, tRef.current));
          lostNow.current = lostCall(caught);
          setLost(lostNow.current ? {} : null);
        });
    load();
    const stop = onKitchen(load);
    return () => {
      cancelled = true;
      stop();
    };
  }, [cloudUrl, cloudToken, asking.turn]);

  if (!cloudUrl || !cloudToken) {
    return (
      <div className="max-w-read" data-testid="kitchen-settings">
        <p className="text-ink-soft">{t("kitchenNeedCloud")}</p>
      </div>
    );
  }
  if (!kitchen) {
    return (
      <div className="max-w-read" data-testid="kitchen-settings">
        {error && lost ? (
          <CouldNotLoad message={error} again={asking.again} testId="kitchen-settings-error" />
        ) : error ? (
          <p className="notice-bad type-hint" role="alert" data-testid="kitchen-settings-error">
            {error}
          </p>
        ) : (
          <p className="text-ink-soft">{t("kitchenChecking")}</p>
        )}
      </div>
    );
  }

  const cloud = { url: cloudUrl, token: cloudToken };
  const locked = state !== "open";
  const full = kitchen.stations.length >= MAX_STATIONS;
  // A part of the menu that goes to nobody (DAN-211, text 37).
  const nobody = untaken(kitchen.stations, shop.snapshot?.categories ?? [], shop.snapshot?.items ?? []);
  const open = (station: KitchenStation | null) => {
    const opened = (editing?.opened ?? 0) + 1;
    setNote(null);
    setEditing(station ? { opened, draft: { id: station.id, name: station.name, categories: [...station.categories] }, whole: station.categories.length === 0 } : { opened, draft: { name: "", categories: [] }, whole: false });
  };
  const delay = async (minutes: number) => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      setKitchen(await setKitchenDelay(cloud, minutes));
      setNote(t("kitchenDelaySaved"));
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-read space-y-4" data-testid="kitchen-settings" data-state={state}>
      <p className="max-w-form text-ink-soft">{t("kitchenLede")}</p>
      {/* The plan could not be read: said in place of the lock (DAN-211, text 47). */}
      <PlanUnknown plan={plan} />
      {locked ? (
        <p className="flex items-start gap-2 notice type-hint" data-testid="kitchen-settings-locked">
          <LockIcon className="mt-1 text-ink-soft" />
          <span>
            {t("kitchenProLocked")}
            <span className="sr-only"> {t("proLocked")}</span>
          </span>
        </p>
      ) : null}
      {error ? (
        <p className="notice-bad type-hint" role="alert" data-testid="kitchen-settings-error">
          {error}
        </p>
      ) : null}
      {note ? (
        <p className="type-hint" role="status" data-testid="kitchen-settings-note">
          {note}
        </p>
      ) : null}
      <section aria-labelledby="kitchen-stations-title" className="space-y-3 section-card">
        <h2 id="kitchen-stations-title" className="type-section">
          {t("kitchenStations")}
        </h2>
        {kitchen.stations.length === 0 ? (
          <p className="text-ink-soft" data-testid="kitchen-stations-none">
            {t("kitchenStationsNone")}
          </p>
        ) : (
          <ul className="divide-y divide-rule-faint *:first:pt-0">
            {kitchen.stations.map((station) => (
              <StationRow key={station.id} station={station} locked={locked} onEdit={() => open(station)} />
            ))}
          </ul>
        )}
        {nobody.length > 0 ? (
          <p className="notice type-hint" data-testid="kitchen-untaken">
            {t("kitchenNoStationMakes").replace("{names}", nobody.map((category) => (locale === "zh-Hant" ? category.nameZh || category.nameEn : category.nameEn || category.nameZh)).join(locale === "zh-Hant" ? "、" : ", "))}
          </p>
        ) : null}
        {locked ? null : (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="neutral" why={full && t("kitchenStationsFull")} onClick={() => open(null)} data-testid="kitchen-station-add">
              {t("kitchenStationAdd")}
            </Button>
            {full ? <Hint>{t("kitchenStationsFull")}</Hint> : null}
            {kitchen.on ? (
              <Link href={KITCHEN_ROUTE} className="underline underline-offset-4" data-testid="kitchen-open">
                {t("kitchenOpen")}
              </Link>
            ) : null}
          </div>
        )}
      </section>
      <section aria-labelledby="kitchen-delay-title" className="space-y-3 section-card">
        <h2 id="kitchen-delay-title" className="type-section">
          {t("kitchenDelay")}
        </h2>
        <SelectField
          label={t("kitchenDelayLabel")}
          name="kitchen-delay"
          hint={t("kitchenDelayHint")}
          value={String(kitchen.delayMinutes)}
          disabled={locked || busy}
          onChange={(event) => void delay(Number(event.target.value))}
          data-testid="kitchen-delay"
        >
          {delayChoices(kitchen.delayMinutes).map((minutes) => (
            <option key={minutes} value={minutes}>
              {t("kitchenMinutesLong").replace("{n}", String(minutes))}
            </option>
          ))}
        </SelectField>
      </section>
      {editing ? (
        <StationEditor
          key={editing.opened}
          cloud={cloud}
          start={editing}
          stations={kitchen.stations}
          onSaved={(next, removed) => {
            setKitchen(next);
            setEditing(null);
            setNote(t(removed ? "kitchenStationRemoved" : "kitchenStationSaved"));
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function StationRow({ station, locked, onEdit }: { station: KitchenStation; locked: boolean; onEdit: () => void }) {
  const { t, locale } = useI18n();
  const categories = useShop().snapshot?.categories ?? [];
  const takes =
    station.categories.length === 0
      ? t("kitchenWholeShort")
      : station.categories
          .map((id) => categories.find((category) => category.id === id))
          .filter((category) => category !== undefined)
          .map((category) => (locale === "zh-Hant" ? category.nameZh || category.nameEn : category.nameEn || category.nameZh))
          .join(", ");
  return (
    <li className="flex flex-wrap items-center gap-3 py-3" data-testid="kitchen-station" data-station={station.id}>
      <span className="min-w-0 flex-1">
        <span className="block type-sub leading-tight" data-testid="kitchen-station-name">
          {station.name}
        </span>
        <span className="block type-hint text-ink-soft" data-testid="kitchen-station-takes">
          {takes}
        </span>
      </span>
      {locked ? null : (
        <Button type="button" variant="neutral" onClick={onEdit} data-testid="kitchen-station-edit">
          {t("printerEdit")}
        </Button>
      )}
    </li>
  );
}

function StationEditor({
  cloud,
  start,
  stations,
  onSaved,
  onClose,
}: {
  cloud: { url: string; token: string };
  start: { draft: StationDraft; whole: boolean };
  stations: KitchenStation[];
  onSaved: (kitchen: Kitchen, removed?: boolean) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const categories = useShop().snapshot?.categories ?? [];
  const [draft, setDraft] = useState(start.draft);
  const [whole, setWhole] = useState(start.whole);
  const [busy, setBusy] = useState(false);
  const trouble = useFormProblem();
  const name = (en: string, zh: string) => (locale === "zh-Hant" ? zh || en : en || zh);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    trouble.clear();
    try {
      await work();
    } catch (caught) {
      trouble.say(cloudMessage(caught, t));
    } finally {
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const problem = stationProblem(draft, whole, stations);
    if (problem) {
      trouble.say(t(problem), problem === "kitchenStationNameNeeded" || problem === "errStationNameTaken" ? "kitchen-station-name" : null);
      return;
    }
    await run(async () => onSaved(await saveKitchenStation(cloud, { ...draft, categories: whole ? [] : draft.categories })));
  }

  const id = draft.id;
  return (
    <Dialog open title={id ? draft.name || t("printerEdit") : t("kitchenStationAdd")} onClose={onClose}>
      <form className="space-y-stack" onSubmit={(event) => void save(event)} data-testid="kitchen-station-form">
        <TextField
          label={t("kitchenStationName")}
          name="kitchen-station-name"
          value={draft.name}
          error={trouble.at("kitchen-station-name")}
          errorTestId="kitchen-station-error"
          maxLength={MAX_STATION_NAME}
          placeholder={t("kitchenStationNameHint")}
          onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))}
          data-testid="kitchen-station-name-field"
        />
        <div>
          <Label>{t("kitchenTakes")}</Label>
          <Segmented label={t("kitchenTakes")} className="mt-2">
            <Segment pressed={!whole} onClick={() => setWhole(false)} data-testid="kitchen-chosen">
              {t("printerChosen")}
            </Segment>
            <Segment pressed={whole} onClick={() => setWhole(true)} data-testid="kitchen-whole">
              {t("kitchenWhole")}
            </Segment>
          </Segmented>
          <Hint className="mt-2">{t(whole ? "kitchenWholeHint" : "kitchenChosenHint")}</Hint>
          {whole ? null : (
            <div className="mt-2 flex flex-wrap gap-2" data-testid="kitchen-categories">
              {categories.map((category) => {
                const chosen = draft.categories.includes(category.id);
                return (
                  <Toggle
                    key={category.id}
                    pressed={chosen}
                    onClick={() =>
                      setDraft((current) => ({ ...current, categories: chosen ? current.categories.filter((entry) => entry !== category.id) : [...current.categories, category.id] }))
                    }
                    data-testid="kitchen-category"
                    data-category={category.id}
                  >
                    {name(category.nameEn, category.nameZh)}
                  </Toggle>
                );
              })}
            </div>
          )}
        </div>
        {trouble.rest ? (
          <p className="notice-bad type-hint" role="alert" data-testid="kitchen-station-error">
            {trouble.rest}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" busy={busy} busyWords={t("printerSaving")} data-testid="kitchen-station-save">
            {t("printerSave")}
          </Button>
          {id ? (
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(t("kitchenStationRemoveConfirm").replace("{name}", draft.name))) return;
                void run(async () => onSaved(await removeKitchenStation(cloud, id), true));
              }}
              data-testid="kitchen-station-remove"
            >
              {t("kitchenStationRemove")}
            </Button>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
