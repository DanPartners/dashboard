"use client";

import { useI18n, type CopyKey } from "@/lib/i18n";
import type { Link } from "@/lib/cloud-light";
import { useShop } from "@/lib/shop-context";
import type { Session } from "@/lib/types";
import { isVisitor } from "@/lib/visitor";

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
 * runs (RK, 1 Dec 2026, DAN-94), demo shops included. Green while it
 * answers, amber for a missed check or two, red once it has missed three.
 * Nothing to tap.
 *
 * `mini` is the corner's form (DAN-78): on a phone the light alone. The words
 * are always there for a screen reader.
 */
export function ConnectionStatus({ session, compact = false, mini = false }: { session: Session; compact?: boolean; mini?: boolean }) {
  const { t } = useI18n();
  const { cloud } = useShop();

  // A demo shop is in the Dan cloud like any other (DAN-111): its light is the cloud's, and its word says Demo.
  const visitor = isVisitor(session);
  const word = mini || compact ? t(visitor ? "statusDemoShort" : "statusCloud") : t(visitor ? "statusDemo" : "statusCloudHome");

  return (
    <p className="flex items-center gap-1.5 type-tag text-ink" data-testid="connection-status" data-cloud={cloud} data-home="cloud" data-visitor={visitor ? "true" : undefined} title={session.serverUrl ?? undefined}>
      <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-full ${LIGHT[cloud]}`} />
      <span aria-hidden className={mini ? "hidden md:inline" : undefined}>
        {word}
      </span>
      <span className="sr-only">{`${t("statusCloudHome")}: ${t(LINK_WORDS[cloud])}`}</span>
    </p>
  );
}
