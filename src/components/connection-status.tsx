"use client";

import { useI18n, type CopyKey } from "@/lib/i18n";
import type { Link } from "@/lib/cloud-light";
import { useShop } from "@/lib/shop-context";
import type { Session } from "@/lib/types";

const LINK_WORDS: Record<Link, CopyKey> = {
  checking: "statusReconnecting",
  connected: "statusConnected",
  reconnecting: "statusReconnecting",
  offline: "statusOffline",
};

const LIGHT: Record<Link, string> = {
  checking: "bg-warn",
  connected: "bg-ok",
  reconnecting: "bg-warn",
  offline: "bg-bad",
};

/**
 * The top right of every screen: one light, the Dan cloud, where every shop
 * runs (RK, 1 Dec 2026, DAN-94). Green while it answers, amber for a missed
 * check or two, red once it has missed three. Nothing to tap.
 *
 * `mini` is the corner's form (DAN-78): on a phone the light alone. The words
 * are always there for a screen reader.
 */
export function ConnectionStatus({ session, compact = false, mini = false }: { session: Session; compact?: boolean; mini?: boolean }) {
  const { t } = useI18n();
  const { cloud } = useShop();

  if (session.mode === "demo") {
    return (
      <p className={`type-tag text-ink-soft ${mini ? "max-md:text-xs max-md:tracking-[0.08em]" : ""}`} data-testid="connection-status">
        {mini ? (
          t("statusDemoShort")
        ) : compact ? (
          <>
            <span className="sm:hidden">{t("statusDemoShort")}</span>
            <span className="hidden sm:inline">{t("statusDemo")}</span>
          </>
        ) : (
          t("statusDemo")
        )}
      </p>
    );
  }

  return (
    <p className="flex items-center gap-1.5 type-tag text-ink" data-testid="connection-status" data-cloud={cloud} data-home="cloud" title={session.serverUrl ?? undefined}>
      <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-full ${LIGHT[cloud]}`} />
      <span aria-hidden className={mini ? "hidden md:inline" : undefined}>
        {mini || compact ? t("statusCloud") : t("statusCloudHome")}
      </span>
      <span className="sr-only">{`${t("statusCloudHome")}: ${t(LINK_WORDS[cloud])}`}</span>
    </p>
  );
}
