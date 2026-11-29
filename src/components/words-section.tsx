"use client";

import { useEffect, useState } from "react";
import type { ShopTemplate } from "@/lib/cloud";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { getShopTemplate } from "@/lib/setup";
import { useIsOwner, useShop } from "@/lib/shop-context";
import { MAX_WORD, RESTAURANT_WORDS, startingBoxes, wordsChange, wordsForTemplate, type WordField, type Words } from "@/lib/words";
import { Button, TextField } from "./ui";

type Note = { text: string; failed: boolean } | null;

/** The words the owner can change, one row each: what it is, then its English and Chinese boxes. */
const ROWS: { label: CopyKey; en: WordField; zh: WordField }[] = [
  { label: "wordsCatalog", en: "catalogEn", zh: "catalogZh" },
  { label: "wordsItem", en: "itemEn", zh: "itemZh" },
  { label: "wordsItems", en: "itemsEn", zh: "itemsZh" },
  { label: "wordsPreparing", en: "preparingEn", zh: "preparingZh" },
];

/**
 * Settings, Shop, Words (owner only): what the shop calls what it sells, in
 * English and Chinese, and whether customers confirm allergens before they
 * order. Saved where the other owner settings are (the Dan cloud, or the
 * demo's browser); the business type's own words are the placeholders.
 */
export function WordsSection({ readOnly = false }: { readOnly?: boolean }) {
  const shop = useShop();
  const isOwner = useIsOwner();
  const words = shop.snapshot?.words;
  const session = shop.persisted.session;
  const cloudUrl = session?.mode === "remote" ? session.cloudUrl : null;
  const cloudToken = session?.mode === "remote" ? session.cloudToken : null;
  const [template, setTemplate] = useState<ShopTemplate | null>(null);
  const [note, setNote] = useState<Note>(null);

  // The business type is the cloud's to say. Without it (the demo, a shop server on its own) it is a restaurant.
  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    getShopTemplate(cloudUrl, cloudToken)
      .then((found) => {
        if (!cancelled) setTemplate(found);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken]);

  if (!isOwner || !words) return null;
  const type = wordsForTemplate(template);
  // Starts again when the words change (a save, or the owner's change from another tablet).
  return <WordsForm key={JSON.stringify([words, template])} words={words} type={type} readOnly={readOnly} note={note} setNote={setNote} />;
}

function WordsForm({ words, type, readOnly, note, setNote }: { words: Words; type: Words; readOnly: boolean; note: Note; setNote: (note: Note) => void }) {
  const { t } = useI18n();
  const shop = useShop();
  const start = startingBoxes(words, type);
  const [boxes, setBoxes] = useState(start);
  const [allergen, setAllergen] = useState(words.allergenCheck);
  const [busy, setBusy] = useState(false);

  const failed = (error: unknown) => setNote({ text: cloudMessage(error, t), failed: true });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const change = wordsChange(start, boxes, words.allergenCheck, allergen);
    if (Object.keys(change).length === 0) return setNote({ text: t("wordsSaved"), failed: false });
    setNote(null);
    setBusy(true);
    try {
      await shop.saveWords(change);
      setNote({ text: t("wordsSaved"), failed: false });
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setNote(null);
    setBusy(true);
    try {
      await shop.resetWords();
      setNote({ text: t("wordsResetDone"), failed: false });
    } catch (error) {
      failed(error);
    } finally {
      setBusy(false);
    }
  }

  const edit = (field: WordField, value: string) => {
    setNote(null);
    setBoxes((current) => ({ ...current, [field]: value }));
  };

  return (
    <section aria-labelledby="words-title" className="no-print mt-10 max-w-3xl border-t border-rule pt-8" data-testid="words-section">
      <h2 id="words-title" className="font-display text-2xl">
        {t("wordsTitle")}
      </h2>
      <p className="mt-1 mb-4 text-ink-soft">{t("wordsLede")}</p>
      <form onSubmit={save} className="space-y-6">
        {ROWS.map((row) => (
          <fieldset key={row.label} className="min-w-0" data-testid={`words-${row.en.replace(/En$/, "")}`}>
            <legend className="mb-2 font-display text-lg">{t(row.label)}</legend>
            <div className="grid gap-4 md:grid-cols-2">
              <TextField
                name={`words-${row.en}`}
                label={t("wordsEnglish")}
                value={boxes[row.en]}
                maxLength={MAX_WORD}
                placeholder={type[row.en] || RESTAURANT_WORDS[row.en]}
                disabled={readOnly}
                onChange={(event) => edit(row.en, event.target.value)}
              />
              <TextField
                name={`words-${row.zh}`}
                label={t("wordsChinese")}
                value={boxes[row.zh]}
                maxLength={MAX_WORD}
                placeholder={type[row.zh] || RESTAURANT_WORDS[row.zh]}
                disabled={readOnly}
                lang="zh-Hant"
                onChange={(event) => edit(row.zh, event.target.value)}
              />
            </div>
          </fieldset>
        ))}
        <div className="flex items-center justify-between gap-4 border-y border-rule py-3">
          <div className="min-w-0">
            <p className="font-display text-lg">{t("wordsAllergen")}</p>
            <p className="text-sm text-ink-soft">{t("wordsAllergenHint")}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={allergen}
            aria-label={t("wordsAllergen")}
            disabled={readOnly}
            data-testid="switch-allergen-check"
            className={`relative h-11 w-20 shrink-0 cursor-pointer border transition-colors active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${allergen ? "border-ink bg-ink" : "border-rule bg-paper-deep"}`}
            onClick={() => {
              setNote(null);
              setAllergen(!allergen);
            }}
          >
            <span className={`absolute top-1 size-8 bg-paper transition-[left] ${allergen ? "left-[calc(100%-2.25rem)]" : "left-1"}`} aria-hidden />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="accent" disabled={busy || readOnly} data-testid="words-save">
            {t("wordsSave")}
          </Button>
          <Button type="button" variant="line" disabled={busy || readOnly} onClick={() => void reset()} data-testid="words-reset">
            {t("wordsReset")}
          </Button>
          {note ? (
            <p className={`text-sm ${note.failed ? "text-accent-ink" : "text-ink-soft"}`} role={note.failed ? "alert" : "status"} data-testid="words-status">
              {note.text}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
