"use client";

import { primaryName } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { TicketDetail } from "@/lib/ticket";
import type { OrderLine } from "@/lib/types";

/**
 * What was chosen for an item, under its name: each option, then each add-on
 * on the item (marked with a plus), in the reader's language.
 */
export function LineDetails({ details, className = "type-hint text-ink-soft" }: { details: TicketDetail[]; className?: string }) {
  const { locale } = useI18n();
  if (details.length === 0) return null;
  return (
    <span className={`block ${className}`} data-testid="line-details">
      {details.map((detail) => `${detail.addon ? "+ " : ""}${primaryName(detail.nameEn, detail.nameZh, locale)}`).join(" · ")}
    </span>
  );
}

/**
 * A set meal's parts, quietly under the set (DAN-93): each item's number and
 * name, and how many in all when more than one. Nothing for a plain item.
 */
export function SetParts({ parts, className = "type-hint text-ink-soft" }: { parts: OrderLine["components"]; className?: string }) {
  const { locale } = useI18n();
  if (parts.length === 0) return null;
  return (
    <span className={`block ${className}`} data-testid="set-parts">
      {parts.map((part) => `${part.number} ${primaryName(part.nameEn, part.nameZh, locale)}${part.qty > 1 ? ` ×${part.qty}` : ""}`).join(" · ")}
    </span>
  );
}
