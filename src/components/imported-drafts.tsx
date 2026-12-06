"use client";

import { useEffect, useState } from "react";
import {
  getImportRows,
  lowConfidence,
  missingPrice,
  publishImported,
  refreshImportDrafts,
  rememberImport,
  subscribeImport,
  type ImportRow,
} from "@/lib/ai";
import { DanError } from "@/lib/errors";
import { formatPence, parsePoundsToPence, primaryName, secondaryName } from "@/lib/format";
import { cloudMessage, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { isVisitor } from "@/lib/visitor";
import { Button, Pill } from "./ui";

/**
 * Menu, imported draft: lines the assistant read, with a low confidence or a
 * missing price marked. Publish uses the menu's own save. Hidden when there
 * is nothing waiting.
 */
export function ImportedDraftReview() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const rows = useSyncRows();
  const session = shop.persisted.session;
  const visitor = isVisitor(session);
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const cloudUrl = session?.serverUrl ?? "";
  const token = session?.token ?? "";

  useEffect(() => {
    if (visitor || !cloudUrl || !token) return;
    let current = true;
    refreshImportDrafts(cloudUrl, token).catch(() => {
      if (current) setNote(null);
    });
    return () => {
      current = false;
    };
  }, [visitor, cloudUrl, token]);

  if (visitor || rows.length === 0) return null;

  const categories = shop.snapshot?.categories ?? [];
  const items = shop.snapshot?.items ?? [];
  const categoryId = categories[0]?.id ?? "";
  const nextNumber = items.reduce((max, item) => Math.max(max, item.number), 0) + 1;

  const priced = rows.map((row, index) => {
    if (!missingPrice(row.pricePence)) return row;
    const typed = prices[index];
    const parsed = typed ? parsePoundsToPence(typed) : null;
    return { ...row, pricePence: parsed };
  });
  const ready = priced.filter((row) => !missingPrice(row.pricePence));
  const needsCreate = ready.some((row) => !row.id);

  const publish = async () => {
    setNote(null);
    if (ready.length === 0) {
      setNote(t("aiImportLeft"));
      return;
    }
    if (needsCreate && !categoryId) {
      setNote(t("aiImportNeedCategory"));
      return;
    }
    setBusy(true);
    try {
      const left = await shop.editMenu((client) => publishImported(client, priced, categoryId, nextNumber));
      rememberImport(left);
      setPrices({});
      setNote(left.length > 0 ? t("aiImportLeft") : t("aiImportPublished"));
    } catch (error) {
      setNote(error instanceof DanError ? cloudMessage(error, t) : t("errGeneric"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-6 max-w-list rounded-panel border border-rule bg-paper-raised p-4" data-testid="imported-draft">
      <h2 className="type-section">{t("aiImportTitle")}</h2>
      <p className="mt-1 type-hint text-ink-soft">{t("aiImportLede")}</p>
      <ul className="mt-3 divide-y divide-rule border-y border-rule">
        {rows.map((row, index) => {
          const low = lowConfidence(row.confidence);
          const missing = missingPrice(priced[index]?.pricePence ?? row.pricePence);
          return (
            <li
              key={`${row.id ?? "new"}-${row.nameEn}`}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3"
              data-testid="imported-draft-row"
              data-low={low ? "true" : "false"}
              data-missing-price={missing ? "true" : "false"}
            >
              <span className="min-w-0 flex-1">
                <span className="block">{primaryName(row.nameEn, row.nameZh, locale)}</span>
                <span className="block font-zh text-sm text-ink-soft">{secondaryName(row.nameEn, row.nameZh, locale)}</span>
              </span>
              {low ? <Pill tone="accent">{t("aiImportLow")}</Pill> : null}
              {missing ? <Pill tone="strong">{t("aiImportNoPrice")}</Pill> : null}
              {missing ? (
                <label className="flex items-center gap-2">
                  <span className="sr-only">{t("aiImportPrice")}</span>
                  <input
                    inputMode="decimal"
                    value={prices[index] ?? ""}
                    placeholder={t("aiImportPrice")}
                    onChange={(event) => setPrices((current) => ({ ...current, [index]: event.target.value }))}
                    className="field w-28"
                    data-testid="imported-draft-price"
                  />
                </label>
              ) : (
                <span className="font-display tabular-nums">{formatPence(row.pricePence ?? 0)}</span>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button type="button" disabled={busy} onClick={() => void publish()} data-testid="imported-draft-publish">
          {busy ? t("aiImportPublishing") : t("aiImportPublish")}
        </Button>
        {note ? (
          <p className="type-hint" role="status" data-testid="imported-draft-note">
            {note}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function useSyncRows(): ImportRow[] {
  const [rows, setRows] = useState<ImportRow[]>(() => getImportRows());
  useEffect(() => subscribeImport(() => setRows(getImportRows())), []);
  return rows;
}
