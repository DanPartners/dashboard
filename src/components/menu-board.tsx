"use client";

import { ArrowDown, ArrowUp, Clock, Image as ImageIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { askLeave, saveHeld, type Held } from "@/lib/unsaved";
import { countDrafts, descriptionTooLong, itemNumber, labelTooLong, nameTooLong, publishPatch, withCount } from "@/lib/drafts";
import { whyNotMarked } from "@/lib/back-on-sale";
import { isDanError } from "@/lib/errors";
import { formatPence, parsePoundsToPence, primaryName, secondaryName } from "@/lib/format";
import { ALLERGENS_GROUP, allergensOf, blankAllergens, blankLabels, carried, labels } from "@/lib/constraints";
import { kindOf } from "@/lib/flows";
import { useFormProblem } from "@/lib/form-problem";
import { messageForError, useI18n } from "@/lib/i18n";
import { ADD_PARAM, menuAddAsked } from "@/lib/menu-add";
import { showsTimedMenus, usesCatalogue } from "@/lib/shop-capabilities";
import { offSale, setsWith } from "@/lib/short";
import { useShop } from "@/lib/shop-context";
import { changedFields, entriesOnTop, same } from "@/lib/own-changes";
import type { Category, DanClient, MenuItem, MenuItemPatch } from "@/lib/types";
import { blankChoices, blankExtras, categoryExtras, checkOptions } from "@/lib/addons";
import { useUnsaved } from "./leave-guard";
import { AddonsSection, CategoryExtras, ItemExtras } from "./addons-section";
import { ConstraintPicker } from "./constraint-picker";
import { DishPhoto } from "./dish-photo";
import { fromOptionRows, OptionsEditor, toOptionRows, type GroupRow } from "./options-editor";
import { Button, buttonClass, Dialog, Hint, IconButton, PageTitle, Pill, Segment, Segmented, SelectField, TextArea, TextField, Toggle } from "./ui";
import { MailDan } from "./mail-dan";
import { ImportedDraftReview } from "./imported-drafts";
import { MenuImportDialog } from "./menu-import-dialog";
import { idleReading, readingNow, subscribeReading } from "@/lib/menu-import";
import { MenuLanguagesDialog } from "./menu-languages-dialog";
import { MenuWays } from "./menu-ways";
import { getMenuLanguages, LANGUAGE_NAME, languagesMissing, newNames, type MenuLanguage, type NameFilter } from "@/lib/menu-languages";
import { featureState } from "@/lib/plans";
import { ALL_CATEGORIES, activeTab, menuSections } from "@/lib/menu-tabs";
import { leftOf, readRemaining } from "@/lib/stock";
import { LockIcon, usePlan } from "./pro-feature";
import { PromoCodesSection } from "./promo-codes-section";
import { menusFor, nextText, type TimedMenus } from "@/lib/timed-menus";
import { timedMenusBuilt, useTimedMenus } from "@/lib/use-timed-menus";
import { TimedMenusDialog } from "./timed-menus-dialog";
import { ReadOnly, useVisitor, VisitorNote } from "./visitor-view";

/*
 * An item's row goes by the room its list has, not the window (DAN-190): the menu open or put away, the reading size and
 * the screen all change it. The switches sit beside the name and price while the name keeps about 7rem, and beneath them
 * with less: on a phone (DAN-78), and on a tablet held upright with the words enlarged. A photo sits with the switches, so
 * with one on the menu that takes more room; it is settled for the whole menu, so every tab's rows are alike.
 */
const ROW = {
  plain: {
    row: "@min-[30rem]:flex-nowrap",
    name: "@min-[30rem]:flex-1 @min-[30rem]:basis-0",
    switches: "@min-[20rem]:@max-[30rem]:pl-[3.25rem] @min-[30rem]:shrink-0 @min-[30rem]:flex-nowrap @min-[30rem]:gap-3",
  },
  photos: {
    row: "@min-[34rem]:flex-nowrap",
    name: "@min-[34rem]:flex-1 @min-[34rem]:basis-0",
    switches: "@min-[20rem]:@max-[34rem]:pl-[3.25rem] @min-[34rem]:shrink-0 @min-[34rem]:flex-nowrap @min-[34rem]:gap-3",
  },
};

/** How many of the extras and choices left blank the note over the menu names; the rest are counted. */
const BLANK_NAMED = 5;

export function MenuBoard() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const categories = shop.snapshot?.categories ?? [];
  const items = shop.snapshot?.items ?? [];
  // What an item carries, named from the shop's groups of constraints (DAN-69): allergens first.
  const groups = shop.snapshot?.constraints ?? [];
  const carriedNames = (item: MenuItem) => labels(carried(item), groups, locale);
  const shape = items.some((item) => item.photo) ? ROW.photos : ROW.plain;
  // The tab that is open (RK, 21 Dec 2026, DAN-185): All to begin with, which lists the whole menu.
  const [chosen, setChosen] = useState(ALL_CATEGORIES);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  // A demo's visitor looks at the menu: changing it is the owner's (DAN-111).
  const visitor = useVisitor();
  // The setup's items step opens the page with the way chosen there already up (DAN-220): typing starts with a category.
  const asked = menuAddAsked(useSearchParams()?.get(ADD_PARAM));
  const [opens] = useState(visitor ? null : asked);
  const [adding, setAdding] = useState(opens === "type" && categories.length > 0);
  const [arranging, setArranging] = useState(opens === "type" && categories.length === 0);
  const [importing, setImporting] = useState(opens === "import");
  // The word leaves the address once that is closed. Not sooner: the frame mounts a page behind its splash, and again when it shows it.
  const up = adding || arranging || importing;
  useEffect(() => {
    // `null`, and not the state already there: then Next's router would not hear of it, and would put the word back.
    if (asked && !up) window.history.replaceState(null, "", window.location.pathname);
  }, [asked, up]);
  const [importNote, setImportNote] = useState<string | null>(null);
  // A reading that failed while its window was away is told on the page (DAN-211, text 85).
  const readFailedAway = useSyncExternalStore(subscribeReading, readingNow, idleReading).state === "failed" && !importing;
  const [notice, setNotice] = useState<string | null>(null);
  // After a new or renamed item (DAN-137): the languages switched on still missing names, for the owner to type.
  const [missing, setMissing] = useState<MenuLanguage[]>([]);
  const say = (message: string | null, languagesToType: MenuLanguage[] = []) => {
    setNotice(message);
    setMissing(languagesToType);
  };
  // A row's button that did not get through (DAN-211, text 39): said in red under its item, not in the green note at the page's top.
  // Gone at the next tap, or once the item is as it was meant to be all the same.
  const [failed, setFailed] = useState<Record<string, { patch: MenuItemPatch; error: unknown }>>({});
  const change = (item: MenuItem, patch: MenuItemPatch) => {
    say(null);
    setFailed((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== item.id)));
    void shop.updateItem(item.id, patch).catch((error: unknown) => setFailed((current) => ({ ...current, [item.id]: { patch, error } })));
  };
  const failedOn = (item: MenuItem) => {
    const wrong = failed[item.id];
    if (!wrong) return null;
    const { soldOut, draft } = wrong.patch;
    return (soldOut === undefined || item.soldOut === soldOut) && (draft === undefined || Boolean(item.draft) === draft) ? null : wrong;
  };
  // How many are left (DAN-138): Dan Pro's. On Basic a count set earlier is not used, so not shown.
  const plan = usePlan();
  const counting = featureState(plan, "STOCK_COUNTS") === "open";
  // Menu languages (DAN-137): Dan Pro's. On Basic the tool opens locked.
  const [languages, setLanguages] = useState(false);
  // Where Languages opens: from the note, one language's missing names; else the list. Opened afresh each time.
  const [languagesStart, setLanguagesStart] = useState<{ language: MenuLanguage; filter: NameFilter } | null>(null);
  const [languagesOpened, setLanguagesOpened] = useState(0);
  const openLanguages = (start: { language: MenuLanguage; filter: NameFilter } | null) => {
    setLanguagesStart(start);
    setLanguagesOpened((count) => count + 1);
    setLanguages(true);
  };
  const languagesLocked = featureState(plan, "MENU_LANGUAGES") !== "open";
  // Menus by time of day (DAN-166): Dan Pro's. On Basic the tool opens locked; a cloud from before them has no tool.
  const timed = useTimedMenus(plan);
  const [timing, setTiming] = useState(false);
  const kind = kindOf(shop.snapshot?.ordering.shopType, shop.snapshot?.ordering.settings ?? { table: false });
  const catalogue = usesCatalogue(kind);
  // An e-commerce shop has the tool while it has any (DAN-201), and until the dialog where the last one went is closed.
  const timedOffered = timedMenusBuilt(plan) && (showsTimedMenus(kind, (timed.menus?.menus.length ?? 0) > 0) || timing);
  // In use: what is not served now is marked, for the owner and a demo's visitor alike.
  const serving = timed.menus?.on ? timed.menus : null;
  // The chosen category's tab, or All once that category has gone.
  const tab = activeTab(categories, chosen);
  const all = tab === ALL_CATEGORIES;
  const drafts = countDrafts(items);
  // Items whose allergens nobody has filled in (DAN-211, text 55): counted, with a way to them, and nothing is stopped. Not where the shop does not ask about allergens.
  const asksAllergens = groups.some((group) => group.id === ALLERGENS_GROUP && group.on !== false);
  const blank = useMemo(() => (asksAllergens ? blankAllergens(shop.snapshot?.items ?? []) : []), [asksAllergens, shop.snapshot?.items]);
  // And the ones that come ready packed with nothing typed from their label (DAN-311).
  const unlabelled = useMemo(() => blankLabels(shop.snapshot?.items ?? []), [shop.snapshot?.items]);
  // Which of the two the owner looks at alone. Once the last of them is filled in, the menu is whole again, and stays so when another comes.
  const [only, setOnly] = useState<"allergens" | "labels" | null>(null);
  const alone = only === "allergens" ? blank : only === "labels" ? unlabelled : null;
  const shown = alone && alone.length > 0 ? alone : null;
  if (only && !shown) setOnly(null);
  // The extras and the choices left blank, by name: a customer reads "not given" for one they take (DAN-310).
  const blankParts = asksAllergens
    ? [
        ...blankExtras(shop.snapshot?.addons ?? []).map((addon) => primaryName(addon.nameEn, addon.nameZh, locale)),
        ...blankChoices(items).map(({ item, choice }) => {
          const on = primaryName(item.nameEn, item.nameZh, locale);
          return `${primaryName(choice.nameEn, choice.nameZh, locale)}${locale === "en" ? ` (${on})` : `（${on}）`}`;
        }),
      ]
    : [];
  const moreParts = blankParts.length - BLANK_NAMED;
  const blankNames = `${blankParts.slice(0, BLANK_NAMED).join(t("langListJoin"))}${moreParts > 0 ? `${locale === "en" ? " " : "，"}${t("actMore").replace("{n}", String(moreParts))}` : ""}`;
  const sections = useMemo(
    () => menuSections(shop.snapshot?.categories ?? [], shown ?? shop.snapshot?.items ?? [], shown ? ALL_CATEGORIES : tab),
    [tab, shown, shop.snapshot?.categories, shop.snapshot?.items],
  );

  // The page takes the whole width (RK, 20 Dec 2026, DAN-177): the items are the main column, and the
  // charges and promo codes are cards in a rail beside it. Where the page is too narrow for both, the
  // rail goes under the items. Measured on the page itself, so the side menu opening and closing counts.
  return (
    <div className="@container" data-testid="menu-page">
      <PageTitle title={t(catalogue ? "catalogueTitle" : "menuTitle")} gloss={t(catalogue ? "navCatalogueZh" : "navMenuZh")} />
      <VisitorNote className="mb-4" />
      <div className="grid gap-section @4xl:grid-cols-[minmax(0,1fr)_22rem] @4xl:items-start @4xl:gap-x-8 @6xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0" data-testid="menu-main">
      {drafts > 0 ? (
        <p className="mb-4 max-w-form notice-bad type-hint" role="status" data-testid="menu-drafts-notice">
          {withCount(t(drafts === 1 ? "menuDraftsNoticeOne" : "menuDraftsNotice"), drafts)}
        </p>
      ) : null}
      {blank.length > 0 && !visitor ? (
        <div className="mb-4 flex max-w-form flex-wrap items-center gap-x-4 gap-y-2 notice type-hint" role="status" data-testid="menu-allergens-blank">
          <span>{withCount(t(blank.length === 1 ? "menuAllergensBlankOne" : "menuAllergensBlank"), blank.length)}</span>
          <Button type="button" variant="neutral" aria-pressed={only === "allergens"} onClick={() => setOnly(only === "allergens" ? null : "allergens")} data-testid="menu-allergens-blank-show">
            {t(only === "allergens" ? "menuAllergensBlankAll" : "menuAllergensBlankShow")}
          </Button>
        </div>
      ) : null}
      {unlabelled.length > 0 && !visitor ? (
        <div className="mb-4 flex max-w-form flex-wrap items-center gap-x-4 gap-y-2 notice type-hint" role="status" data-testid="menu-labels-blank">
          <span>{withCount(t(unlabelled.length === 1 ? "menuLabelsBlankOne" : "menuLabelsBlank"), unlabelled.length)}</span>
          <Button type="button" variant="neutral" aria-pressed={only === "labels"} onClick={() => setOnly(only === "labels" ? null : "labels")} data-testid="menu-labels-blank-show">
            {t(only === "labels" ? "menuAllergensBlankAll" : "menuAllergensBlankShow")}
          </Button>
        </div>
      ) : null}
      {blankParts.length > 0 && !visitor ? (
        <p className="mb-4 max-w-form notice type-hint" role="status" data-testid="menu-extras-blank">
          {withCount(t(blankParts.length === 1 ? "menuExtrasBlankOne" : "menuExtrasBlank"), blankParts.length).replace("{names}", () => blankNames)}
        </p>
      ) : null}
      {visitor ? null : <ImportedDraftReview notice={importNote} problem={readFailedAway ? t("importReadFailed") : null} />}
      {visitor ? null : (
        <div className="mb-4 flex flex-wrap gap-2" data-testid="menu-tools">
          {categories.length > 0 ? (
            <Button type="button" variant="accent" onClick={() => setAdding(true)}>
              {t("menuAddDish")}
            </Button>
          ) : null}
          <Button type="button" variant="neutral" onClick={() => setArranging(true)}>
            {categories.length > 0 ? t("menuEditCategories") : t("menuAddCategory")}
          </Button>
          {timedOffered ? (
            <Button type="button" variant="neutral" onClick={() => setTiming(true)} data-testid="timed-menus-open">
              {timed.state !== "open" ? <LockIcon /> : null}
              {t("timedTitle")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="neutral"
            onClick={() => {
              setImportNote(null);
              setImporting(true);
            }}
            data-testid="menu-import-open"
          >
            {t("importButton")}
          </Button>
          <Button type="button" variant="neutral" onClick={() => openLanguages(null)} data-testid="menu-languages-open">
            {languagesLocked ? <LockIcon /> : null}
            {t("langButton")}
          </Button>
        </div>
      )}
      {visitor ? null : (
        <MenuLanguagesDialog
          key={languagesOpened}
          open={languages}
          start={languagesStart}
          onClose={() => {
            setLanguages(false);
            // Whatever was typed there, the note has had its say.
            setMissing([]);
          }}
        />
      )}
      {visitor || !timedOffered ? null : <TimedMenusDialog open={timing} onClose={() => setTiming(false)} menus={timed.menus} state={timed.state} onChange={timed.set} failed={timed.failed} again={timed.again} />}
      {visitor ? null : (
        <MenuImportDialog
          open={importing}
          onClose={() => setImporting(false)}
          onSaved={() => {
            setImporting(false);
            setImportNote(t("importReady"));
          }}
        />
      )}
      {notice ? (
        <p className={`${missing.length > 0 ? "mb-2" : "mb-4"} max-w-form notice-ok type-hint`} role="status" data-testid="menu-notice">
          {notice}
        </p>
      ) : null}
      {missing.length > 0 ? (
        <div className="mb-4 flex max-w-form flex-wrap items-center gap-x-3 gap-y-2 notice type-hint" data-testid="menu-languages-missing">
          <span>{t("langItemMissing").replace("{languages}", missing.map((code) => t(LANGUAGE_NAME[code])).join(t("langListJoin")))}</span>
          <Button
            type="button"
            variant="neutral"
            onClick={() => openLanguages(missing.length === 1 ? { language: missing[0], filter: "missing" } : null)}
            data-testid="menu-languages-missing-open"
          >
            {t("langItemOpen")}
          </Button>
        </div>
      ) : null}
      {serving?.nothing ? (
        <p className="mb-4 max-w-form notice-bad type-hint" role="status" data-testid="timed-nothing">
          {t("timedNothing")}
          {serving.next ? ` ${nextText(serving.next, t, locale)}` : ""}
        </p>
      ) : null}
      {categories.length === 0 ? (
        <div className="mt-6" data-testid="menu-empty">
          <p className="mb-3 type-section">{t("menuEmptyTitle")}</p>
          {visitor ? null : (
            <MenuWays
              onImport={() => {
                setImportNote(null);
                setImporting(true);
              }}
              onType={() => setArranging(true)}
            />
          )}
        </div>
      ) : (
        <>
          {/* The categories are tabs over the items (RK, 21 Dec 2026, DAN-185): All first, then one for each.
              The open one is raised (DAN-191). On a phone the strip scrolls, fading at
              the edge; wider, every category is in sight (DAN-113). */}
          <div className="flex gap-1 max-md:-my-1 max-md:scroll-fade max-md:py-1 md:flex-wrap" data-testid="menu-categories">
            <button type="button" aria-pressed={all} className={MENU_TAB} onClick={() => setChosen(ALL_CATEGORIES)} data-testid="menu-tab-all">
              {t("menuTabAll")}
            </button>
            {categories.map((category) => (
              <button type="button" key={category.id} aria-pressed={category.id === tab} className={MENU_TAB} onClick={() => setChosen(category.id)}>
                <span>{primaryName(category.nameEn, category.nameZh, locale)}</span>
                <span className="ml-2 font-zh text-sm">{secondaryName(category.nameEn, category.nameZh, locale)}</span>
                {serving?.notServed.includes(category.id) ? (
                  <>
                    <Clock aria-hidden className="ml-2 inline-block size-4 align-[-0.15em] text-ink-soft" data-testid="category-not-served" />
                    <span className="sr-only">{t("timedNotNow")}</span>
                  </>
                ) : null}
              </button>
            ))}
          </div>
          {serving && !all ? <CategoryServed categoryId={tab} serving={serving} /> : null}
          {all && sections.length === 0 ? (
            <p className="mt-3 card px-6 py-10 text-center text-ink-soft" data-testid="menu-all-empty">
              {t("menuAllEmpty")}
            </p>
          ) : null}
          {!all && sections.every((section) => section.items.length === 0) ? (
            <p className="mt-3 card px-6 py-10 text-center text-ink-soft" data-testid="category-empty">
              {t("menuCategoryEmpty")}
            </p>
          ) : null}
          {sections.map(({ category, items: listed }) => (
          <section key={category.id} className={listed.length > 0 ? "mt-3 card px-card py-2" : undefined} data-testid="menu-section" data-category={category.nameEn}>
          {all ? (
            <h2 className="flex items-baseline gap-2 pt-3 pb-1">
              <span className="type-section">{primaryName(category.nameEn, category.nameZh, locale)}</span>
              <span className="font-zh text-sm text-ink-soft">{secondaryName(category.nameEn, category.nameZh, locale)}</span>
              {serving?.notServed.includes(category.id) ? (
                <Pill className="ml-1 self-center">
                  {t("timedNotNow")}
                </Pill>
              ) : null}
            </h2>
          ) : null}
          <ul className="@container divide-y divide-rule-faint">
            {listed.map((item) => {
              // A set that cannot be made reads as sold out, and names the dish it waits for (DAN-261). Its switch stays the owner's.
              const soldOut = offSale(item, shop.snapshot?.shortSets);
              const short = item.soldOut ? undefined : shop.snapshot?.shortSets?.find((set) => set.number === item.number);
              const waitsFor = short ? items.find((entry) => entry.number === short.short) : undefined;
              const wrong = failedOn(item);
              return (
              <li key={item.id}>
                <div className={`flex flex-wrap items-start gap-x-3 gap-y-1 py-3 ${shape.row}`} data-testid="menu-row">
                  <button
                    type="button"
                    className={`min-w-0 basis-full cursor-pointer text-left disabled:cursor-default ${shape.name}`}
                    onClick={() => setEditing(item)}
                    disabled={visitor}
                    data-testid="menu-row-open"
                  >
                    {/* Off sale, its name and price are faded: not its buttons, which work, nor what is said of it (DAN-211, text 39). */}
                    <span className={`flex items-baseline gap-2 @min-[20rem]:gap-3 ${soldOut ? "opacity-70" : ""}`}>
                      <span className="min-w-8 shrink-0 font-display text-xl text-accent-ink @min-[20rem]:w-10">{item.number}</span>
                      <span className={soldOut ? "line-through" : undefined}>{primaryName(item.nameEn, item.nameZh, locale)}</span>
                      <span className="ml-auto font-display tabular-nums @min-[20rem]:pl-3">{formatPence(item.pricePence)}</span>
                    </span>
                    <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 pl-10 @min-[20rem]:pl-[3.25rem] type-hint text-ink-soft">
                      <span className={`font-zh ${soldOut ? "opacity-70" : ""}`}>{secondaryName(item.nameEn, item.nameZh, locale)}</span>
                      {item.draft ? (
                        <Pill tone="accent" data-testid="draft-badge">
                          {t("menuDraft")}
                        </Pill>
                      ) : null}
                      {soldOut ? <Pill tone="accent">{t("menuSoldOut")}</Pill> : null}
                      {!soldOut && leftOf(item, counting) !== null ? (
                        <Pill data-testid="dish-left">{withCount(t("menuLeft"), leftOf(item, counting) ?? 0)}</Pill>
                      ) : null}
                    </span>
                    {item.draft ? (
                      <span className="mt-1 block pl-10 @min-[20rem]:pl-[3.25rem] type-hint text-ink-soft" data-testid="draft-note">
                        {t("menuDraftNote")}
                      </span>
                    ) : null}
                    {short && waitsFor ? (
                      <span className="mt-1 block pl-10 @min-[20rem]:pl-[3.25rem] type-hint text-ink-soft" data-testid="set-short">
                        {waitsFor.number} {primaryName(waitsFor.nameEn, waitsFor.nameZh, locale)} · {t(short.reason === "OFF_MENU" ? "menuDraft" : "menuSoldOut")}
                      </span>
                    ) : null}
                    {carriedNames(item).length > 0 ? (
                      <span className="mt-1 block pl-10 @min-[20rem]:pl-[3.25rem] type-hint text-ink-soft" data-testid="dish-constraints">
                        {carriedNames(item).join(" · ")}
                      </span>
                    ) : null}
                    {(item.options?.length ?? 0) > 0 ? (
                      <span className="mt-1 block pl-10 @min-[20rem]:pl-[3.25rem] type-hint text-ink-soft" data-testid="dish-options">
                        {t("optionsTitle")}: {item.options!.map((group) => primaryName(group.nameEn, group.nameZh, locale)).join(" · ")}
                      </span>
                    ) : null}
                  </button>
                  <div className={`flex min-w-0 flex-wrap items-start gap-2 ${shape.switches}`}>
                  <DishPhoto photo={item.photo} size="thumb" className="mt-1 size-control shrink-0 rounded-small" />
                  {visitor ? null : (
                    <Button
                      type="button"
                      variant="neutral"
                      size="sm"
                      className="mt-1 min-w-24"
                      data-testid="publish-toggle"
                      aria-label={`${item.draft ? t("menuPublish") : t("menuUnpublish")} ${item.number} ${item.nameEn}`}
                      onClick={() => change(item, publishPatch(item))}
                    >
                      {item.draft ? t("menuPublish") : t("menuUnpublish")}
                    </Button>
                  )}
                  <button
                    type="button"
                    role="switch"
                    disabled={visitor}
                    aria-checked={!item.soldOut}
                    aria-label={`${item.number} ${item.nameEn}`}
                    className={`${buttonClass(item.soldOut ? "accent" : "neutral", "sm")} mt-1 min-w-16`}
                    onClick={() => change(item, { soldOut: !item.soldOut })}
                  >
                    {t(item.soldOut ? (catalogue ? "actAvailableAgain" : "actSoldOutOff") : "menuMarkSoldOut")}
                  </button>
                  </div>
                </div>
                {wrong ? (
                  <p className="pb-3 pl-10 @min-[20rem]:pl-[3.25rem] type-hint text-accent-ink" role="alert" data-testid="menu-row-failed">
                    {whyNotMarked(wrong.error, wrong.patch, t)}
                  </p>
                ) : null}
                {/* Off the menu, and every set it is part of with it: said for as long as it is so (DAN-261). */}
                {item.draft && !visitor
                  ? setsWith(item, items).map((set) => (
                      <p key={set.id} className="pb-3 pl-10 @min-[20rem]:pl-[3.25rem] type-hint" role="status" data-testid="draft-in-set">
                        {t("menuSetUsesDish").replace("{name}", () => `${set.number} ${primaryName(set.nameEn, set.nameZh, locale)}`)}
                      </p>
                    ))
                  : null}
              </li>
              );
            })}
          </ul>
          </section>
          ))}
        </>
      )}
      </div>
      {/* A gap, not a margin: a visitor's cards are each inside a read-only box, which has none. */}
      <aside aria-label={t("menuRailLabel")} className="flex max-w-list flex-col gap-4 @4xl:max-w-none" data-testid="menu-rail">
        <ReadOnly>
          <AddonsSection />
        </ReadOnly>
        {/* Dan Pro: promo codes (DAN-67), under the charges and discounts. A demo's visitor looks. */}
        <ReadOnly>
          <PromoCodesSection />
        </ReadOnly>
      </aside>
      </div>
      {editing ? (
        <DishForm
          key={editing.id}
          item={editing}
          categoryId={editing.categoryId}
          onClose={() => setEditing(null)}
          onDone={(done) => {
            setEditing(null);
            say(done.message, done.missing);
          }}
        />
      ) : null}
      {adding && categories.length > 0 ? (
        <DishForm
          item={null}
          categoryId={all ? categories[0].id : tab}
          nextNumber={nextFreeNumber(items)}
          onClose={() => setAdding(false)}
          onDone={(done) => {
            setAdding(false);
            say(done.message, done.missing);
            // From a category's tab, follow the new item to where it went. All already shows it.
            if (done.categoryId && !all) setChosen(done.categoryId);
          }}
        />
      ) : null}
      {arranging ? <CategoriesDialog onClose={() => setArranging(false)} /> : null}
    </div>
  );
}

/**
 * One of the Menu page's tabs (DAN-185): a full 44px tap, the words in soft ink until it is open, and the
 * open one raised (DAN-191), so it does not rest on colour alone.
 */
const MENU_TAB =
  "flex h-control shrink-0 cursor-pointer items-center rounded-control px-4 whitespace-nowrap text-ink-soft transition-[background-color,color,box-shadow] duration-150 hover:bg-tint-1 hover:text-ink active:bg-tint-2 aria-pressed:bg-paper-raised aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-knob";

/** When the chosen category is served (DAN-166): the menus it is on, or all day; and whether guests can order it now. */
function CategoryServed({ categoryId, serving }: { categoryId: string; serving: TimedMenus }) {
  const { t, locale } = useI18n();
  const on = menusFor(categoryId, serving.menus);
  const notNow = serving.notServed.includes(categoryId);
  return (
    <p className="mt-3 flex flex-wrap items-center gap-2 px-1 type-hint text-ink-soft" data-testid="category-served" data-served={!notNow}>
      <span>{on.length > 0 ? t("timedMenusOf").replace("{menus}", on.map((menu) => primaryName(menu.nameEn, menu.nameZh, locale)).join(" · ")) : t("timedAllDay")}</span>
      {notNow ? (
        <Pill data-testid="category-not-now">
          {t("timedNotNow")}
        </Pill>
      ) : null}
    </p>
  );
}

/** The number after the highest on the menu, or the first gap once 999 is taken. */
export function nextFreeNumber(items: Pick<MenuItem, "number">[]): number {
  const used = new Set(items.map((item) => item.number));
  const after = Math.max(0, ...used) + 1;
  if (after <= 999) return after;
  for (let number = 1; number <= 999; number += 1) if (!used.has(number)) return number;
  return 999;
}

const FIELD_LABEL = "type-label text-ink-soft";

/** Adds an item (`item` null) or edits one. The owner can also remove an item here. */
/** The sections of an item's editor, one on the page at a time (DAN-77). */
const ITEM_SECTIONS = ["basics", "options", "extras", "carries", "photo"] as const;
type ItemSection = (typeof ITEM_SECTIONS)[number];
const ITEM_SECTION_NAME = { basics: "itemBasics", options: "itemOptions", extras: "extrasTitle", carries: "itemCarries", photo: "menuPhoto" } as const;

function DishForm({
  item,
  categoryId: startCategory,
  nextNumber,
  onClose,
  onDone,
}: {
  item: MenuItem | null;
  categoryId: string;
  nextNumber?: number;
  onClose: () => void;
  /** What to say on the Menu page; with the languages still missing names after a new name (DAN-137). */
  onDone: (done: { message: string; categoryId?: string; missing?: MenuLanguage[] }) => void;
}) {
  const { t } = useI18n();
  const shop = useShop();
  const categories = shop.snapshot?.categories ?? [];
  const [number, setNumber] = useState(String(item?.number ?? nextNumber ?? 1));
  const [nameEn, setNameEn] = useState(item?.nameEn ?? "");
  const [nameZh, setNameZh] = useState(item && item.nameZh !== item.nameEn ? item.nameZh : "");
  const [price, setPrice] = useState(item ? (item.pricePence / 100).toFixed(2) : "");
  const [categoryId, setCategoryId] = useState(startCategory);
  const [descriptionEn, setDescriptionEn] = useState(item?.descriptionEn ?? "");
  // Everything it carries, from any of the shop's groups of constraints (DAN-69): its allergens too.
  const groups = shop.snapshot?.constraints ?? [];
  const [constraints, setConstraints] = useState<string[]>(() => (item ? carried(item) : []));
  // "None of the 14" (DAN-211, text 55): the owner's own statement. Never for a set meal while one of its parts is blank.
  const [none, setNone] = useState(item?.noAllergens === true);
  const partBlank = item?.kind === "set" && blankAllergens([{ ...item, noAllergens: false, allergens: [], constraints: [] }, ...(shop.snapshot?.items ?? []).filter((entry) => entry.id !== item.id)]).some((entry) => entry.id === item.id);
  const saysNone = none && !partBlank && allergensOf(constraints).length === 0;
  // A new name or new parts may be a new recipe: the tick is left as it is, and the owner is asked to look.
  const renamed = Boolean(item) && (nameEn.trim() !== item!.nameEn || (nameZh.trim() || nameEn.trim()) !== item!.nameZh);
  // Food or drink its maker packed, and what its label says (DAN-311). A cloud from before it is asked nothing.
  const asksLabel = !item || item.readyPacked !== undefined;
  const [readyPacked, setReadyPacked] = useState(item?.readyPacked ?? false);
  const [labelText, setLabelText] = useState(item?.labelText ?? "");
  const [soldOut, setSoldOut] = useState(item?.soldOut ?? false);
  // How many are left (DAN-138): Dan Pro's, set apart from the rest of the item.
  const plan = usePlan();
  const counting = featureState(plan, "STOCK_COUNTS") === "open";
  // Menu languages (DAN-137): Dan translated once, at setup, so a new name is the owner's to type in each language.
  const translating = featureState(plan, "MENU_LANGUAGES") === "open";
  const session = shop.persisted.session;
  const leftBefore = item ? leftOf(item, true) : null;
  const [remaining, setRemaining] = useState(leftBefore === null ? "" : String(leftBefore));
  const [optionRows, setOptionRows] = useState<GroupRow[]>(() => toOptionRows(item?.options ?? []));
  // The item as it was when this form opened (DAN-211, text 35): Save sends only what differs from it.
  const [opened] = useState(() =>
    item
      ? {
          fields: {
            number: item.number,
            nameEn: item.nameEn,
            nameZh: item.nameZh !== item.nameEn ? item.nameZh : "",
            pricePence: item.pricePence,
            categoryId: startCategory,
            descriptionEn: item.descriptionEn ?? "",
            soldOut: item.soldOut ?? false,
            readyPacked: item.readyPacked ?? false,
            labelText: item.labelText ?? "",
          },
          constraints: carried(item),
          optionRows: toOptionRows(item.options ?? []),
        }
      : null,
  );
  const trouble = useFormProblem();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  // What is typed here is asked about before Cancel, Escape or the browser's Back drop it (DAN-211, text 25). Back closes the form
  // and shows the Menu page. The extras have a Save of their own: what is typed in them is held for the big Save.
  const typedNow = { number, nameEn, nameZh, price, categoryId, descriptionEn, constraints, none, readyPacked, labelText, soldOut, remaining, optionRows };
  const [typedFirst] = useState(typedNow);
  const dirty = !same(typedFirst, typedNow);
  const held = useRef<Held>(new Map());
  const close = () =>
    void askLeave(dirty || held.current.size > 0).then((yes) => {
      if (yes) onClose();
    });
  useUnsaved(dirty, onClose);
  // One section of the item on the page at a time (RK, 30 Nov 2026, DAN-77). A set meal has no options; a new item no photo yet.
  const sections = ITEM_SECTIONS.filter((entry) => (entry !== "options" || item?.kind !== "set") && (entry !== "carries" || groups.length > 0));
  const [section, setSection] = useState<ItemSection>("basics");

  /** After a save that gave the menu a new name: the languages switched on still missing names. Nothing if the cloud cannot say. */
  async function languagesToType(): Promise<MenuLanguage[]> {
    if (!session?.serverUrl || !session.token) return [];
    try {
      return languagesMissing(await getMenuLanguages({ url: session.serverUrl, token: session.token }));
    } catch {
      return [];
    }
  }

  const fail = (caught: unknown) => {
    const code = isDanError(caught) ? caught.code : undefined;
    trouble.say(messageForError(code, t, caught instanceof Error ? caught.message : undefined));
    setBusy(false);
  };

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const pricePence = parsePoundsToPence(price);
    // Each box says what is wrong with it, before anything is sent (DAN-211, text 36): the first that is wrong, in the order they stand.
    const typedNumber = itemNumber(number);
    const long = nameTooLong(nameEn, nameZh);
    const wrong: [string, string] | null =
      typedNumber === null
        ? [t("menuNumberRange"), "dish-number"]
        : pricePence === null
          ? // Only the price is wrong: how to write one. With no name either, the sentence that names both.
            [t(nameEn.trim() || nameZh.trim() ? "menuPriceHow" : "menuInvalid"), "dish-price"]
          : !nameEn.trim() && !nameZh.trim()
            ? [t("menuInvalid"), "dish-name"]
            : long
              ? [t("menuNameLong"), long === "en" ? "dish-name" : "dish-name-zh"]
              : descriptionTooLong(descriptionEn)
                ? [t("menuDescriptionLong"), "dish-note"]
                : null;
    if (wrong || typedNumber === null || pricePence === null) {
      // The page that can put it right.
      setSection("basics");
      if (wrong) trouble.say(wrong[0], wrong[1]);
      return;
    }
    const parsedNumber = typedNumber;
    if (readyPacked && labelTooLong(labelText)) {
      setSection("carries");
      trouble.say(t("errLabelText"), "dish-label");
      return;
    }
    // The options are checked here as the server will check them, so the owner is told at once what is wrong.
    const typed = fromOptionRows(optionRows);
    if (!typed) {
      setSection("options");
      trouble.say(t("optionsInvalid"));
      return;
    }
    let options;
    try {
      options = checkOptions({ kind: item?.kind ?? "item", pricePence }, typed);
    } catch {
      const named = typed.every((group) => (group.nameEn.trim() || group.nameZh.trim()) && group.choices.length > 0 && group.choices.every((choice) => choice.nameEn.trim() || choice.nameZh.trim()));
      setSection("options");
      trouble.say(t(named ? "errBadOptions" : "optionsInvalid"));
      return;
    }
    const wantedLeft = counting ? readRemaining(remaining) : null;
    if (wantedLeft === undefined) {
      setSection("basics");
      trouble.say(t("menuRemainingInvalid"), "dish-remaining");
      return;
    }
    // An item that has no options, and had none, says nothing of them: the cloud has always understood that.
    const withOptions = options.length > 0 || (item?.options?.length ?? 0) > 0 ? { options } : {};
    setBusy(true);
    trouble.clear();
    // The extras that are typed are saved first (RK, 24 Dec 2026; DAN-211, text 25): refused, the form stays open on Extras with the reason.
    if (!(await saveHeld(held.current))) {
      setSection("extras");
      setBusy(false);
      return;
    }
    try {
      if (item) {
        // Only what was changed in this form: a new price leaves a dish that sold out meanwhile sold out, and another device's
        // new name or price alone. The allergens are one list: the ticks changed here go on top of the item as the menu has it now.
        // The words of a label that is not on the page are left as they are.
        const patch: MenuItemPatch = opened
          ? changedFields(opened.fields, { number: parsedNumber, nameEn, nameZh, pricePence, categoryId, descriptionEn, soldOut, readyPacked, labelText: readyPacked ? labelText : opened.fields.labelText })
          : {};
        // An item with one name for both languages: a new name is both of them, as before.
        if ("nameEn" in patch && nameZh === "") patch.nameZh = nameZh;
        if (opened && !same(opened.constraints, constraints)) {
          const now = shop.snapshot?.items.find((entry) => entry.id === item.id) ?? item;
          patch.constraints = entriesOnTop(carried(now), opened.constraints, constraints);
        }
        // "No allergens" goes with the list it speaks of: sent when it or the list was changed here, and never beside an allergen another device has added meanwhile.
        if (patch.constraints || saysNone !== (item.noAllergens === true)) patch.noAllergens = saysNone && allergensOf(patch.constraints ?? constraints).length === 0;
        if (opened && !same(opened.optionRows, optionRows)) Object.assign(patch, withOptions);
        if (Object.keys(patch).length > 0) await shop.updateItem(item.id, patch);
        // After the item: a new count puts it back on sale, whatever sold out said.
        if (counting && wantedLeft !== leftBefore) await shop.setItemRemaining(item.id, wantedLeft);
      } else {
        await shop.editMenu((client) =>
          client.createMenuItem({ number: parsedNumber, nameEn, nameZh, pricePence, categoryId, descriptionEn, constraints, noAllergens: saysNone, ...(readyPacked ? { readyPacked, labelText } : {}), ...withOptions }),
        );
      }
      const missing = translating && newNames(item, { nameEn, nameZh, options }) ? await languagesToType() : [];
      onDone(item ? { message: t("menuSaved"), missing } : { message: t("menuAdded"), categoryId, missing });
    } catch (caught) {
      fail(caught);
    }
  }

  async function remove() {
    if (!item) return;
    setBusy(true);
    trouble.clear();
    try {
      await shop.editMenu((client) => client.deleteMenuItem(item.id));
      onDone({ message: t("menuRemoved") });
    } catch (caught) {
      setRemoving(false);
      fail(caught);
    }
  }

  return (
    <Dialog open full asks title={item ? t("menuEdit") : t("menuNew")} onClose={close}>
      {/* The sections of the item: one on the page, any of them a tap away. */}
      <div className="mb-5 scroll-fade">
        <Segmented label={item ? t("menuEdit") : t("menuNew")} data-testid="dish-sections">
          {sections.map((entry) => (
            <Segment key={entry} pressed={section === entry} className="shrink-0 whitespace-nowrap sm:px-4" onClick={() => setSection(entry)} data-testid={`dish-section-${entry}`}>
              {t(ITEM_SECTION_NAME[entry])}
            </Segment>
          ))}
        </Segmented>
      </div>
      {/* A new item has the part too, and says when its photo comes (DAN-211, text 36), as Extras does. */}
      {section === "photo" ? item ? <PhotoPicker itemId={item.id} /> : <p className="mb-4 notice type-hint" data-testid="photo-save-first">{t("menuPhotoSaveFirst")}</p> : null}
      {/* The item's own extras (DAN-86). Like the photo they save at once, apart from the form below; they stay on the page so nothing typed is lost between sections. */}
      <div className={section === "extras" ? "mb-4" : "hidden"}>
        {item ? <ItemExtras item={item} held={held} /> : <p className="notice type-hint" data-testid="extras-save-first">{t("extrasSaveFirst")}</p>}
      </div>
      <form onSubmit={save} className="space-y-stack" data-testid="dish-form" data-section={section}>
        <div className={section === "basics" ? "section-card space-y-stack" : "hidden"}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t("menuNumber")} name="dish-number" value={number} error={trouble.at("dish-number")} errorTestId="dish-error" onChange={(event) => setNumber(event.target.value)} inputMode="numeric" />
          <TextField label={t("menuPrice")} name="dish-price" value={price} error={trouble.at("dish-price")} errorTestId="dish-error" onChange={(event) => setPrice(event.target.value)} inputMode="decimal" placeholder="0.00" />
        </div>
        <TextField label={t("menuNameEn")} name="dish-name" value={nameEn} error={trouble.at("dish-name")} errorTestId="dish-error" onChange={(event) => setNameEn(event.target.value)} />
        <TextField label={t("menuNameZh")} name="dish-name-zh" value={nameZh} hint={t("menuNameOne")} error={trouble.at("dish-name-zh")} errorTestId="dish-error" onChange={(event) => setNameZh(event.target.value)} className="font-zh" />
        {renamed && groups.some((group) => group.id === ALLERGENS_GROUP && group.on !== false) ? (
          <p className="type-hint text-accent-ink" role="status" data-testid="dish-check-allergens">
            {t("itemCheckAllergens")}
          </p>
        ) : null}
        <SelectField label={t("menuCategory")} name="dish-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.nameZh && category.nameZh !== category.nameEn ? `${category.nameEn} ${category.nameZh}` : category.nameEn}
            </option>
          ))}
        </SelectField>
        <TextField label={t("menuNote")} id="dish-note" value={descriptionEn} error={trouble.at("dish-note")} errorTestId="dish-error" onChange={(event) => setDescriptionEn(event.target.value)} />
        {item ? (
          <label className="flex min-h-control items-center gap-2">
            <input type="checkbox" checked={soldOut} onChange={(event) => setSoldOut(event.target.checked)} />
            {t("menuSoldOut")}
          </label>
        ) : null}
        {item ? (
          counting ? (
            <div data-testid="dish-remaining" data-state="open">
              <TextField
                label={t("menuRemaining")}
                name="dish-remaining"
                value={remaining}
                hint={t("menuRemainingHint")}
                error={trouble.at("dish-remaining")}
                errorTestId="dish-error"
                onChange={(event) => setRemaining(event.target.value)}
                inputMode="numeric"
                className="max-w-32"
              />
            </div>
          ) : (
            <div className="block" data-testid="dish-remaining" data-state="locked">
              <span className={`flex items-center gap-2 ${FIELD_LABEL}`}>
                <LockIcon />
                {t("menuRemaining")}
                <span className="sr-only">{t("proLocked")}</span>
              </span>
              <input name="dish-remaining" value="" disabled aria-describedby="dish-remaining-pro" className={"mt-1 field max-w-32 cursor-not-allowed opacity-60"} />
              <span id="dish-remaining-pro" className="mt-1 block type-hint text-ink-soft">
                <MailDan words={t("menuRemainingPro")} subject="Dan Pro" />
              </span>
            </div>
          )
        ) : null}
        </div>
        <div className={section === "carries" ? "section-card space-y-stack" : "hidden"}>
          <ConstraintPicker
            groups={groups}
            value={constraints}
            onChange={setConstraints}
            legendClass={FIELD_LABEL}
            idPrefix="item-constraints"
            none={saysNone}
            onNone={
              partBlank
                ? undefined
                : (next, value) => {
                    setNone(next);
                    setConstraints(value);
                  }
            }
          />
          <p className="type-hint text-ink-soft">{t("menuConstraintsHint")}</p>
          {asksLabel ? (
            <div className="space-y-stack border-t border-rule-faint pt-stack">
              <div>
                <label className="flex min-h-control items-center gap-2">
                  <input type="checkbox" className="shrink-0" checked={readyPacked} onChange={(event) => setReadyPacked(event.target.checked)} aria-describedby="dish-packed-hint" data-testid="dish-packed" />
                  <span className="min-w-0">{t("menuReadyPacked")}</span>
                </label>
                <Hint id="dish-packed-hint">{t("menuReadyPackedHint")}</Hint>
              </div>
              {readyPacked ? <TextArea id="dish-label" label={t("menuLabelText")} hint={t("menuLabelTextHint")} value={labelText} rows={8} error={trouble.at("dish-label")} errorTestId="dish-error" onChange={(event) => setLabelText(event.target.value)} /> : null}
            </div>
          ) : null}
        </div>
        {/* A set meal has no options: its items are fixed. */}
        {item?.kind === "set" ? null : (
          <div className={section === "options" ? "section-card" : "hidden"}>
            <OptionsEditor rows={optionRows} onChange={setOptionRows} groups={groups} />
          </div>
        )}
        {trouble.rest ? (
          <p role="alert" className="notice-bad type-hint" data-testid="dish-error">
            {trouble.rest}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="button" variant="neutral" className="flex-1" onClick={close}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="accent" className="flex-1" busy={busy}>
            {item ? t("menuSave") : t("menuAdd")}
          </Button>
        </div>
        {item && section === "basics" ? (
          <div className="pt-2">
            {/* Two taps: removing an item cannot be undone. */}
            {removing ? (
              <div className="flex gap-2">
                <Button type="button" variant="neutral" className="flex-1" onClick={() => setRemoving(false)}>
                  {t("cancel")}
                </Button>
                <Button type="button" variant="danger" className="flex-1" busy={busy} onClick={() => void remove()} data-testid="dish-remove-confirm">
                  {t("menuRemoveConfirm")}
                </Button>
              </div>
            ) : (
              <Button type="button" variant="neutral" className="w-full" disabled={busy} onClick={() => setRemoving(true)} data-testid="dish-remove">
                {t("menuRemove")}
              </Button>
            )}
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}

/** The owner's categories: add, rename, put in order, and remove an empty one. */
function CategoriesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const shop = useShop();
  const categories = shop.snapshot?.categories ?? [];
  const items = shop.snapshot?.items ?? [];
  const [nameEn, setNameEn] = useState("");
  const [nameZh, setNameZh] = useState("");
  const [busy, setBusy] = useState(false);
  const trouble = useFormProblem();

  /** Does one change to the categories; false when it is refused, with the reason shown. */
  const run = (work: (client: DanClient) => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    trouble.clear();
    return shop
      .editMenu(work)
      .then(() => true)
      .catch((caught: unknown) => {
        const code = isDanError(caught) ? caught.code : undefined;
        trouble.say(messageForError(code, t, caught instanceof Error ? caught.message : undefined));
        return false;
      })
      .finally(() => setBusy(false));
  };
  const add = () => {
    // The form empties as soon as the server has the category, not after the
    // menu has been read again: the next name may already be being typed.
    const sent = { nameEn, nameZh };
    return run((client) =>
      client.createCategory(sent).then((category) => {
        setNameEn((now) => (now === sent.nameEn ? "" : now));
        setNameZh((now) => (now === sent.nameZh ? "" : now));
        return category;
      }),
    );
  };
  // Done first adds a section that is typed and saves the changed names and the extras typed (DAN-211, text 25): refused, the box
  // stays open with the reason. Escape, a press outside and the browser's Back ask before they drop any of it.
  const typing = Boolean(nameEn.trim() || nameZh.trim());
  const held = useRef<Held>(new Map());
  const done = async () => {
    if (typing && !(await add())) return;
    if (!(await saveHeld(held.current))) return;
    onClose();
  };
  const close = () =>
    void askLeave(typing || held.current.size > 0).then((yes) => {
      if (yes) onClose();
    });
  useUnsaved(typing, onClose);

  const move = (index: number, by: -1 | 1) => {
    const ids = categories.map((category) => category.id);
    const to = index + by;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to], ids[index]];
    run((client) => client.reorderCategories(ids));
  };

  return (
    <Dialog open asks title={t("menuCategoriesTitle")} onClose={close}>
      <ul className="-mt-1 divide-y divide-rule-faint" data-testid="categories-list">
        {categories.map((category, index) => (
          <CategoryRow
            key={`${category.id}:${category.nameEn}:${category.nameZh}`}
            category={category}
            dishes={items.filter((item) => item.categoryId === category.id).length}
            first={index === 0}
            last={index === categories.length - 1}
            busy={busy}
            held={held}
            onRename={(names) => run((client) => client.updateCategory(category.id, names))}
            onMove={(by) => move(index, by)}
            onRemove={() => run((client) => client.deleteCategory(category.id))}
          />
        ))}
      </ul>
      <form
        className="mt-5 space-y-stack"
        data-testid="category-new"
        onSubmit={(event) => {
          event.preventDefault();
          if (!nameEn.trim() && !nameZh.trim()) return trouble.say(t("menuCategoryNeedsName"), "category-name");
          void add();
        }}
      >
        <p className="type-sub">{t("menuCategoryNew")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t("menuCategoryName")} name="category-name" value={nameEn} error={trouble.at("category-name")} errorTestId="category-error" onChange={(event) => setNameEn(event.target.value)} maxLength={60} />
          <TextField label={t("menuCategoryNameZh")} name="category-name-zh" value={nameZh} onChange={(event) => setNameZh(event.target.value)} maxLength={40} className="font-zh" />
        </div>
        {trouble.rest ? (
          <p role="alert" className="type-hint text-accent-ink" data-testid="category-error">
            {trouble.rest}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="button" variant="neutral" className="flex-1" disabled={busy} onClick={() => void done()}>
            {t("menuCategoriesDone")}
          </Button>
          <Button type="submit" variant="accent" className="flex-1" busy={busy}>
            {t("menuAddCategory")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function CategoryRow({
  category,
  dishes,
  first,
  last,
  busy,
  held,
  onRename,
  onMove,
  onRemove,
}: {
  category: Category;
  dishes: number;
  first: boolean;
  last: boolean;
  busy: boolean;
  /** A changed name waits here for Done (DAN-211, text 25). */
  held: React.RefObject<Held>;
  onRename: (names: { nameEn: string; nameZh: string }) => Promise<boolean>;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const shop = useShop();
  // The extras every item in it gets (DAN-86): set up here, on the category.
  const extras = categoryExtras(shop.snapshot?.addons ?? [], category.id).length;
  const [extrasOpen, setExtrasOpen] = useState(false);
  const oneName = category.nameEn === category.nameZh;
  const [nameEn, setNameEn] = useState(category.nameEn);
  const [nameZh, setNameZh] = useState(oneName ? "" : category.nameZh);
  const changed = nameEn.trim() !== category.nameEn || nameZh.trim() !== (oneName ? "" : category.nameZh);
  // "Remove" can always be pressed. With items in the category nothing is removed, and the reason stands right under this row (DAN-211, text 36).
  const [refused, setRefused] = useState(false);
  useUnsaved(changed);
  const rename = useRef(() => onRename({ nameEn, nameZh }));
  useEffect(() => {
    // A name emptied is not a new name: it is left as it was.
    rename.current = () => (nameEn.trim() || nameZh.trim() ? onRename({ nameEn, nameZh }) : Promise.resolve(true));
  });
  useEffect(() => {
    const list = held.current;
    if (!changed) return;
    list.set(category.id, () => rename.current());
    return () => {
      list.delete(category.id);
    };
  }, [changed, held, category.id]);
  return (
    <li className="py-3" data-testid="category-row" data-category={category.nameEn}>
      <div className="grid gap-2 sm:grid-cols-2">
        <input aria-label={`${t("menuCategoryName")}: ${category.nameEn}`} value={nameEn} onChange={(event) => setNameEn(event.target.value)} maxLength={60} className="field" />
        <input aria-label={`${t("menuCategoryNameZh")}: ${category.nameEn}`} value={nameZh} onChange={(event) => setNameZh(event.target.value)} maxLength={40} className="field font-zh" />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <IconButton label={`${t("menuCategoryUp")}: ${category.nameEn}`} disabled={busy} why={first && t("whyFirst")} onClick={() => onMove(-1)}>
          <ArrowUp className="size-5" aria-hidden />
        </IconButton>
        <IconButton label={`${t("menuCategoryDown")}: ${category.nameEn}`} disabled={busy} why={last && t("whyLast")} onClick={() => onMove(1)}>
          <ArrowDown className="size-5" aria-hidden />
        </IconButton>
        {/* Only an empty category can go; its items are moved or removed first. */}
        <Button type="button" variant="neutral" disabled={busy} onClick={() => (dishes > 0 ? setRefused(true) : onRemove())} data-testid="category-remove">
          {t("menuCategoryRemove")}
        </Button>
        <span className="type-hint text-ink-soft" data-testid="category-count">
          {withCount(t(dishes === 1 ? "menuCategoryItemsOne" : "menuCategoryItems"), dishes)}
        </span>
        <Toggle pressed={extrasOpen} onClick={() => setExtrasOpen((open) => !open)} aria-expanded={extrasOpen} data-testid="category-extras-toggle">
          {t("extrasTitle")}
          {extras > 0 ? ` (${extras})` : ""}
        </Toggle>
        {changed ? (
          <Button type="button" className="ml-auto" busy={busy} why={!nameEn.trim() && !nameZh.trim() && t("menuCategoryNeedsName")} onClick={() => void onRename({ nameEn, nameZh })}>
            {t("menuSave")}
          </Button>
        ) : null}
      </div>
      {refused && dishes > 0 ? (
        <p className="mt-2 type-hint text-accent-ink" role="alert" data-testid="category-not-empty">
          {t("menuCategoryNotEmpty")}
        </p>
      ) : null}
      {extrasOpen ? <CategoryExtras category={category} held={held} /> : null}
    </li>
  );
}

/**
 * The item's photo: added, replaced or removed through the Dan cloud (taken
 * with the tablet's camera or chosen from its photos), while its light is
 * green. It saves at once, apart from the form below.
 */
function PhotoPicker({ itemId }: { itemId: string }) {
  const { t } = useI18n();
  const shop = useShop();
  const item = shop.snapshot?.items.find((entry) => entry.id === itemId);
  const session = shop.persisted.session;
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ busy: boolean; message: string | null; failed: boolean }>({ busy: false, message: null, failed: false });
  const cloudReady = session?.mode === "remote" && shop.cloud === "connected";
  const why = cloudReady ? null : t("menuPhotoNeedsCloud");

  const run = (work: () => Promise<void>, done: string) => {
    setState({ busy: true, message: null, failed: false });
    void work()
      .then(() => setState({ busy: false, message: done, failed: false }))
      .catch((error: unknown) =>
        setState({
          busy: false,
          // Said in the owner's language where the page has the words (DAN-300). "invalid" could be anything, so the cloud's own words say which.
          message: messageForError(isDanError(error) && error.code !== "invalid" ? error.code : undefined, t, error instanceof Error ? error.message : undefined),
          failed: true,
        }),
      );
  };

  return (
    <section className="mb-4 section-card" aria-label={t("menuPhoto")} data-testid="photo-picker">
      <p className="type-label text-ink-soft">{t("menuPhoto")}</p>
      <div className="mt-2 flex items-start gap-4">
        {item?.photo ? (
          <DishPhoto photo={item.photo} size="thumb" className="size-28 shrink-0 rounded-tile" alt={item.nameEn} />
        ) : (
          <div className="grid size-28 shrink-0 place-items-center tile text-ink-soft" aria-hidden>
            <ImageIcon className="size-7" strokeWidth={1.75} />
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <input
            ref={input}
            type="file"
            accept="image/*"
            className="hidden"
            data-testid="photo-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              // Customers cannot see a draft, so its photo is not seen "now".
              if (file) run(() => shop.addItemPhoto(itemId, file), t(item?.draft ? "menuPhotoSavedDraft" : "menuPhotoSaved"));
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="neutral" busy={state.busy} busyWords={t("menuPhotoSending")} why={why} onClick={() => input.current?.click()}>
              {item?.photo ? t("menuPhotoReplace") : t("menuPhotoAdd")}
            </Button>
            {item?.photo ? (
              <Button type="button" variant="danger" disabled={state.busy} onClick={() => run(() => shop.removeItemPhoto(itemId), t("menuPhotoRemoved"))}>
                {t("menuPhotoRemove")}
              </Button>
            ) : null}
          </div>
          <p className={`type-hint ${state.failed ? "text-accent-ink" : "text-ink-soft"}`} role={state.failed ? "alert" : "status"} data-testid="photo-status">
            {state.busy ? t("menuPhotoSending") : (state.message ?? why ?? t("menuPhotoHint"))}
          </p>
        </div>
      </div>
    </section>
  );
}
