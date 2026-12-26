"use client";

import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { isDanError } from "@/lib/errors";
import { primaryName, secondaryName } from "@/lib/format";
import { useFormProblem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import type { FeatureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import {
  copyToEveryDay,
  draftInput,
  draftProblem,
  END_TIMES,
  fromPreset,
  hoursText,
  MAX_MENU_NAME,
  MAX_MENU_PERIODS,
  MAX_TIMED_MENUS,
  newMenuPeriod,
  periodProblem,
  presetsLeft,
  removeTimedMenu,
  saveTimedMenu,
  START_TIMES,
  toDraft,
  WEEKDAY_NAMES,
  type MenuDraft,
  type MenuPeriod,
  type TimedMenu,
  type TimedMenus,
} from "@/lib/timed-menus";
import type { Category } from "@/lib/types";
import { CouldNotLoad } from "./could-not-load";
import { MailDan } from "./mail-dan";
import { LockIcon } from "./pro-feature";
import { Button, Dialog, Hint, Pill, SelectField, TextField, Toggle } from "./ui";

const FIELD_LABEL = "type-label text-ink-soft";

/**
 * Menu, Menus by time of day (RK, 17 Dec 2026, DAN-166), on Dan Pro: the
 * shop's menus (Breakfast, Lunch, Dinner), each with its hours for each
 * weekday and the categories it serves. The owner adds one, changes one and
 * removes one. A category on no menu is served all day. On Dan Basic it is
 * locked: menus made on Pro are listed, kept but not used.
 */
export function TimedMenusDialog({
  open,
  onClose,
  menus,
  state,
  onChange,
  failed,
  again,
}: {
  open: boolean;
  onClose: () => void;
  /** Null until the cloud has answered. */
  menus: TimedMenus | null;
  state: FeatureState;
  /** The cloud's answer to a save or a removal. */
  onChange: (next: TimedMenus) => void;
  /** The menus could not be loaded (DAN-211, text 72), and how to ask again. */
  failed?: boolean;
  again?: () => void;
}) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const categories = shop.snapshot?.categories ?? [];
  const locked = state !== "open";
  const [editing, setEditing] = useState<{ draft: MenuDraft; opened: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const list = menus?.menus ?? [];
  const full = list.length >= MAX_TIMED_MENUS;
  const cloud = session?.serverUrl && session.token ? { url: session.serverUrl, token: session.token } : null;
  const start = (menu: TimedMenu | null) => {
    setNote(null);
    setEditing((current) => ({ draft: toDraft(menu), opened: (current?.opened ?? 0) + 1 }));
  };

  return (
    <Dialog open={open} title={editing ? t(editing.draft.id ? "timedEdit" : "timedNew") : t("timedTitle")} onClose={onClose}>
      {editing && cloud ? (
        <MenuEditor
          key={editing.opened}
          cloud={cloud}
          start={editing.draft}
          menus={list}
          categories={categories}
          onBack={() => setEditing(null)}
          onSaved={(next, removed) => {
            onChange(next);
            setEditing(null);
            setNote(t(removed ? "timedRemoved" : "timedSaved"));
          }}
        />
      ) : (
        <div className="grid gap-4" data-testid="timed-menus" data-state={state}>
          <p className="text-ink-soft">{t("timedLede")}</p>
          {locked ? (
            <p className="flex items-start gap-2 notice type-hint" data-testid="timed-menus-locked">
              <LockIcon className="mt-1 text-ink-soft" />
              <span>
                <MailDan words={t("proBuiltNote")} subject="Dan Pro" />
                {list.length > 0 ? ` ${t("timedKept")}` : ""}
                <span className="sr-only"> {t("proLocked")}</span>
              </span>
            </p>
          ) : null}
          {note ? (
            <p className="notice-ok type-hint" role="status" data-testid="timed-menus-note">
              {note}
            </p>
          ) : null}
          {menus === null ? (
            failed && again ? <CouldNotLoad again={again} testId="timed-menus-load-failed" /> : null
          ) : list.length === 0 ? (
            locked ? null : (
              <p className="notice text-ink-soft" data-testid="timed-menus-none">
                {t("timedNone")}
              </p>
            )
          ) : (
            <ul className="list-tile" data-testid="timed-menus-list">
              {list.map((menu) => {
                const served = categories.filter((category) => menu.categories.includes(category.id));
                const on = Boolean(menus?.on) && Boolean(menus?.serving.includes(menu.id));
                const body = (
                  <>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="type-sub">{primaryName(menu.nameEn, menu.nameZh, locale)}</span>
                      {menu.nameZh !== menu.nameEn ? <span className="font-zh text-sm text-ink-soft">{secondaryName(menu.nameEn, menu.nameZh, locale)}</span> : null}
                      {on ? (
                        <Pill tone="ok" data-testid="timed-menu-on">
                          {t("timedOnNow")}
                        </Pill>
                      ) : null}
                    </span>
                    {hoursText(menu.hours, t).map((line) => (
                      <span key={line} className="mt-1 block type-hint text-ink-soft" data-testid="timed-menu-hours">
                        {line}
                      </span>
                    ))}
                    <span className="mt-1 block type-hint text-ink-soft" data-testid="timed-menu-categories">
                      {served.length > 0 ? served.map((category) => primaryName(category.nameEn, category.nameZh, locale)).join(" · ") : t("timedNoCategories")}
                    </span>
                  </>
                );
                return (
                  <li key={menu.id} data-testid="timed-menu" data-menu={menu.nameEn} data-on={on}>
                    {locked ? (
                      <div className="py-3">{body}</div>
                    ) : (
                      <button type="button" className="list-row block cursor-pointer py-3 text-left" onClick={() => start(menu)} data-testid="timed-menu-open">
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <Hint>{t("timedAllDayNote")}</Hint>
          <div className="flex flex-wrap items-center gap-3">
            {locked || !cloud ? null : (
              <Button type="button" variant="accent" disabled={menus === null} why={full && t("timedFull")} onClick={() => start(null)} data-testid="timed-menu-add">
                {t("timedAdd")}
              </Button>
            )}
            {!locked && full ? <Hint>{t("timedFull")}</Hint> : null}
            <Button type="button" variant="neutral" className="ml-auto" onClick={onClose} data-testid="timed-menus-done">
              {t("menuCategoriesDone")}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** One menu: its name, its hours for each weekday and its categories. A new one can start from a ready-made menu. */
function MenuEditor({
  cloud,
  start,
  menus,
  categories,
  onBack,
  onSaved,
}: {
  cloud: { url: string; token: string };
  start: MenuDraft;
  menus: TimedMenu[];
  categories: Category[];
  onBack: () => void;
  onSaved: (next: TimedMenus, removed: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState<MenuDraft>(start);
  const [busy, setBusy] = useState(false);
  const trouble = useFormProblem();
  const [removing, setRemoving] = useState(false);
  const presets = draft.id ? [] : presetsLeft(menus);
  const change = (next: Partial<MenuDraft>) => {
    trouble.clear();
    setDraft((current) => ({ ...current, ...next }));
  };
  const setPeriod = (index: number, next: Partial<MenuPeriod>) => change({ hours: draft.hours.map((period, at) => (at === index ? { ...period, ...next } : period)) });

  const run = (work: () => Promise<TimedMenus>, removed: boolean) => {
    setBusy(true);
    trouble.clear();
    void work()
      .then((next) => onSaved(next, removed))
      .catch((caught: unknown) => {
        setRemoving(false);
        trouble.say(messageForError(isDanError(caught) ? caught.code : undefined, t, caught instanceof Error ? caught.message : undefined));
      })
      .finally(() => setBusy(false));
  };

  return (
    <form
      className="grid gap-5"
      data-testid="timed-menu-form"
      onSubmit={(event) => {
        event.preventDefault();
        const wrong = draftProblem(draft, menus);
        if (wrong) return trouble.say(t(wrong), wrong === "timedNeedsName" || wrong === "timedNameTooLong" || wrong === "errMenuNameTaken" ? "timed-menu-name" : null);
        run(() => saveTimedMenu(cloud, draftInput(draft)), false);
      }}
    >
      <div>
        <Button type="button" variant="neutral" onClick={onBack} disabled={busy} data-testid="timed-menu-back">
          <ArrowLeft aria-hidden className="size-4" />
          {t("timedTitle")}
        </Button>
      </div>
      {presets.length > 0 ? (
        <div data-testid="timed-menu-presets">
          <p className={FIELD_LABEL}>{t("timedPresets")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {presets.map((preset) => (
              <Button key={preset.nameEn} type="button" variant="neutral" onClick={() => change(fromPreset(preset, draft))} data-testid="timed-menu-preset" data-preset={preset.nameEn}>
                {preset.nameEn}
                <span className="font-zh text-sm text-ink-soft">{preset.nameZh}</span>
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={t("menuNameEn")}
          name="timed-menu-name"
          value={draft.nameEn}
          error={trouble.at("timed-menu-name")}
          errorTestId="timed-menu-problem"
          onChange={(event) => change({ nameEn: event.target.value })}
          maxLength={MAX_MENU_NAME}
        />
        <TextField label={t("menuNameZh")} name="timed-menu-name-zh" value={draft.nameZh} onChange={(event) => change({ nameZh: event.target.value })} maxLength={MAX_MENU_NAME} className="font-zh" />
        <Hint className="sm:col-span-2">{t("menuNameOne")}</Hint>
      </div>
      <section aria-labelledby="timed-hours-title" className="space-y-3">
        <div>
          <h3 id="timed-hours-title" className="type-sub">
            {t("timedHours")}
          </h3>
          <Hint className="mt-1">{t("timedHoursHint")}</Hint>
        </div>
        <ul className="list-tile">
          {WEEKDAY_NAMES.map((name, index) => {
            const weekday = index + 1;
            const periods = draft.hours.map((period, at) => ({ period, at })).filter(({ period }) => period.weekday === weekday);
            return (
              <li key={name} className="space-y-3 py-3" data-testid="timed-weekday" data-weekday={weekday}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block type-sub leading-tight">{t(name)}</span>
                    {periods.length === 0 ? <span className="block type-hint text-ink-soft">{t("timedDayOff")}</span> : null}
                  </span>
                  {periods.length > 0 ? (
                    <Button type="button" variant="neutral" disabled={busy} onClick={() => change({ hours: copyToEveryDay(draft.hours, weekday) })} data-testid="timed-copy-day">
                      {t("timedCopyDay")}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="neutral"
                    disabled={busy} why={periods.length >= MAX_MENU_PERIODS && t("whyMost").replace("{n}", String(MAX_MENU_PERIODS))}
                    onClick={() => change({ hours: [...draft.hours, newMenuPeriod(draft.hours, weekday)] })}
                    data-testid="timed-hours-add"
                  >
                    {t("bookingsHoursAdd")}
                  </Button>
                </div>
                {periods.map(({ period, at }) => {
                  const wrong = periodProblem(period);
                  return (
                    <div key={at} className="space-y-2" data-testid="timed-period" data-from={period.from} data-to={period.to}>
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="min-w-28 flex-1">
                          <SelectField label={t("timedFrom")} id={`timed-from-${at}`} value={period.from} disabled={busy} onChange={(event) => setPeriod(at, { from: event.target.value })} data-testid="timed-from">
                            {START_TIMES.map((time) => (
                              <option key={time} value={time}>
                                {time}
                              </option>
                            ))}
                          </SelectField>
                        </div>
                        <div className="min-w-28 flex-1">
                          <SelectField label={t("timedTo")} id={`timed-to-${at}`} value={period.to} disabled={busy} onChange={(event) => setPeriod(at, { to: event.target.value })} data-testid="timed-to">
                            {END_TIMES.map((time) => (
                              <option key={time} value={time}>
                                {time}
                              </option>
                            ))}
                          </SelectField>
                        </div>
                        <Button
                          type="button"
                          variant="neutral"
                          disabled={busy}
                          aria-label={`${t("bookingsRemove")}: ${t(name)} ${period.from}`}
                          onClick={() => change({ hours: draft.hours.filter((_, other) => other !== at) })}
                          data-testid="timed-period-remove"
                        >
                          {t("bookingsRemove")}
                        </Button>
                      </div>
                      {wrong ? (
                        <p className="type-hint text-accent-ink" role="alert" data-testid="timed-period-problem">
                          {t(wrong)}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="timed-categories-title" className="space-y-2">
        <h3 id="timed-categories-title" className="type-sub">
          {t("timedCategories")}
        </h3>
        <Hint>{t(categories.length > 0 ? "timedCategoriesHint" : "timedCategoriesEmpty")}</Hint>
        <div className="flex flex-wrap gap-2" data-testid="timed-categories">
          {categories.map((category) => {
            const chosen = draft.categories.includes(category.id);
            return (
              <Toggle
                key={category.id}
                pressed={chosen}
                disabled={busy}
                onClick={() => change({ categories: chosen ? draft.categories.filter((entry) => entry !== category.id) : [...draft.categories, category.id] })}
                data-testid="timed-category"
                data-category={category.nameEn}
              >
                {primaryName(category.nameEn, category.nameZh, locale)}
              </Toggle>
            );
          })}
        </div>
      </section>
      {trouble.rest ? (
        <p className="notice-bad type-hint" role="alert" data-testid="timed-menu-problem">
          {trouble.rest}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="button" variant="neutral" className="flex-1" disabled={busy} onClick={onBack}>
          {t("cancel")}
        </Button>
        <Button type="submit" variant="accent" className="flex-1" busy={busy} data-testid="timed-menu-save">
          {t("menuSave")}
        </Button>
      </div>
      {draft.id ? (
        <div>
          {/* Two taps: a removed menu's hours and categories are gone. */}
          {removing ? (
            <div className="space-y-2">
              <Hint>{t("timedRemoveNote")}</Hint>
              <div className="flex gap-2">
                <Button type="button" variant="neutral" className="flex-1" disabled={busy} onClick={() => setRemoving(false)}>
                  {t("cancel")}
                </Button>
                <Button type="button" variant="danger" className="flex-1" busy={busy} onClick={() => run(() => removeTimedMenu(cloud, draft.id ?? ""), true)} data-testid="timed-menu-remove-confirm">
                  {t("menuRemoveConfirm")}
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" variant="neutral" className="w-full" disabled={busy} onClick={() => setRemoving(true)} data-testid="timed-menu-remove">
              {t("timedRemove")}
            </Button>
          )}
        </div>
      ) : null}
    </form>
  );
}
