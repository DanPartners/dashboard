"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { backOnSale, whyNotMarked } from "@/lib/back-on-sale";
import { primaryName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import type { MenuItem } from "@/lib/types";
import { Button, IconButton } from "./ui";

/**
 * What a rejected or cancelled order put back on sale (DAN-211, text 39): a
 * line for each dish, with one button to mark it sold out again. Last on its
 * page and held in sight above the screen's foot, clear of a phone's round
 * buttons: Reject may have been pressed far down a column. Many dishes scroll
 * inside it, so it never takes more than a third of the screen.
 */
export function BackOnSale() {
  const shop = useShop();
  const dishes = backOnSale(shop.gaveBack, shop.snapshot?.items ?? []);
  // The box is there, empty, before its words: a screen reader reads what is put into it, not always one that arrives full.
  return (
    <div className={dishes.length > 0 ? "no-print sticky bottom-[var(--float-top)] z-20 mt-4 max-w-form md:bottom-4" : undefined} role="status" data-testid="back-on-sale">
      {dishes.length > 0 ? (
        <ul className="max-h-[33dvh] divide-y divide-rule-faint overflow-y-auto rounded-panel bg-paper-raised px-4 shadow-float">
          {dishes.map((item) => (
            <Line key={item.id} item={item} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Line({ item }: { item: MenuItem }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  const markSoldOut = () => {
    setBusy(true);
    setFailed(null);
    shop
      .updateItem(item.id, { soldOut: true })
      .catch((error: unknown) => setFailed(error))
      .finally(() => setBusy(false));
  };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-testid="back-on-sale-line" data-number={item.number}>
      <p className="min-w-0 flex-[1_1_12rem]">
        {t("menuBackOnSale")
          .replace("{count}", String(item.remaining ?? 0))
          .replace("{name}", () => `${item.number} ${primaryName(item.nameEn, item.nameZh, locale)}`)}
      </p>
      <span className="flex items-center gap-2">
        <Button type="button" variant="neutral" size="sm" disabled={busy} onClick={markSoldOut} data-testid="back-on-sale-mark">
          {t("menuMarkSoldOut")}
        </Button>
        <IconButton label={t("printingDismiss")} onClick={() => shop.forgetGaveBack(item.id)}>
          <X className="size-5" aria-hidden />
        </IconButton>
      </span>
      {failed ? (
        <span className="basis-full type-hint text-accent-ink" role="alert">
          {whyNotMarked(failed, { soldOut: true }, t)}
        </span>
      ) : null}
    </li>
  );
}
