"use client";

import { useI18n, type CopyKey } from "@/lib/i18n";
import type { Link } from "@/lib/cloud-light";
import { useShop } from "@/lib/shop-context";
import type { Session } from "@/lib/types";
import { isVisitor } from "@/lib/visitor";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { buttonClass } from "./ui";

const LINK_WORDS: Record<Link, CopyKey> = {
  checking: "statusConnecting",
  connected: "statusConnected",
  reconnecting: "statusReconnecting",
  offline: "statusDisconnected",
};

const LIGHT: Record<Link, string> = {
  checking: "bg-warn",
  connected: "bg-ok",
  reconnecting: "bg-warn",
  offline: "bg-bad",
};

/**
 * The top right of every screen: one light, the Dan cloud, where every shop
 * runs (RK, 1 Dec 2026, DAN-94), demo shops included.
 *
 * Connected: green, with the cloud's name (Demo for a demo shop). A drop says
 * Reconnecting… in amber at once, and Disconnected in red once it has lasted
 * 10 seconds (RK, 14 Dec 2026, DAN-154): there is no notice across the top.
 * Disconnected is a button that tries again now.
 *
 * `mini` is the corner's form (DAN-78): on a phone the light alone while
 * connected, and the word too while it is not. A screen reader hears each
 * change.
 */
export function ConnectionStatus({ session, compact = false, mini = false }: { session: Session; compact?: boolean; mini?: boolean }) {
  const { t } = useI18n();
  const { cloud, retryRemote } = useShop();

  // A demo shop is in the Dan cloud like any other (DAN-111): its light is the cloud's, and its word says Demo.
  const visitor = isVisitor(session);
  const name = mini || compact ? t(visitor ? "statusDemoShort" : "statusCloud") : t(visitor ? "statusDemo" : "statusCloudHome");
  const connected = cloud === "connected";
  const word = connected ? name : t(LINK_WORDS[cloud]);
  const light = <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-full ${LIGHT[cloud]}`} />;
  const shown = (
    <span aria-hidden className={mini && connected ? "hidden md:inline" : "whitespace-nowrap"}>
      <Roll variant="fade">{word}</Roll>
    </span>
  );
  const heard = <span className="sr-only">{`${t("statusCloudHome")}: ${t(LINK_WORDS[cloud])}`}</span>;
  const common = {
    "data-testid": "connection-status",
    "data-cloud": cloud,
    "data-home": "cloud",
    "data-visitor": visitor ? "true" : undefined,
  } as const;

  if (cloud === "offline") {
    return (
      <button
        type="button"
        {...common}
        className={buttonClass("danger", "sm")}
        data-tip={t("statusTryAgain")}
        onClick={() => void retryRemote().catch(() => undefined)}
      >
        <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full bg-on-status" />
        {shown}
        <span className="sr-only">{`${t("statusCloudHome")}: ${t(LINK_WORDS[cloud])}. ${t("statusTryAgain")}`}</span>
      </button>
    );
  }

  return (
    <p {...common} role="status" className="flex items-center gap-1.5 type-tag text-ink" title={session.serverUrl ?? undefined}>
      {light}
      {shown}
      {heard}
    </p>
  );
}
