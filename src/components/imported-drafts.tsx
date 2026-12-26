"use client";

import { useEffect, useRef, useState } from "react";
import { lowConfidence } from "@/lib/ai";
import { ALLERGENS_GROUP, allergensGroup, labels, refOf } from "@/lib/constraints";
import { formatPence, formatStamp, NO_VALUE, primaryName } from "@/lib/format";
import {
  blankPrice,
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
  type ImportChoice,
  type ImportEdit,
  type ImportRow,
  type MenuImport,
} from "@/lib/menu-import";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { isVisitor } from "@/lib/visitor";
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
export function ImportedDraftReview({ notice }: { notice?: string | null }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const visitor = isVisitor(session);
  const cloudUrl = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  const [draft, setDraft] = useState<MenuImport | null>(null);
  const [undoable, setUndoable] = useState<MenuImport | null>(null);
  const [edits, setEdits] = useState<Record<string, ImportEdit>>({});
  const [busy, setBusy] = useState<"" | "publish" | "discard" | "hide" | "undo">("");
  const [asking, setAsking] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "problem"; text: string } | null>(null);
  const [changed, setChanged] = useState(0);
  // The lines saved since the page opened, and the save now on its way (DAN-211, text 25).
  const [savedRows, setSavedRows] = useState<Record<string, boolean>>({});
  const saving = useRef<Promise<unknown>>(Promise.resolve());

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
        setEdits({});
        setDiscarding(false);
      })
      .catch(() => {
        if (current) setDraft(null);
      });
    return () => {
      current = false;
    };
  }, [visitor, cloudUrl, token, changed]);

  if (visitor) return null;

  const message = note ?? (notice ? { tone: "ok" as const, text: notice } : null);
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
        {undoPanel}
      </>
    );
  }

  const editFor = (row: ImportRow) => edits[row.id] ?? editOf(row);
  const setField = (row: ImportRow, field: "number" | "nameEn" | "nameZh" | "price", value: string) =>
    setEdits((current) => ({ ...current, [row.id]: { ...(current[row.id] ?? editOf(row)), [field]: value } }));
  const setNone = (row: ImportRow, none: boolean) => setEdits((current) => ({ ...current, [row.id]: { ...(current[row.id] ?? editOf(row)), none } }));
  const setSize = (row: ImportRow, index: number, value: string) =>
    setEdits((current) => {
      const edit = current[row.id] ?? editOf(row);
      const sizes = edit.sizes.slice();
      sizes[index] = value;
      return { ...current, [row.id]: { ...edit, sizes } };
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
  const counts = importCounts(draft);
  const allergenNames = (names: string[]) => labels(names.map((name) => refOf(ALLERGENS_GROUP, name)), [allergensGroup(true)], locale).join(", ");
  const choiceName = (choice: ImportChoice) => primaryName(choice.nameEn, choice.nameZh, locale);

  const publish = async () => {
    setNote(null);
    if (draft.items.some((row) => blankPrice(row, editFor(row)))) {
      setNote({ tone: "problem", text: t("aiImportLeft") });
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
      const published = await shop.editMenu(() => publishImport(cloudUrl, token, draft.id));
      setDraft(null);
      setUndoable(published.undo?.available ? published : null);
      setNote({ tone: "ok", text: t("aiImportPublished") });
    } catch (error) {
      setNote({ tone: "problem", text: cloudMessage(error, t) });
    } finally {
      setBusy("");
    }
  };

  const discard = async () => {
    setNote(null);
    setBusy("discard");
    try {
      await discardImport(cloudUrl, token, draft.id);
      setDraft(null);
      setEdits({});
      setDiscarding(false);
      setNote({ tone: "ok", text: t("aiImportDiscarded") });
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
    return (
      <li
        key={row.id}
        className="grid gap-2 py-3 sm:grid-cols-[4.5rem_1fr_1fr_7rem] sm:items-end"
        data-testid="imported-draft-row"
        data-number={row.number ?? ""}
        data-state={row.matchState}
        data-low={low ? "true" : "false"}
        data-missing-price={missing ? "true" : "false"}
        onBlur={() => leaveBox(row)}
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
          {row.allergens.length ? <Pill tone="accent">{t("importCheckAllergens")}</Pill> : null}
          {savedRows[row.id] && !edits[row.id] ? (
            <span role="status" data-testid="imported-draft-saved">
              {t("importRowSaved")}
            </span>
          ) : null}
        </p>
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
                  onChange={(event) => setSize(row, index, event.target.value)}
                  className="field tabular-nums"
                  data-testid="imported-draft-size-price"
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
        {row.extras.length || row.includes.length || row.allergens.length || row.changes.length ? (
          <div className="grid gap-1 type-hint text-ink-soft sm:col-span-4">
            {row.extras.length ? (
              <p data-testid="imported-draft-extras">
                {t("importExtras")}: {row.extras.map((extra) => `${choiceName(extra)} +${formatPence(extra.pricePence ?? 0)}`).join(", ")}
              </p>
            ) : null}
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
        <p className="mt-2 type-hint" data-testid="imported-draft-summary">
          {fill(t("importSummary"), counts)}
          {counts.hidden ? ` · ${fill(t("importWillHide"), { count: counts.hidden })}` : ""}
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
          </div>
        )}
      </section>
      {undoPanel}
    </>
  );
}
