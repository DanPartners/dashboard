"use client";

import { ChevronRight, FileUp, Mail, Pencil, type LucideIcon } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { featureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { usePlan } from "./pro-feature";

/** Where an owner sends their menu for Dan to build. The same address as on dan.partners. */
export const DAN_EMAIL = "hello@dan.partners";

/**
 * The three ways to a menu (DAN-220), as the website promises them: import a
 * file, type it in, or send it to Dan, who builds it. On the setup's items
 * step and on an empty menu.
 */
export function MenuWays({ onImport, onType, busy = false }: { onImport: () => void; onType: () => void; busy?: boolean }) {
  const { t } = useI18n();
  const shop = useShop();
  // Reading a photo, a PDF or a web page is Dan Pro's (DAN-144); a CSV file works on every plan.
  const reads = featureState(usePlan(), "SHOP_ASSISTANT") === "open";
  const subject = t("menuWaysSubject").replace("{shop}", shop.snapshot?.shop.name ?? "");
  const words = (Icon: LucideIcon, title: string, hint: string) => (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-tile bg-tint-1" aria-hidden>
        <Icon className="size-5" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block type-sub leading-snug">{title}</span>
        <span className="mt-0.5 block text-ink-soft">{hint}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
    </>
  );
  const row = "list-row flex cursor-pointer items-center gap-4 py-3.5 text-left disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <>
      <ul className="list-card" aria-label={t("menuWaysLabel")} data-testid="menu-ways">
        <li>
          <button type="button" className={row} disabled={busy} onClick={onImport} data-testid="menu-ways-import">
            {words(FileUp, t("menuWaysImport"), t(reads ? "menuWaysImportPro" : "menuWaysImportBasic"))}
          </button>
        </li>
        <li>
          <button type="button" className={row} disabled={busy} onClick={onType} data-testid="menu-ways-type">
            {words(Pencil, t("menuWaysType"), t("menuWaysTypeHint"))}
          </button>
        </li>
        <li>
          <a className={row} href={`mailto:${DAN_EMAIL}?subject=${encodeURIComponent(subject)}`} data-testid="menu-ways-send">
            {words(Mail, t("menuWaysSend"), t("menuWaysSendHint").replace("{email}", DAN_EMAIL))}
          </a>
        </li>
      </ul>
      {/* A menu that Dan builds comes with pictures made by AI: the owner checks each one (DAN-288). */}
      <p className="mt-3 px-1 type-hint text-ink-soft" data-testid="menu-ways-pictures">
        {t("menuWaysPictures")}
      </p>
    </>
  );
}
