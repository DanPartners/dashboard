"use client";

import { useI18n } from "@/lib/i18n";
import { Button } from "./ui";

/**
 * What stands where a page's content would, when its load was lost (DAN-211,
 * text 72): what could not be loaded, and "Try again". The page asks again by
 * itself too (`useAskAgain`), so the button is for somebody who will not wait.
 */
export function CouldNotLoad({ message, again, className = "", testId }: { message?: string; again: () => void; className?: string; testId?: string }) {
  const { t } = useI18n();
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${className}`} data-testid={testId}>
      <p className="notice-bad type-hint min-w-0" role="alert">
        {message ?? t("loadFailed")}
      </p>
      <Button variant="neutral" onClick={again} data-testid="try-again">
        {t("retry")}
      </Button>
    </div>
  );
}
