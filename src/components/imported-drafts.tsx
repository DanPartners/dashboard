"use client";

import { useEffect, useRef, useState } from "react";
import { isDanError } from "@/lib/errors";
import { lowConfidence } from "@/lib/ai";
import { lostCall } from "@/lib/ask-again";
import { ALLERGENS_GROUP, allergensGroup, labels, refOf } from "@/lib/constraints";
import { formatStamp, NO_VALUE, primaryName } from "@/lib/format";
import {
  blankPrice,
  checkDraft,
  discardImport,
  editOf,
  importCounts,
  importsNow,
  loadImports,
  patchOf,
  pricesBack,
  publishImport,
  setImportHidden,
  subscribeImports,
  undoImport,
  updateImportRow,
  type DraftProblem,
  type ImportChoice,
  type ImportEdit,
  type ImportRow,
  type MenuImport,
} from "@/lib/menu-import";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import { isVisitor } from "@/lib/visitor";
import { CouldNotLoad } from "./could-not-load";
import { Button, Notice, Pill } from "./ui";

const FIELD: Record<string, CopyKey> = {
  price: "importFieldPrice",
  number: "importFieldNumber",
  nameEn: "importFieldNameEn",
  nameZh: "importFieldNameZh",
  description: "importFieldDescription",
  category: "importFieldCategory",
  allergens: "importFieldAllergens",
  options: "importFieldOptions",
  setMeal: "importFieldSetMeal",
  shown: "importFieldShown",
};

const STATE: Record<ImportRow["matchState"], { copy: CopyKey; tone: "quiet" | "strong" | "accent" }> = {
  new: { copy: "importNew", tone: "strong" },
  changed: { copy: "importChanged", tone: "accent" },
  same: { copy: "importSame", tone: "quiet" },
};

const fill = (copy: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), copy);

/**
 * Menu, the import review (DAN-140, DAN-144): the newest menu draft, matched
 * against the menu. Each line says whether publishing adds a dish, changes
 * one (and what changes), or leaves it the same. The owner fixes a line,
 * fills in missing prices, ticks dishes not in the import to hide, then
 * publishes, which merges the draft in. The latest published import can be
 * undone once. Customers see nothing until the owner publishes.
 */
export function ImportedDraftReview({ notice, problem }: { notice?: string | null; problem?: string | null }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const visitor = isVisitor(session);
  const cloudUrl = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  const [draft, setDraft] = useState<MenuImport | null>(null);
  const [undoable, setUndoable] = useState<MenuImport | null>(null);
  // Drafts behind the one shown: a menu imported page by page (DAN-211, text 85).
  const [waiting, setWaiting] = useState(0);
  const [edits, setEdits] = useState<Record<string, ImportEdit>>({});
  const [busy, setBusy] = useState<"" | "publish" | "discard" | "hide" | "undo">("");
  const [asking, setAsking] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "problem"; text: string } | null>(null);
  const [changed, setChanged] = useState(0);
  // The drafts could not be loaded (DAN-211, text 72): said in a card, and a call that was lost is asked again.
  const [loadFailed, setLoadFailed] = useState<{ lost: object | null } | null>(null);
  const again = useAskAgain(loadFailed?.lost ?? null);
  // The lines saved since the page opened, and the save now on its way (DAN-211, text 25).
  const [savedRows, setSavedRows] = useState<Record<string, boolean>>({});
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  // What is wrong, line by line, and the same said beside Publish: the button is screens below the lines (DAN-211, text 40).
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [beside, setBeside] = useState<string | null>(null);

  // The chat and the Import button say when they saved a new draft.
  useEffect(() => subscribeImports(() => setChanged((count) => count + 1)), []);

  useEffect(() => {
    if (visitor || !cloudUrl || !token) return;
    let current = true;
    loadImports(cloudUrl, token)
      .then((list) => {
        if (!current) return;
        const now = importsNow(list === "unsupported" ? [] : list);
        setDraft(now.draft);
        setUndoable(now.undoable);
        setWaiting(now.waiting);
        setEdits({});
        setDiscarding(false);
        setLoadFailed(null);
      })
      .catch((error: unknown) => {
        if (!current) return;
        setDraft(null);
        setLoadFailed({ lost: lostCall(error) ? {} : null });
      });
    return () => {
      current = false;
    };
  }, [visitor, cloudUrl, token, changed, again.turn]);

  if (visitor) return null;

  const message = note ?? (problem ? { tone: "problem" as const, text: problem } : notice ? { tone: "ok" as const, text: notice } : null);
  const shownNote = message ? (
    <Notice tone={message.tone} className="mb-6 max-w-list" data-testid="imported-draft-note">
      {message.text}
    </Notice>
  ) : null;

  const undo = async () => {
    if (!undoable) return;
    setNote(null);
    setBusy("undo");
    try {
      await shop.editMenu(() => undoImport(cloudUrl, token, undoable.id));
      setUndoable(null);
      setAsking(false);
      setNote({ tone: "ok", text: t("importUndone") });
    } catch (error) {
      setNote({ tone: "problem", text: cloudMessage(error, t) });
    } finally {
      setBusy("");
    }
  };

  const undoPanel = undoable ? (
    <section className="mb-6 max-w-list card p-card" data-testid="import-undo">
      <h2 className="type-sub">{t("importUndoTitle")}</h2>
      <p className="mt-1 type-hint text-ink-soft">
        {undoable.sourceName ? `${fill(t("importFromSource"), { name: undoable.sourceName })}. ` : ""}
        {fill(t("importUndoLede"), { when: undoable.publishedAt ? formatStamp(new Date(undoable.publishedAt)) : "" })}
      </p>
      {undoable.undo?.editedSince.length ? (
        <p className="mt-2 type-hint text-accent-ink" data-testid="import-undo-edited">
          {fill(t("importUndoEdited"), { names: undoable.undo.editedSince.join(", ") })}
        </p>
      ) : null}
      {asking ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="type-hint">{t("importUndoSure")}</p>
          <Button type="button" busy={busy === "undo"} busyWords={t("importUndoing")} disabled={busy !== "" && busy !== "undo"} onClick={() => void undo()} data-testid="import-undo-yes">
            {t("importUndoYes")}
          </Button>
          <Button type="button" variant="neutral" disabled={busy !== ""} onClick={() => setAsking(false)}>
            {t("importUndoKeep")}
          </Button>
        </div>
      ) : (
        <Button type="button" variant="neutral" className="mt-3" disabled={busy !== ""} onClick={() => setAsking(true)} data-testid="import-undo-open">
          {t("importUndo")}
        </Button>
      )}
    </section>
  ) : null;

  if (!draft) {
    return (
      <>
        {shownNote}
        {loadFailed ? (
          <section className="card mb-6 max-w-list p-card" aria-label={t("aiImportTitle")} data-testid="imported-draft-load-failed">
            <CouldNotLoad again={again.again} />
          </section>
        ) : null}
        {undoPanel}
      </>
    );
  }

  const editFor = (row: ImportRow) => edits[row.id] ?? editOf(row);
  const setField = (row: ImportRow, field: "number" | "nameEn" | "nameZh" | "price" | "leaveOut" | "replace", value: string | boolean) =>
    setEdits((current) => ({ ...current, [row.id]: { ...(current[row.id] ?? editOf(row)), [field]: value } }));
  const setNone = (row: ImportRow, none: boolean) => setEdits((current) => ({ ...current, [row.id]: { ...(current[row.id] ?? editOf(row)), none } }));
  const setChoice = (row: ImportRow, list: "sizes" | "extras", index: number, value: string) =>
    setEdits((current) => {
      const edit = current[row.id] ?? editOf(row);
      const prices = edit[list].slice();
      prices[index] = value;
      return { ...current, [row.id]: { ...edit, [list]: prices } };
    });
  // Each line is saved when its box is left (DAN-211, text 25), one after the other, so a look at another page loses nothing.
  const leaveBox = (row: ImportRow) => {
    const typed = edits[row.id];
    if (!typed || busy === "publish") return;
    const edit = pricesBack(row, typed);
    const patch = patchOf(row, edit);
    setEdits((current) => ({ ...current, [row.id]: edit }));
    if (!patch) return;
    const importId = draft.id;
    saving.current = saving.current
      .then(() => updateImportRow(cloudUrl, token, importId, row.id, patch))
      .then((latest) => {
        setDraft((current) => (current?.id === importId ? latest : current));
        // The boxes show the saved line again, unless more was typed meanwhile.
        setEdits((current) => {
          if (current[row.id] !== edit) return current;
          const rest = { ...current };
          delete rest[row.id];
          return rest;
        });
        setSavedRows((current) => ({ ...current, [row.id]: true }));
      })
      .catch((error: unknown) => {
        // The line is off, or the line was refused: what was typed stays, and Publish sends it again.
        setSavedRows((current) => ({ ...current, [row.id]: false }));
        setNote({ tone: "problem", text: cloudMessage(error, t) });
      });
  };
  const counts = importCounts(draft, (row) => editFor(row).leaveOut);
  const allergenNames = (names: string[]) => labels(names.map((name) => refOf(ALLERGENS_GROUP, name)), [allergensGroup(true)], locale).join(", ");
  const choiceName = (choice: ImportChoice) => primaryName(choice.nameEn, choice.nameZh, locale);

  const rowById = (id: unknown) => draft.items.find((row) => row.id === id) ?? null;
  /** A line as the owner knows it: its name as typed, or its number. The lines have no line numbers. */
  const nameOf = (row: ImportRow | null) => {
    if (!row) return "";
    const edit = editFor(row);
    return primaryName(edit.nameEn.trim(), edit.nameZh.trim(), locale) || edit.number;
  };
  const takenWords = (number: number, taken: { nameEn: string; nameZh: string; sets: { number: number; nameEn: string; nameZh: string }[] }) => {
    const first = fill(t("importNumberTaken"), { number, name: primaryName(taken.nameEn, taken.nameZh, locale) });
    if (!taken.sets.length) return first;
    const sets = taken.sets.map((set) => `${set.number} ${primaryName(set.nameEn, set.nameZh, locale)}`.trim()).join(", ");
    return `${first} ${fill(t("importNumberTakenSets"), { sets })}`;
  };
  const problemWords = (problem: DraftProblem): string => {
    const name = nameOf(rowById(problem.row));
    switch (problem.kind) {
      case "number_twice":
        return fill(t("importNumberTwice"), { a: nameOf(rowById(problem.other)), b: name, number: problem.number });
      case "number_range":
        return fill(t("importNumberRange"), { name });
      case "no_name":
        return problem.number ? fill(t("importNoName"), { number: problem.number }) : t("importNoNameBare");
      case "name_en_long":
        return fill(t("importNameEnLong"), { name });
      case "name_zh_long":
        return fill(t("importNameZhLong"), { name });
      case "price":
        return fill(t("importNeedsPrice"), { name });
      case "extra_price":
        return fill(t("importExtraNeedsPrice"), { name, extra: choiceName(problem.extra) });
    }
  };
  /** What the cloud refused a publish with, said for its line in the page's language. Null when it names no line that is here. */
  const refusalWords = (error: unknown): { row: string; text: string } | null => {
    if (!isDanError(error) || !error.details) return null;
    const said = error.details;
    const row = typeof said.line === "string" ? said.line : "";
    if (!row) return null;
    const word = (key: string) => (typeof said[key] === "string" ? (said[key] as string) : "");
    const name = primaryName(word("nameEn"), word("nameZh"), locale) || String(said.number ?? "");
    const number = typeof said.number === "number" ? said.number : 0;
    if (error.code === "price_missing") {
      const extra = primaryName(word("extraEn"), word("extraZh"), locale);
      return { row, text: extra ? fill(t("importExtraNeedsPrice"), { name, extra }) : fill(t("importNeedsPrice"), { name }) };
    }
    if (error.code === "duplicate_number") {
      return { row, text: fill(t("importNumberTwice"), { a: primaryName(word("otherNameEn"), word("otherNameZh"), locale), b: name, number }) };
    }
    if (error.code === "number_in_use") {
      const sets = Array.isArray(said.sets) ? (said.sets as { number: number; nameEn: string; nameZh: string }[]) : [];
      return { row, text: takenWords(number, { nameEn: word("otherNameEn"), nameZh: word("otherNameZh"), sets }) };
    }
    if (error.code === "invalid" && (said.field === "nameEn" || said.field === "nameZh")) {
      return { row, text: fill(t(said.field === "nameEn" ? "importNameEnLong" : "importNameZhLong"), { name }) };
    }
    if (error.code === "bad_item" && said.set != null && said.part != null) {
      return { row, text: fill(t("importSetUnknown"), { set: String(said.set), part: String(said.part) }) };
    }
    return null;
  };
  /** Marks the lines, says the first beside the button, and goes to that line. */
  const stopAt = (found: { row: string; text: string }[]) => {
    const marks: Record<string, string> = {};
    found.forEach((entry) => {
      marks[entry.row] ??= entry.text;
    });
    setWrong(marks);
    setBeside(found[0]?.text ?? null);
    const first = found[0]?.row;
    // After the lines are drawn again: a line among those "the same as your menu" is folded away until then.
    window.setTimeout(() => {
      const line = Array.from(document.querySelectorAll<HTMLElement>("[data-testid=imported-draft-row]")).find((el) => el.dataset.row === first);
      if (!line) return;
      line.closest("details")?.setAttribute("open", "");
      line.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      line.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
    }, 0);
  };

  const publish = async () => {
    setNote(null);
    setWrong({});
    setBeside(null);
    // Every line is checked before anything is sent (DAN-211, text 40).
    const problems = checkDraft(draft.items, editFor);
    if (problems.length) {
      stopAt(problems.map((problem) => ({ row: problem.row, text: problemWords(problem) })));
      return;
    }
    setBusy("publish");
    try {
      // A line being saved as its box was left is waited for first.
      await saving.current;
      // The owner's fixes are saved on the draft first, so the cloud publishes what is on screen.
      let latest = draft;
      for (const row of draft.items) {
        const patch = patchOf(row, editFor(row));
        if (patch) latest = await updateImportRow(cloudUrl, token, draft.id, row.id, patch);
      }
      setDraft(latest);
      setEdits({});
      // A new dish on a number in use: the owner is asked before it takes the place of the other.
      const taken = latest.items.filter((row) => !row.leaveOut && !row.replace && row.numberTaken);
      if (taken.length) {
        stopAt(taken.map((row) => ({ row: row.id, text: takenWords(row.numberTaken?.number ?? row.number ?? 0, row.numberTaken ?? { nameEn: "", nameZh: "", sets: [] }) })));
        return;
      }
      const published = await shop.editMenu(() => publishImport(cloudUrl, token, draft.id));
      setDraft(null);
      setUndoable(published.undo?.available ? published : null);
      setNote({ tone: "ok", text: t("aiImportPublished") });
      // The next draft that waits shows at once, and whatever another device did meanwhile.
      setChanged((count) => count + 1);
    } catch (error) {
      const told = refusalWords(error);
      if (told) stopAt([told]);
      else {
        const text = cloudMessage(error, t);
        setNote({ tone: "problem", text });
        setBeside(text);
        // Another device published or discarded it meanwhile: the page shows what is left.
        if (isDanError(error) && (error.code === "import_closed" || error.code === "not_found")) setChanged((count) => count + 1);
      }
    } finally {
      setBusy("");
    }
  };

  const discard = async () => {
    setNote(null);
    setWrong({});
    setBeside(null);
    setBusy("discard");
    try {
      await discardImport(cloudUrl, token, draft.id);
      setDraft(null);
      setEdits({});
      setDiscarding(false);
      setNote({ tone: "ok", text: t("aiImportDiscarded") });
      setChanged((count) => count + 1);
    } catch (error) {
      setNote({ tone: "problem", text: cloudMessage(error, t) });
    } finally {
      setBusy("");
    }
  };

  const toggleHide = async (itemId: string, hide: boolean) => {
    const before = draft.notInImport;
    const ticked = before.map((left) => (left.itemId === itemId ? { ...left, hide } : left));
    const ids = ticked.filter((left) => left.hide).map((left) => left.itemId);
    setNote(null);
    setBusy("hide");
    // The tick shows at once; it goes back if the cloud refuses.
    setDraft((current) => (current ? { ...current, notInImport: ticked } : current));
    try {
      const next = await setImportHidden(cloudUrl, token, draft.id, ids);
      setDraft((current) => (current ? { ...current, notInImport: next.notInImport } : current));
    } catch (error) {
      setDraft((current) => (current ? { ...current, notInImport: before } : current));
      setNote({ tone: "problem", text: cloudMessage(error, t) });
    } finally {
      setBusy("");
    }
  };

  const line = (row: ImportRow) => {
    const edit = editFor(row);
    const low = lowConfidence(row.confidence);
    const missing = blankPrice(row, edit);
    const state = STATE[row.matchState];
    const category = [row.categoryEn, row.categoryZh].filter((name, index, all) => name && all.indexOf(name) === index).join(" · ");
    const told = wrong[row.id];
    const taken = row.numberTaken && edit.number === String(row.number ?? "") ? row.numberTaken : null;
    if (edit.leaveOut) {
      return (
        <li key={row.id} className="flex flex-wrap items-center gap-2 py-3" data-testid="imported-draft-row" data-row={row.id} data-number={row.number ?? ""} data-left-out="true">
          <Pill data-testid="imported-draft-left-out">{t("importLeftOutMark")}</Pill>
          <span className="min-w-0 flex-1 text-ink-soft">
            {edit.number} {primaryName(edit.nameEn, edit.nameZh, locale)}
          </span>
          <Button type="button" variant="neutral" disabled={busy !== ""} onClick={() => setField(row, "leaveOut", false)} data-testid="imported-draft-put-back">
            {t("importPutBack")}
          </Button>
        </li>
      );
    }
    return (
      <li
        key={row.id}
        className="grid gap-2 py-3 sm:grid-cols-[4.5rem_1fr_1fr_7rem] sm:items-end"
        data-testid="imported-draft-row"
        data-row={row.id}
        data-number={row.number ?? ""}
        data-state={row.matchState}
        data-low={low ? "true" : "false"}
        data-missing-price={missing ? "true" : "false"}
        onBlur={() => leaveBox(row)}
        data-wrong={told ? "true" : "false"}
      >
        <p className="flex flex-wrap items-center gap-2 type-hint text-ink-soft sm:col-span-4">
          <Pill tone={state.tone} data-testid="imported-draft-state">
            {t(state.copy)}
          </Pill>
          <span>{category}</span>
          {row.matchState !== "new" && row.matchNameEn && row.matchNameEn !== row.nameEn ? (
            <span>{fill(t("importMatches"), { name: `${row.matchNumber ?? ""} ${row.matchNameEn}`.trim() })}</span>
          ) : null}
          {row.includes.length ? <Pill>{t("importSet")}</Pill> : null}
          {low ? <Pill tone="accent">{t("aiImportLow")}</Pill> : null}
          {missing ? <Pill tone="strong">{t("aiImportNoPrice")}</Pill> : null}
          {row.allergens.length || (taken && edit.replace) ? <Pill tone="accent">{t("importCheckAllergens")}</Pill> : null}
          {taken && edit.replace ? (
            <Pill tone="accent" data-testid="imported-draft-replaces">
              {fill(t("importReplaces"), { name: `${taken.number} ${primaryName(taken.nameEn, taken.nameZh, locale)}`.trim() })}
            </Pill>
          ) : null}
          {savedRows[row.id] && !edits[row.id] ? (
            <span role="status" data-testid="imported-draft-saved">
              {t("importRowSaved")}
            </span>
          ) : null}
        </p>
        {told ? (
          <p className="type-hint text-accent-ink sm:col-span-4" role="alert" data-testid="imported-draft-wrong">
            {told}
          </p>
        ) : null}
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">{t("importNumber")}</span>
          <input
            inputMode="numeric"
            value={edit.number}
            onChange={(event) => setField(row, "number", event.target.value)}
            className="field tabular-nums"
            data-testid="imported-draft-number"
          />
        </label>
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">{t("aiImportNameEn")}</span>
          <input value={edit.nameEn} onChange={(event) => setField(row, "nameEn", event.target.value)} className="field" data-testid="imported-draft-name-en" />
        </label>
        <label className="grid gap-1">
          <span className="type-label text-ink-soft">{t("aiImportNameZh")}</span>
          <input
            value={edit.nameZh}
            onChange={(event) => setField(row, "nameZh", event.target.value)}
            className="field font-zh"
            data-testid="imported-draft-name-zh"
          />
        </label>
        {row.sizes.length === 0 ? (
          <label className="grid gap-1">
            <span className="type-label text-ink-soft">{t("aiImportPrice")}</span>
            <input
              inputMode="decimal"
              value={edit.price}
              onChange={(event) => setField(row, "price", event.target.value)}
              className="field tabular-nums"
              data-testid="imported-draft-price"
            />
          </label>
        ) : (
          <div className="hidden sm:block" />
        )}
        {row.sizes.length > 0 ? (
          <fieldset className="flex flex-wrap gap-3 sm:col-span-4" data-testid="imported-draft-sizes">
            <legend className="mb-1 type-label text-ink-soft">{t("importSizes")}</legend>
            {row.sizes.map((size, index) => (
              <label key={`${size.nameEn}-${index}`} className="grid w-32 gap-1">
                <span className="type-hint text-ink-soft">{choiceName(size)} (£)</span>
                <input
                  inputMode="decimal"
                  value={edit.sizes[index] ?? ""}
                  onChange={(event) => setChoice(row, "sizes", index, event.target.value)}
                  className="field tabular-nums"
                  data-testid="imported-draft-size-price"
                />
              </label>
            ))}
          </fieldset>
        ) : null}
        {row.extras.length > 0 ? (
          // A box for each extra's price: one that is free takes 0, and an empty one stops the publish (DAN-211, text 40).
          <fieldset className="flex flex-wrap gap-3 sm:col-span-4" data-testid="imported-draft-extras">
            <legend className="mb-1 type-label text-ink-soft">{t("importExtras")}</legend>
            {row.extras.map((extra, index) => (
              <label key={`${extra.nameEn}-${index}`} className="grid w-32 gap-1">
                <span className="type-hint text-ink-soft">{choiceName(extra)} (+£)</span>
                <input
                  inputMode="decimal"
                  value={edit.extras[index] ?? ""}
                  onChange={(event) => setChoice(row, "extras", index, event.target.value)}
                  className="field tabular-nums"
                  data-testid="imported-draft-extra-price"
                />
              </label>
            ))}
          </fieldset>
        ) : null}
        {/* A line with no allergens is not filled in unless the file, or the owner here, says there are none (DAN-211, text 55). */}
        {row.allergens.length === 0 ? (
          <div className="grid gap-1 type-hint sm:col-span-4" data-testid="imported-draft-no-allergens">
            {edit.none ? null : <p className="text-ink-soft">{t("importNoAllergens")}</p>}
            <label className="flex min-h-control items-center gap-2">
              <input type="checkbox" className="shrink-0" checked={edit.none === true} onChange={(event) => setNone(row, event.target.checked)} data-testid="imported-draft-none" />
              <span>{t("allergensNone")}</span>
            </label>
          </div>
        ) : null}
        {row.includes.length || row.allergens.length || row.changes.length ? (
          <div className="grid gap-1 type-hint text-ink-soft sm:col-span-4">
            {row.includes.length ? (
              <p data-testid="imported-draft-set">{fill(t("importSetHas"), { parts: row.includes.map((part) => `${part.qty} × ${part.number}`).join(", ") })}</p>
            ) : null}
            {row.allergens.length ? <p data-testid="imported-draft-allergens">{fill(t("importAllergens"), { names: allergenNames(row.allergens) })}</p> : null}
            {row.matchState === "changed" && row.changes.length ? (
              <ul className="grid gap-0.5" data-testid="imported-draft-changes">
                {row.changes.map((change) => (
                  <li key={change.field} data-field={change.field}>
                    <span className="text-ink">{FIELD[change.field] ? t(FIELD[change.field]) : change.field}</span>: {change.before || NO_VALUE} → {change.after || NO_VALUE}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-4">
          {taken ? (
            <Button type="button" variant="neutral" disabled={busy !== ""} onClick={() => setField(row, "replace", !edit.replace)} data-testid="imported-draft-replace">
              {t(edit.replace ? "importNoReplace" : "importReplace")}
            </Button>
          ) : null}
          <Button type="button" variant="neutral" disabled={busy !== ""} onClick={() => setField(row, "leaveOut", true)} data-testid="imported-draft-leave-out">
            {t("importLeaveOut")}
          </Button>
        </div>
      </li>
    );
  };

  const fresh = draft.items.filter((row) => row.matchState !== "same");
  const same = draft.items.filter((row) => row.matchState === "same");
  return (
    <>
      {shownNote}
      <section className="mb-6 max-w-list card p-card" data-testid="imported-draft">
        <h2 className="type-section">{t("aiImportTitle")}</h2>
        <p className="mt-1 type-hint text-ink-soft">
          {draft.sourceName ? `${fill(t("importFromSource"), { name: draft.sourceName })}. ` : ""}
          {t("aiImportLede")}
        </p>
        {waiting > 0 ? (
          <p className="mt-2 type-hint text-accent-ink" data-testid="imported-draft-waiting">
            {waiting === 1 ? t("importMoreOne") : fill(t("importMore"), { count: waiting })}
          </p>
        ) : null}
        <p className="mt-2 type-hint" data-testid="imported-draft-summary">
          {fill(t("importSummary"), counts)}
          {counts.hidden ? ` · ${fill(t("importWillHide"), { count: counts.hidden })}` : ""}
          {counts.out ? ` · ${counts.out === 1 ? t("importLeftOutOne") : fill(t("importLeftOut"), { count: counts.out })}` : ""}
        </p>
        {fresh.length ? <ul className="mt-3 list-tile">{fresh.map(line)}</ul> : null}
        {same.length ? (
          <details className="mt-3" data-testid="imported-draft-same">
            <summary className="min-h-control cursor-pointer py-2 type-hint text-ink-soft">{fill(t("importSameLines"), { count: same.length })}</summary>
            <ul className="list-tile">{same.map(line)}</ul>
          </details>
        ) : null}
        {draft.notInImport.length ? (
          <details className="mt-3" data-testid="imported-draft-left">
            <summary className="min-h-control cursor-pointer py-2 type-sub">
              {t("importLeftTitle")} ({draft.notInImport.length})
            </summary>
            <p className="type-hint text-ink-soft">{t("importLeftLede")}</p>
            <ul className="mt-2 list-tile">
              {draft.notInImport.map((left) => (
                <li key={left.itemId} className="flex min-h-control items-center gap-3 py-1" data-testid="imported-draft-left-row" data-number={left.number}>
                  <label className="flex flex-1 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={left.hide}
                      disabled={busy !== ""}
                      onChange={(event) => void toggleHide(left.itemId, event.target.checked)}
                      className="size-5 accent-accent"
                      data-testid="imported-draft-hide"
                    />
                    <span className="w-10 shrink-0 tabular-nums text-accent-ink">{left.number}</span>
                    <span className="min-w-0 flex-1">{primaryName(left.nameEn, left.nameZh, locale)}</span>
                    <span className="type-hint text-ink-soft">{t("importLeftHide")}</span>
                  </label>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {discarding ? (
          // In the place of the two buttons, so the red one never stands beside Publish.
          <div role="group" aria-labelledby="imported-draft-sure" className="notice mt-3 flex flex-wrap items-center gap-3" data-testid="imported-draft-discard-sure">
            <p id="imported-draft-sure" className="type-hint">{t("aiImportDiscardSure")}</p>
            <Button type="button" variant="danger" busy={busy === "discard"} busyWords={t("aiImportDiscarding")} disabled={busy !== "" && busy !== "discard"} onClick={() => void discard()} data-testid="imported-draft-discard-yes">
              {t("aiImportDiscardYes")}
            </Button>
            <Button type="button" variant="neutral" autoFocus disabled={busy !== ""} onClick={() => setDiscarding(false)} data-testid="imported-draft-discard-keep">
              {t("importUndoKeep")}
            </Button>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" busy={busy === "publish"} busyWords={t("aiImportPublishing")} disabled={busy !== "" && busy !== "publish"} onClick={() => void publish()} data-testid="imported-draft-publish">
              {t("aiImportPublish")}
            </Button>
            {/* Quiet, so it is not pressed for Publish beside it. */}
            <Button type="button" variant="neutral" disabled={busy !== ""} onClick={() => setDiscarding(true)} data-testid="imported-draft-discard">
              {t("aiImportDiscard")}
            </Button>
            {beside ? (
              <p className="basis-full type-hint text-accent-ink" role="alert" data-testid="imported-draft-beside">
                {beside}
              </p>
            ) : null}
          </div>
        )}
      </section>
      {undoPanel}
    </>
  );
}
