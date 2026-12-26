"use client";

import { ArrowLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { lostCall } from "@/lib/ask-again";
import { cloudMessage, useI18n } from "@/lib/i18n";
import {
  danDrafts,
  discardMenuNames,
  fillSimplifiedChinese,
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
  settleNames,
  shownName,
  withName,
  type MenuLanguage,
  type MenuLanguageSettings,
  type MenuName,
  type MenuNames,
  type NameFilter,
} from "@/lib/menu-languages";
import { featureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import { LockIcon, usePlan } from "./pro-feature";
import { CouldNotLoad } from "./could-not-load";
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
 * languages guests can pick, and each language's names. Dan translates a
 * shop's names when it gives Dan its menu (RK, 10 Dec 2026): they arrive as
 * drafts, marked From Dan. The owner checks them, changes any, and
 * publishes; guests see published names only. Simplified Chinese can be
 * filled here from the Chinese names. On Basic it is all locked, and the
 * names are kept.
 */
export function MenuLanguagesDialog({
  open,
  onClose,
  start = null,
}: {
  open: boolean;
  onClose: () => void;
  /** Where it opens: a language's names with a filter on, from the note after an item is saved (DAN-137). Else the list. */
  start?: { language: MenuLanguage; filter: NameFilter } | null;
}) {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const url = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  const locked = featureState(usePlan(), "MENU_LANGUAGES") !== "open";
  const [settings, setSettings] = useState<MenuLanguageSettings | null>(null);
  const [language, setLanguage] = useState<MenuLanguage | null>(start?.language ?? null);
  const [names, setNames] = useState<MenuNames | null>(null);
  const [filter, setFilter] = useState<NameFilter>(start?.filter ?? "all");
  const [discarding, setDiscarding] = useState(false);
  const [busy, setBusy] = useState<"fill" | "publish" | "discard" | "switch" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // What could not be loaded (DAN-211, text 72), kept apart from what a button was refused: a call that was lost is asked again by itself.
  const [loadProblem, setLoadProblem] = useState<{ text: string; lost: object | null } | null>(null);
  const asking = useAskAgain(loadProblem?.lost ?? null);
  const [note, setNote] = useState<string | null>(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  // The names being saved, and what was typed into each box that did not save (DAN-211, text 89).
  const saving = useRef(new Map<string, Promise<boolean>>());
  const unsavedNow = useRef(new Map<string, string>());
  const [unsaved, setUnsaved] = useState<Record<string, string>>({});
  const markUnsaved = (key: string, value: string | null) => {
    if (value == null) unsavedNow.current.delete(key);
    else unsavedNow.current.set(key, value);
    setUnsaved(Object.fromEntries(unsavedNow.current));
  };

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
        if (!live) return;
        setSettings(next);
        setLoadProblem(null);
      })
      .catch((caught: unknown) => {
        if (live) setLoadProblem({ text: cloudMessage(caught, tRef.current), lost: lostCall(caught) ? {} : null });
      });
    return () => {
      live = false;
    };
  }, [open, url, token, asking.turn]);

  useEffect(() => {
    if (!open || !language || !url || !token) return;
    let live = true;
    getMenuNames({ url, token }, language)
      .then((next) => {
        if (!live) return;
        setNames(next);
        setLoadProblem(null);
      })
      .catch((caught: unknown) => {
        if (live) setLoadProblem({ text: cloudMessage(caught, tRef.current), lost: lostCall(caught) ? {} : null });
      });
    return () => {
      live = false;
    };
  }, [open, language, url, token, asking.turn]);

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
    setDiscarding(false);
    say(null);
    unsavedNow.current.clear();
    setUnsaved({});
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

  const saveName = (key: string, value: string): Promise<boolean> => {
    if (!language || locked) return Promise.resolve(false);
    const run = (async () => {
      try {
        const changed = await setMenuName(cloud, language, key, value);
        markUnsaved(key, null);
        setNames((list) => (list ? withName(list, changed) : list));
        say(t("langSaved"));
        return true;
      } catch {
        // Said beside its own box, where it stays until the name is saved: the top of a long list is out of sight.
        markUnsaved(key, value);
        return false;
      }
    })();
    saving.current.set(key, run);
    void run.finally(() => {
      if (saving.current.get(key) === run) saving.current.delete(key);
    });
    return run;
  };

  /** True when every box on the page is saved. Otherwise the page goes to the first that is not, and nothing more is done. */
  const allSaved = async () => {
    const left = await settleNames(() => [...saving.current.values()], () => [...unsavedNow.current.entries()], saveName);
    if (left == null) return true;
    const box = Array.from(document.querySelectorAll<HTMLElement>("[data-testid=menu-name]")).find((row) => row.dataset.key === left);
    box?.scrollIntoView({ block: "center" });
    box?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
    return false;
  };

  const fill = async () => {
    if (language !== "zh_hans" || busy || locked) return;
    setBusy("fill");
    say(null);
    try {
      if (!(await allSaved())) return;
      const done = await fillSimplifiedChinese(cloud);
      setNames(done.names);
      const lines = [];
      if (done.translated > 0) lines.push(t("langFilled").replace("{n}", String(done.translated)));
      if (done.untranslated > 0) lines.push(t("langNotFilled").replace("{n}", String(done.untranslated)));
      say(done.translated > 0 ? lines.join(" ") : [t("langNothingToFill"), ...lines].join(" "));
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
      // The name in a box when Publish is pressed is the one guests read: its saving is waited for.
      if (!(await allSaved())) return;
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
      if (!(await allSaved())) return;
      setNames(await discardMenuNames(cloud, language));
      setDiscarding(false);
      say(t("langDiscarded"));
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const title = language ? `${OWN_NAME[language]} · ${t(LANGUAGE_NAME[language])}` : t("langTitle");
  return (
    <Dialog open={open} title={title} onClose={close} full>
      <div className="grid gap-4" data-testid="menu-languages" data-state={locked ? "locked" : "open"}>
        {language ? null : <p className="max-w-read type-hint text-ink-soft">{t("langLede")}</p>}
        {locked ? (
          <p className="flex max-w-read items-start gap-2 notice type-hint" data-testid="menu-languages-locked">
            <LockIcon className="mt-1 text-ink-soft" />
            <span>{t("langLocked")}</span>
          </p>
        ) : null}
        {loadProblem?.lost ? (
          <CouldNotLoad className="max-w-read" message={loadProblem.text} again={asking.again} testId="menu-languages-load-failed" />
        ) : loadProblem ? (
          <p className="max-w-read type-hint text-accent-ink" role="alert" data-testid="menu-languages-load-failed">
            {loadProblem.text}
          </p>
        ) : null}
        {problem ? (
          <p className="max-w-read type-hint text-accent-ink" role="alert" data-testid="menu-languages-problem">
            {problem}
          </p>
        ) : null}
        {note ? (
          <p className="max-w-read notice-ok type-hint" role="status" data-testid="menu-languages-note">
            {note}
          </p>
        ) : null}
        {language ? (
          <LanguageNames
            language={language}
            names={names}
            locked={locked}
            filter={filter}
            onFilter={setFilter}
            discarding={discarding}
            onDiscarding={setDiscarding}
            busy={busy}
            onBack={() => openLanguage(null)}
            onFill={() => void fill()}
            onPublish={() => void publish()}
            onDiscard={() => void discard()}
            unsaved={unsaved}
            onSave={(name, value) => void saveName(name.key, value)}
          />
        ) : settings ? (
          <>
            <p className="max-w-read type-hint" data-testid="menu-languages-from-dan">
              {t("langDanTranslates")}
            </p>
            <ul className="list-card" data-testid="menu-languages-list">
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
                    {/* The language keeps its name whole: its state and Open go beneath where there is no room beside it (DAN-190). */}
                    <span className="min-w-0 grow basis-28">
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
                      <Pill tone={offered ? "ok" : "quiet"} data-testid="menu-language-state">
                        {t(offered ? "langOffered" : "langWaiting")}
                      </Pill>
                    ) : null}
                    <Button type="button" variant="neutral" onClick={() => openLanguage(code)} data-testid="menu-language-open">
                      {t("langOpen")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : problem || loadProblem ? null : (
          <p className="text-ink-soft">{t("langChecking")}</p>
        )}
        {language ? null : (
          <div>
            <Button type="button" variant="neutral" onClick={close}>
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
  filter,
  onFilter,
  discarding,
  onDiscarding,
  busy,
  onBack,
  onFill,
  onPublish,
  onDiscard,
  unsaved,
  onSave,
}: {
  language: MenuLanguage;
  names: MenuNames | null;
  locked: boolean;
  filter: NameFilter;
  onFilter: (filter: NameFilter) => void;
  discarding: boolean;
  onDiscarding: (discarding: boolean) => void;
  busy: string | null;
  onBack: () => void;
  onFill: () => void;
  onPublish: () => void;
  onDiscard: () => void;
  unsaved: Record<string, string>;
  onSave: (name: MenuName, value: string) => void;
}) {
  const { t } = useI18n();
  const all = names?.names ?? [];
  const shown = filterNames(all, filter);
  const count = (id: NameFilter) => filterNames(all, id).length;
  const fromDan = names ? danDrafts(names) : 0;
  // Dan translates once, at menu setup (RK, 10 Dec 2026): a name added or
  // changed on the menu since is the owner's to type, in each language.
  const missing = count("missing");
  return (
    <div className="grid gap-4" data-testid="menu-language-names" data-language={language}>
      <div>
        <Button type="button" variant="neutral" onClick={onBack} disabled={busy != null} data-testid="menu-language-back">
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
          {fromDan > 0 ? (
            <p className="notice max-w-read type-hint" data-testid="menu-language-from-dan">
              {t("langDanDrafts").replace("{n}", String(fromDan))}
            </p>
          ) : null}
          {missing > 0 && missing < all.length ? (
            <p className="notice max-w-read type-hint" data-testid="menu-language-missing">
              {t("langMissingHint").replace("{language}", t(LANGUAGE_NAME[language])).replace("{n}", String(missing))}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2" data-testid="menu-language-actions">
            {language === "zh_hans" ? (
              <Button type="button" variant="neutral" busy={busy === "fill"} busyWords={t("langFilling")} disabled={locked || (busy != null && busy !== "fill")} onClick={onFill} data-testid="menu-language-fill">
                {t("langFillChinese")}
              </Button>
            ) : null}
            <Button type="button" busy={busy === "publish"} disabled={locked || (busy != null && busy !== "publish")} why={names.drafts === 0 && t("whyNoDrafts")} onClick={onPublish} data-testid="menu-language-publish">
              {names.drafts > 0 ? t("langPublishCount").replace("{n}", String(names.drafts)) : t("langPublish")}
            </Button>
            {names.drafts > 0 && !discarding ? (
              <Button type="button" variant="neutral" disabled={locked || busy != null} onClick={() => onDiscarding(true)} data-testid="menu-language-discard">
                {t("langDiscard")}
              </Button>
            ) : null}
          </div>
          {discarding ? (
            <div className="notice flex max-w-read flex-wrap items-center gap-3" data-testid="menu-language-discard-sure">
              <span className="type-hint">{t("langDiscardSure")}</span>
              <Button type="button" variant="danger" busy={busy === "discard"} disabled={busy != null && busy !== "discard"} onClick={onDiscard} data-testid="menu-language-discard-yes">
                {t("langDiscardYes")}
              </Button>
              <Button type="button" variant="neutral" disabled={busy != null} onClick={() => onDiscarding(false)}>
                {t("langDiscardKeep")}
              </Button>
            </div>
          ) : null}
          {language === "zh_hans" ? <p className="max-w-read type-hint text-ink-soft">{t("langFillChineseHint")}</p> : null}
          <Segmented label={t("langFilter")} className="max-w-full self-start overflow-x-auto" data-testid="menu-language-filter">
            {FILTERS.map((entry) => (
              <Segment key={entry.id} pressed={filter === entry.id} onClick={() => onFilter(entry.id)} className="whitespace-nowrap" data-testid={`menu-language-filter-${entry.id}`}>
                {t(entry.name)} <span className="text-ink-soft">{count(entry.id)}</span>
              </Segment>
            ))}
          </Segmented>
          {shown.length === 0 ? (
            <p className="card px-6 py-10 text-center text-ink-soft">{t("langEmpty")}</p>
          ) : (
            <ul className="list-card" data-testid="menu-language-rows">
              {shown.map((name) => (
                <NameRow
                  key={`${name.key}|${shownName(name)}|${name.status}`}
                  name={name}
                  language={language}
                  locked={locked}
                  unsaved={unsaved[name.key]}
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
  unsaved,
  onSave,
}: {
  name: MenuName;
  language: MenuLanguage;
  locked: boolean;
  /** What was typed here and did not save: it stays in the box (DAN-211, text 89). */
  unsaved?: string;
  onSave: (value: string) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(unsaved ?? shownName(name));
  const removed = name.draft === "";
  const status = removed ? t("langStatusRemoved") : t(name.status === "missing" ? "langStatusMissing" : name.status === "draft" ? "langStatusDraft" : "langStatusPublished");
  const commit = () => {
    if (value.trim() !== shownName(name) || unsaved != null) onSave(value);
  };
  return (
    <li className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-x-3" data-testid="menu-name" data-key={name.key} data-status={name.status} data-unsaved={unsaved != null ? "true" : "false"}>
      <div className="min-w-0">
        <p className={`break-words ${name.fromChinese ? "font-zh" : ""}`} data-testid="menu-name-text">
          {name.text}
        </p>
        <p className="type-hint text-ink-soft">
          {placesWords(name, t)}
          {name.fromChinese ? ` · ${t("langFromChinese")}` : ""}
        </p>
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
          className="field"
          data-testid="menu-name-input"
        />
        {unsaved != null ? (
          <span className="flex flex-wrap items-center gap-2" role="alert" data-testid="menu-name-unsaved">
            <span className="type-hint text-accent-ink">{t("langNotSaved")}</span>
            <Button type="button" variant="neutral" onClick={() => onSave(value)} data-testid="menu-name-save-again">
              {t("langSaveAgain")}
            </Button>
          </span>
        ) : null}
        <span className={unsaved != null ? "hidden" : "flex flex-wrap items-center gap-2"}>
          <Pill tone={name.status === "draft" ? "accent" : "quiet"} data-testid="menu-name-status">
            {status}
          </Pill>
          {name.by === "owner" ? <span className="type-hint text-ink-soft">{t("langByOwner")}</span> : null}
          {name.by === "dan" ? (
            <span className="type-hint text-ink-soft" data-testid="menu-name-by-dan">
              {t("langByDan")}
            </span>
          ) : null}
        </span>
      </div>
    </li>
  );
}
