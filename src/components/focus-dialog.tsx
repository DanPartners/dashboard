"use client";

import { useRouter } from "next/navigation";
import { enterFullscreen, focusRoute, type Focus } from "@/lib/focus";
import { useI18n } from "@/lib/i18n";
import { writePersisted } from "@/lib/storage";
import { Dialog } from "./ui";
import { useVisitor } from "./visitor-view";

/**
 * Picks what this tablet is locked to: New order, the orders board, or the
 * kitchen screen while the shop uses it (DAN-133). Anyone signed in can; a
 * demo shop's visitor only to the board (DAN-111).
 */
export function FocusDialog({ open, kitchen = false, onClose }: { open: boolean; kitchen?: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const visitor = useVisitor();

  const lock = (focus: Focus) => {
    // Full screen needs this tap: asked before anything else happens (DAN-178).
    enterFullscreen();
    writePersisted({ focus });
    onClose();
    router.replace(focusRoute(focus));
  };

  const choice = (testId: string, name: string, hint: string, focus: Focus) => (
    <div key={testId} className="rounded-panel border border-rule bg-paper-raised p-3">
      <button
        type="button"
        className="flex min-h-control w-full cursor-pointer flex-col items-start text-left transition-transform duration-75 active:scale-[0.99]"
        onClick={() => lock(focus)}
        data-testid={testId}
      >
        <span className="type-sub leading-tight">
          {t("focusStart")} {name}
        </span>
        <span className="type-hint text-ink-soft">{hint}</span>
      </button>
    </div>
  );

  return (
    <Dialog open={open} title={t("focusTitle")} onClose={onClose}>
      <p className="mb-4 text-ink-soft">{t("focusLede")}</p>
      <div className="space-y-3" data-testid="focus-dialog">
        {visitor ? null : choice("focus-till", t("navTill"), t("focusTillHint"), { position: "till" })}
        {choice("focus-board", t("focusBoard"), t("focusBoardHint"), { position: "board" })}
        {kitchen && !visitor ? choice("focus-kitchen", t("navKitchen"), t("focusKitchenHint"), { position: "stations" }) : null}
      </div>
    </Dialog>
  );
}
