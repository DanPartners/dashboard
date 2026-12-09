"use client";

import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cloudMessage, useI18n } from "@/lib/i18n";
import {
  characters,
  discardMenuNames,
  filterNames,
  getMenuLanguages,
  getMenuNames,
  LANGUAGE_NAME,
  MAX_MENU_NAME,
  MENU_LANGUAGES,
  OWN_NAME,
  placesWords,
  publishMenuNames,
  setMenuLanguages,
  setMenuName,
  shownName,
  translateMenuNames,
  withName,
  type MenuLanguage,
  type MenuLanguageSettings,
  type MenuName,
  type MenuNames,
  type NameFilter,
} from "@/lib/menu-languages";
import { featureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { LockIcon, usePlan } from "./pro-feature";
import { Button, Dialog, Pill, Segment, Segmented, Switch } from "./ui";

/** A language's tag, for the browser to pick the right font and words. */
const TAG: Record<MenuLanguage, string> = {
  zh_hans: "zh-Hans",
  ja: "ja",
  ko: "ko",
  es: "es",
  fr: "fr",
  de: "de",
  it: "it",
  pt: "pt-PT",
  pl: "pl",
  ro: "ro",
};

const FILTERS: { id: NameFilter; name: "langFilterAll" | "langFilterMissing" | "langFilterDraft" | "langFilterPublished" }[] = [
  { id: "all", name: "langFilterAll" },
  { id: "missing", name: "langFilterMissing" },
  { id: "draft", name: "langFilterDraft" },
  { id: "published", name: "langFilterPublished" },
];

/**
 * Menu, Languages (RK, 9 Dec 2026, DAN-137), on Dan Pro: which of Dan's ten
 * languages guests can pick, and each language's names. The owner has them
 * translated (DeepL, at Dan's cost), changes any, and publishes; guests see
 * published names only. On Basic it is all locked, and the names are kept.
 */
export function MenuLanguagesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const url = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  const locked = featureState(usePlan(), "MENU_LANGUAGES") !== "open";
  const [settings, setSettings] = useState<MenuLanguageSettings | null>(null);
  const [language, setLanguage] = useState<MenuLanguage | null>(null);
  const [names, setNames] = useState<MenuNames | null>(null);
  const [filter, setFilter] = useState<NameFilter>("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [replace, setReplace] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [busy, setBusy] = useState<"translate" | "publish" | "discard" | "switch" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const loadSettings = useCallback(async () => {
    if (!url || !token) return;
    try {
      setSettings(await getMenuLanguages({ url, token }));
    } catch (caught) {
      setProblem(cloudMessage(caught, tRef.current));
    }
  }, [url, token]);

  useEffect(() => {
    if (!open || !url || !token) return;
    let live = true;
    getMenuLanguages({ url, token })
      .then((next) => {
        if (live) setSettings(next);
      })
      .catch((caught: unknown) => {
        if (live) setProblem(cloudMessage(caught, tRef.current));
      });
    return () => {
      live = false;
    };
  }, [open, url, token]);

  useEffect(() => {
    if (!open || !language || !url || !token) return;
    let live = true;
    getMenuNames({ url, token }, language)
      .then((next) => {
        if (live) setNames(next);
      })
      .catch((caught: unknown) => {
        if (live) setProblem(cloudMessage(caught, tRef.current));
      });
    return () => {
      live = false;
    };
  }, [open, language, url, token]);

  const cloud = { url, token };
  const say = (message: string | null) => {
    setProblem(null);
    setNote(message);
  };
  const fail = (caught: unknown) => {
    setNote(null);
    setProblem(cloudMessage(caught, t));
  };
  const openLanguage = (next: MenuLanguage | null) => {
    setLanguage(next);
    setNames(null);
    setFilter("all");
    setSelected([]);
    setDiscarding(false);
    setReplace(false);
    say(null);
    if (!next) void loadSettings();
  };
  const close = () => {
    if (busy) return;
    openLanguage(null);
    onClose();
  };

  const switchLanguage = async (code: MenuLanguage, on: boolean) => {
    if (!settings || busy || locked) return;
    const next = on ? [...settings.languages, code] : settings.languages.filter((entry) => entry !== code);
    setBusy("switch");
    say(null);
    try {
      setSettings(await setMenuLanguages(cloud, next));
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const translate = async () => {
    if (!language || busy || locked) return;
    setBusy("translate");
    say(null);
    try {
      const done = await translateMenuNames(cloud, language, selected.length > 0 ? selected : null, replace);
      setNames(done.names);
      setSelected([]);
      const lines = [];
      if (done.translated > 0) lines.push(t("langTranslated").replace("{n}", String(done.translated)));
      if (done.keptEdits > 0) lines.push(t("langKeptEdits").replace("{n}", String(done.keptEdits)));
      if (done.untranslated > 0) lines.push(t("langUntranslated").replace("{n}", String(done.untranslated)));
      say(lines.length > 0 ? lines.join(" ") : t("langNothingToTranslate"));
      void loadSettings();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    if (!language || busy || locked) return;
    setBusy("publish");
    say(null);
    try {
      setNames(await publishMenuNames(cloud, language));
      say(t("langPublished"));
      void loadSettings();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const discard = async () => {
    if (!language || busy || locked) return;
    setBusy("discard");
    say(null);
    try {
      setNames(await discardMenuNames(cloud, language));
      setDiscarding(false);
      say(t("langDiscarded"));
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const save = async (name: MenuName, value: string) => {
    if (!language || locked) return;
    try {
      const changed = await setMenuName(cloud, language, name.key, value);
      setNames((list) => (list ? withName(list, changed) : list));
      say(t("langSaved"));
    } catch (caught) {
      fail(caught);
    }
  };

  const title = language ? `${OWN_NAME[language]} · ${t(LANGUAGE_NAME[language])}` : t("langTitle");
  return (
    <Dialog open={open} title={title} onClose={close} full>
      <div className="grid gap-4" data-testid="menu-languages" data-state={locked ? "locked" : "open"}>
        {language ? null : <p className="max-w-read type-hint text-ink-soft">{t("langLede")}</p>}
        {locked ? (
          <p className="flex max-w-read items-start gap-2 border-y border-rule py-3 type-hint" data-testid="menu-languages-locked">
            <LockIcon className="mt-1 text-ink-soft" />
            <span>{t("langLocked")}</span>
          </p>
        ) : null}
        {settings && !settings.canTranslate && !locked ? (
          <p className="notice max-w-read type-hint" data-testid="menu-languages-not-set-up">
            {t("langNotSetUp")}
          </p>
        ) : null}
        {problem ? (
          <p className="max-w-read type-hint text-accent-ink" role="alert" data-testid="menu-languages-problem">
            {problem}
          </p>
        ) : null}
        {note ? (
          <p className="max-w-read type-hint text-accent-ink" role="status" data-testid="menu-languages-note">
            {note}
          </p>
        ) : null}
        {language ? (
          <LanguageNames
            language={language}
            names={names}
            locked={locked}
            canTranslate={settings?.canTranslate ?? false}
            filter={filter}
            onFilter={setFilter}
            selected={selected}
            onSelect={setSelected}
            replace={replace}
            onReplace={setReplace}
            discarding={discarding}
            onDiscarding={setDiscarding}
            busy={busy}
            onBack={() => openLanguage(null)}
            onTranslate={() => void translate()}
            onPublish={() => void publish()}
            onDiscard={() => void discard()}
            onSave={(name, value) => void save(name, value)}
          />
        ) : settings ? (
          <>
            <p className="type-hint text-ink-soft" data-testid="menu-languages-usage">
              {t("langUsage").replace("{used}", characters(settings.usedThisMonth)).replace("{limit}", characters(settings.monthlyLimit))}
            </p>
            <ul className="divide-y divide-rule border-y border-rule" data-testid="menu-languages-list">
              {MENU_LANGUAGES.map((code) => {
                const on = settings.languages.includes(code);
                const offered = settings.offered.includes(code);
                const progress = settings.progress.find((entry) => entry.language === code);
                return (
                  <li key={code} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3" data-testid="menu-language" data-language={code} data-on={on}>
                    <Switch
                      on={on}
                      disabled={locked || busy != null}
                      aria-label={t("langShowGuests").replace("{language}", t(LANGUAGE_NAME[code]))}
                      onClick={() => void switchLanguage(code, !on)}
                      data-testid="menu-language-switch"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <span lang={TAG[code]} className="type-sub">
                          {OWN_NAME[code]}
                        </span>
                        <span className="type-hint text-ink-soft">{t(LANGUAGE_NAME[code])}</span>
                      </span>
                      {progress && progress.names > 0 ? (
                        <span className="mt-0.5 block type-hint text-ink-soft" data-testid="menu-language-progress">
                          {t("langProgress").replace("{published}", String(progress.published)).replace("{names}", String(progress.names))}
                          {progress.drafts > 0 ? ` · ${t("langToPublish").replace("{n}", String(progress.drafts))}` : ""}
                        </span>
                      ) : null}
                    </span>
                    {on ? (
                      <Pill tone={offered ? "accent" : "quiet"} data-testid="menu-language-state">
                        {t(offered ? "langOffered" : "langWaiting")}
                      </Pill>
                    ) : null}
                    <Button type="button" variant="line" onClick={() => openLanguage(code)} data-testid="menu-language-open">
                      {t("langOpen")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : problem ? null : (
          <p className="text-ink-soft">{t("langChecking")}</p>
        )}
        {language ? null : (
          <div>
            <Button type="button" variant="ghost" onClick={close}>
              {t("aiClose")}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

function LanguageNames({
  language,
  names,
  locked,
  canTranslate,
  filter,
  onFilter,
  selected,
  onSelect,
  replace,
  onReplace,
  discarding,
  onDiscarding,
  busy,
  onBack,
  onTranslate,
  onPublish,
  onDiscard,
  onSave,
}: {
  language: MenuLanguage;
  names: MenuNames | null;
  locked: boolean;
  canTranslate: boolean;
  filter: NameFilter;
  onFilter: (filter: NameFilter) => void;
  selected: string[];
  onSelect: (keys: string[]) => void;
  replace: boolean;
  onReplace: (replace: boolean) => void;
  discarding: boolean;
  onDiscarding: (discarding: boolean) => void;
  busy: string | null;
  onBack: () => void;
  onTranslate: () => void;
  onPublish: () => void;
  onDiscard: () => void;
  onSave: (name: MenuName, value: string) => void;
}) {
  const { t } = useI18n();
  const all = names?.names ?? [];
  const shown = filterNames(all, filter);
  const count = (id: NameFilter) => filterNames(all, id).length;
  // Simplified Chinese from Chinese names needs no DeepL; the rest does.
  const canRun = !locked && (canTranslate || language === "zh_hans");
  return (
    <div className="grid gap-4" data-testid="menu-language-names" data-language={language}>
      <div>
        <Button type="button" variant="ghost" className="-ml-3" onClick={onBack} disabled={busy != null} data-testid="menu-language-back">
          <ArrowLeft aria-hidden className="size-4" />
          {t("langBack")}
        </Button>
      </div>
      {names == null ? (
        <p className="text-ink-soft">{t("langChecking")}</p>
      ) : all.length === 0 ? (
        <p className="text-ink-soft">{t("langNoMenu")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" data-testid="menu-language-actions">
            <Button type="button" variant="line" disabled={!canRun || busy != null} onClick={onTranslate} data-testid="menu-language-translate">
              {busy === "translate"
                ? t("langTranslating")
                : selected.length > 0
                  ? t("langTranslateSelected").replace("{n}", String(selected.length))
                  : t("langTranslateMissing")}
            </Button>
            <Button type="button" disabled={locked || busy != null || names.drafts === 0} onClick={onPublish} data-testid="menu-language-publish">
              {names.drafts > 0 ? t("langPublishCount").replace("{n}", String(names.drafts)) : t("langPublish")}
            </Button>
            {names.drafts > 0 && !discarding ? (
              <Button type="button" variant="ghost" disabled={locked || busy != null} onClick={() => onDiscarding(true)} data-testid="menu-language-discard">
                {t("langDiscard")}
              </Button>
            ) : null}
          </div>
          {discarding ? (
            <div className="notice flex max-w-read flex-wrap items-center gap-3" data-testid="menu-language-discard-sure">
              <span className="type-hint">{t("langDiscardSure")}</span>
              <Button type="button" variant="line" disabled={busy != null} onClick={onDiscard} data-testid="menu-language-discard-yes">
                {t("langDiscardYes")}
              </Button>
              <Button type="button" variant="ghost" disabled={busy != null} onClick={() => onDiscarding(false)}>
                {t("langDiscardKeep")}
              </Button>
            </div>
          ) : null}
          <label className="flex max-w-read cursor-pointer items-start gap-2">
            <input type="checkbox" className="mt-1 size-4 accent-accent" checked={replace} disabled={locked} onChange={(event) => onReplace(event.target.checked)} data-testid="menu-language-replace" />
            <span>
              <span className="block">{t("langReplaceEdits")}</span>
              <span className="block type-hint text-ink-soft">{t("langReplaceEditsHint")}</span>
            </span>
          </label>
          <Segmented label={t("langFilter")} className="max-w-full self-start overflow-x-auto" data-testid="menu-language-filter">
            {FILTERS.map((entry) => (
              <Segment key={entry.id} pressed={filter === entry.id} onClick={() => onFilter(entry.id)} className="whitespace-nowrap" data-testid={`menu-language-filter-${entry.id}`}>
                {t(entry.name)} <span className="text-ink-soft">{count(entry.id)}</span>
              </Segment>
            ))}
          </Segmented>
          {shown.length === 0 ? (
            <p className="border-y border-rule py-6 text-center text-ink-soft">{t("langEmpty")}</p>
          ) : (
            <ul className="divide-y divide-rule border-y border-rule" data-testid="menu-language-rows">
              {shown.map((name) => (
                <NameRow
                  key={`${name.key}|${shownName(name)}|${name.status}`}
                  name={name}
                  language={language}
                  locked={locked}
                  selected={selected.includes(name.key)}
                  onSelect={(on) => onSelect(on ? [...selected, name.key] : selected.filter((key) => key !== name.key))}
                  onSave={(value) => onSave(name, value)}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function NameRow({
  name,
  language,
  locked,
  selected,
  onSelect,
  onSave,
}: {
  name: MenuName;
  language: MenuLanguage;
  locked: boolean;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onSave: (value: string) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(shownName(name));
  const removed = name.draft === "";
  const status = removed ? t("langStatusRemoved") : t(name.status === "missing" ? "langStatusMissing" : name.status === "draft" ? "langStatusDraft" : "langStatusPublished");
  const commit = () => {
    if (value.trim() !== shownName(name)) onSave(value);
  };
  return (
    <li className="grid gap-2 py-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-x-3" data-testid="menu-name" data-key={name.key} data-status={name.status}>
      <input
        type="checkbox"
        className="hidden size-4 accent-accent sm:block"
        checked={selected}
        disabled={locked}
        aria-label={t("langSelect").replace("{text}", name.text)}
        onChange={(event) => onSelect(event.target.checked)}
        data-testid="menu-name-select"
      />
      <div className="flex min-w-0 items-start gap-2">
        <input
          type="checkbox"
          className="mt-1 size-4 shrink-0 accent-accent sm:hidden"
          checked={selected}
          disabled={locked}
          aria-label={t("langSelect").replace("{text}", name.text)}
          onChange={(event) => onSelect(event.target.checked)}
        />
        <div className="min-w-0">
          <p className={`break-words ${name.fromChinese ? "font-zh" : ""}`} data-testid="menu-name-text">
            {name.text}
          </p>
          <p className="type-hint text-ink-soft">
            {placesWords(name, t)}
            {name.fromChinese ? ` · ${t("langFromChinese")}` : ""}
          </p>
        </div>
      </div>
      <div className="grid gap-1">
        <input
          lang={TAG[language]}
          value={value}
          maxLength={MAX_MENU_NAME}
          disabled={locked}
          aria-label={t("langNameLabel").replace("{language}", t(LANGUAGE_NAME[language])).replace("{text}", name.text)}
          onChange={(event) => setValue(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className="field outline-none"
          data-testid="menu-name-input"
        />
        <span className="flex flex-wrap items-center gap-2">
          <Pill tone={name.status === "draft" ? "accent" : "quiet"} data-testid="menu-name-status">
            {status}
          </Pill>
          {name.by === "owner" ? <span className="type-hint text-ink-soft">{t("langByOwner")}</span> : null}
        </span>
      </div>
    </li>
  );
}
