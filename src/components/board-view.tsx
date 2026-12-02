"use client";

import { useState } from "react";
import { useBoardPaper } from "@/lib/use-board-colour";
import { boardFor, columnName, DEFAULT_BOARD, presetOf, PRESETS, shownColour, type BoardPreset } from "@/lib/board";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { useIsOwner, useShop } from "@/lib/shop-context";

const PRESET_WORDS: Record<BoardPreset, { name: CopyKey; hint: CopyKey }> = {
  standard: { name: "presetStandard", hint: "presetStandardHint" },
  own_till: { name: "presetOwnTill", hint: "presetOwnTillHint" },
};

/**
 * The board's columns: one of two presets, picked by the owner (RK, 1 Dec
 * 2026, DAN-90). There is no column editor. Picking one saves it; tickets in
 * the second column move to the new one's. Anyone else reads it.
 */
export function BoardView({ children }: { children?: React.ReactNode }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const isOwner = useIsOwner();
  const paper = useBoardPaper();
  const current = presetOf(shop.snapshot?.board ?? DEFAULT_BOARD);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  const pick = (preset: BoardPreset) => {
    if (preset === current || busy) return;
    setBusy(true);
    setMessage(null);
    void shop
      .setBoardPreset(preset)
      .then(() => setMessage({ text: t("boardPresetSaved"), failed: false }))
      .catch((error: unknown) => setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined), failed: true }))
      .finally(() => setBusy(false));
  };

  return (
    <div>
      <section aria-labelledby="board-title">
        <h2 id="board-title" className="type-section">
          {t("boardColumns")}
        </h2>
        <p className="mt-1 mb-4 max-w-read text-ink-soft">{t("boardLede")}</p>
        {!isOwner ? (
          <p className="mb-4 notice" data-testid="board-owner-only">
            {t("boardOwnerOnly")}
          </p>
        ) : null}
        <fieldset className="grid max-w-list gap-3 md:grid-cols-2" data-testid="board-presets" data-preset={current}>
          <legend className="sr-only">{t("boardColumns")}</legend>
          {PRESETS.map((preset) => {
            const on = preset === current;
            return (
              <label
                key={preset}
                className={`flex flex-col border-2 p-4 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink ${on ? "border-ink bg-paper-deep" : "border-rule bg-paper-raised"} ${isOwner ? "cursor-pointer" : "cursor-not-allowed opacity-70"}`}
                data-testid={`board-preset-${preset}`}
              >
                <span className="flex items-center gap-3 type-sub leading-tight">
                  <input type="radio" name="board-preset" value={preset} checked={on} disabled={!isOwner || busy} onChange={() => pick(preset)} className="size-5 shrink-0" />
                  {t(PRESET_WORDS[preset].name)}
                </span>
                <span className="mt-2 block type-hint text-ink-soft">{t(PRESET_WORDS[preset].hint)}</span>
                <ol className="mt-3 flex flex-wrap gap-2" aria-label={t(PRESET_WORDS[preset].name)} data-testid="board-columns">
                  {boardFor(preset).columns.map((column) => (
                    <li key={column.id} className="border border-l-4 border-rule bg-paper px-2 py-1 text-sm" style={{ borderLeftColor: shownColour(column.colour, paper).colour }} data-column={column.id}>
                      {columnName(column, locale)}
                    </li>
                  ))}
                </ol>
              </label>
            );
          })}
        </fieldset>
        {message ? (
          <p className={`mt-4 notice ${message.failed ? "text-accent-ink" : "border-ok"}`} role={message.failed ? "alert" : "status"} data-testid="board-message">
            {message.text}
          </p>
        ) : null}
      </section>
      {children}
    </div>
  );
}
