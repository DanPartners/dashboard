"use client";

import { useEffect, useState } from "react";
import {
  discardImport,
  loadDraftImport,
  lowConfidence,
  publishImport,
  subscribeImports,
  updateImportRow,
  type ImportPatch,
  type ImportRow,
  type MenuImport,
} from "@/lib/ai";
import { parsePoundsToPence } from "@/lib/format";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { isVisitor } from "@/lib/visitor";
import { Button, Notice, Pill } from "./ui";

type Edit = { nameEn: string; nameZh: string; price: string };

function editOf(row: ImportRow): Edit {
  return {
    nameEn: row.nameEn,
    nameZh: row.nameZh,
    price: row.pricePence == null ? "" : (row.pricePence / 100).toFixed(2),
  };
}

/** What the owner changed on one line, or null when nothing changed. Prices are pence. */
function patchOf(row: ImportRow, edit: Edit): ImportPatch | null {
  const patch: ImportPatch = {};
  const nameEn = edit.nameEn.trim();
  const nameZh = edit.nameZh.trim();
  if (nameEn && nameEn !== row.nameEn) patch.nameEn = nameEn;
  if (nameZh && nameZh !== row.nameZh) patch.nameZh = nameZh;
  const pence = edit.price.trim() ? parsePoundsToPence(edit.price) : null;
  if (pence != null && pence !== row.pricePence) patch.pricePence = pence;
  return Object.keys(patch).length ? patch : null;
}

/**
 * Menu, imported draft (DAN-140): the newest menu draft the assistant saved
 * in the Dan cloud. The owner fixes a line, adds the prices that were not
 * printed, then publishes it in the cloud, or discards it. A line the
 * assistant was unsure of is marked. Publishing is refused while a price is
 * blank: Dan never guesses one. Hidden when no draft is waiting.
 */
export function ImportedDraftReview() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const visitor = isVisitor(session);
  const cloudUrl = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  const [draft, setDraft] = useState<MenuImport | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [busy, setBusy] = useState<"" | "publish" | "discard">("");
  const [note, setNote] = useState<{ tone: "ok" | "problem"; text: string } | null>(null);
  const [changed, setChanged] = useState(0);

  // The chat says when it saved a new draft.
  useEffect(() => subscribeImports(() => setChanged((count) => count + 1)), []);

  useEffect(() => {
    if (visitor || !cloudUrl || !token) return;
    let current = true;
    loadDraftImport(cloudUrl, token)
      .then((found) => {
        if (!current) return;
        setDraft(found === "unsupported" ? null : found);
        setEdits({});
      })
      .catch(() => {
        if (current) setDraft(null);
      });
    return () => {
      current = false;
    };
  }, [visitor, cloudUrl, token, changed]);

  if (visitor) return null;
  if (!draft) {
    return note ? (
      <Notice tone={note.tone} className="mb-6 max-w-list" data-testid="imported-draft-note">
        {note.text}
      </Notice>
    ) : null;
  }

  const editFor = (row: ImportRow) => edits[row.id] ?? editOf(row);
  const priceOf = (row: ImportRow) => {
    const typed = editFor(row).price.trim();
    return typed ? parsePoundsToPence(typed) : null;
  };
  const setField = (row: ImportRow, field: keyof Edit, value: string) =>
    setEdits((current) => ({ ...current, [row.id]: { ...(current[row.id] ?? editOf(row)), [field]: value } }));

  const publish = async () => {
    setNote(null);
    if (draft.items.some((row) => priceOf(row) == null)) {
      setNote({ tone: "problem", text: t("aiImportLeft") });
      return;
    }
    setBusy("publish");
    try {
      // The owner's fixes are saved on the draft first, so the cloud publishes what is on screen.
      let latest = draft;
      for (const row of draft.items) {
        const patch = patchOf(row, editFor(row));
        if (patch) latest = await updateImportRow(cloudUrl, token, draft.id, row.id, patch);
      }
      setDraft(latest);
      setEdits({});
      await shop.editMenu(() => publishImport(cloudUrl, token, draft.id));
      setDraft(null);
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
      setNote({ tone: "ok", text: t("aiImportDiscarded") });
    } catch (error) {
      setNote({ tone: "problem", text: cloudMessage(error, t) });
    } finally {
      setBusy("");
    }
  };

  return (
    <section className="mb-6 max-w-list rounded-panel border border-rule bg-paper-raised p-4" data-testid="imported-draft">
      <h2 className="type-section">{t("aiImportTitle")}</h2>
      <p className="mt-1 type-hint text-ink-soft">{t("aiImportLede")}</p>
      <ul className="mt-3 divide-y divide-rule border-y border-rule">
        {draft.items.map((row) => {
          const edit = editFor(row);
          const low = lowConfidence(row.confidence);
          const missing = priceOf(row) == null;
          const category = [row.categoryEn, row.categoryZh].filter((name, index, all) => name && all.indexOf(name) === index).join(" · ");
          return (
            <li
              key={row.id}
              className="grid gap-2 py-3 sm:grid-cols-[1fr_1fr_7rem] sm:items-end"
              data-testid="imported-draft-row"
              data-low={low ? "true" : "false"}
              data-missing-price={missing ? "true" : "false"}
            >
              <p className="flex flex-wrap items-center gap-2 type-hint text-ink-soft sm:col-span-3">
                <span>
                  {row.number != null ? `${row.number}. ` : ""}
                  {category}
                </span>
                {low ? <Pill tone="accent">{t("aiImportLow")}</Pill> : null}
                {missing ? <Pill tone="strong">{t("aiImportNoPrice")}</Pill> : null}
              </p>
              <label className="grid gap-1">
                <span className="type-label text-ink-soft">{t("aiImportNameEn")}</span>
                <input
                  value={edit.nameEn}
                  onChange={(event) => setField(row, "nameEn", event.target.value)}
                  className="field"
                  data-testid="imported-draft-name-en"
                />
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
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" disabled={busy !== ""} onClick={() => void publish()} data-testid="imported-draft-publish">
          {busy === "publish" ? t("aiImportPublishing") : t("aiImportPublish")}
        </Button>
        <Button type="button" variant="ghost" disabled={busy !== ""} onClick={() => void discard()} data-testid="imported-draft-discard">
          {busy === "discard" ? t("aiImportDiscarding") : t("aiImportDiscard")}
        </Button>
        {note ? (
          <p className={`type-hint ${note.tone === "problem" ? "text-accent-ink" : ""}`} role="status" data-testid="imported-draft-note">
            {note.text}
          </p>
        ) : null}
      </div>
    </section>
  );
}
