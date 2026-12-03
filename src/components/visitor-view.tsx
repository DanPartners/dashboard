"use client";

import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { isVisitor } from "@/lib/visitor";

/** Whether the person signed in is a demo shop's visitor (DAN-111). */
export function useVisitor(): boolean {
  return isVisitor(useShop().persisted.session);
}

/**
 * For a demo shop's visitor (DAN-111): this page can be looked at, not
 * changed. Nothing for the owner.
 */
export function VisitorNote({ className = "mb-5" }: { className?: string }) {
  const { t } = useI18n();
  if (!useVisitor()) return null;
  return (
    <p className={`${className} max-w-form notice type-hint`} role="note" data-testid="visitor-read-only">
      {t("visitorReadOnly")}
    </p>
  );
}

/**
 * The owner's controls, for a demo shop's visitor switched off where they
 * stand (DAN-111): every field, switch and button inside is disabled, so the
 * page reads exactly as the owner's does. Links still work. The cloud
 * refuses a visitor's changes anyway (`demo_read_only`).
 */
export function ReadOnly({ children }: { children: React.ReactNode }) {
  if (!useVisitor()) return <>{children}</>;
  return (
    <fieldset disabled className="m-0 min-w-0 border-0 p-0" data-testid="read-only">
      {children}
    </fieldset>
  );
}
