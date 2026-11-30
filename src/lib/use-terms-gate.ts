"use client";

import { useCallback, useEffect, useState } from "react";
import { getDanTerms, type DanTerms } from "./dan-terms";
import { useIsOwner, useShop } from "./shop-context";

/** Sign-ins that have accepted in this tab: known at once, with no round trip. */
const cleared = new Set<string>();

export type TermsGate =
  | { state: "checking" | "clear" }
  | { state: "needed"; status: DanTerms; cloudUrl: string; cloudToken: string; accepted: () => void };

/**
 * Whether the owner must accept Dan's terms before carrying on (RK, 30 Nov
 * 2026, DAN-73). Asked only for the owner's own sign-in that reaches the Dan
 * cloud: never staff with a PIN (service does not stop), never a Dan support
 * session (the acceptance is the owner's own), never the demo. A check that
 * fails, or a server that cannot say, counts as clear, so nobody is locked
 * out by a passing hiccup.
 */
export function useTermsGate(): TermsGate {
  const shop = useShop();
  const isOwner = useIsOwner();
  const session = shop.persisted.session;
  const asked = isOwner && session && session.mode !== "demo" && !session.support;
  const cloudUrl = asked ? (session.cloudUrl ?? null) : null;
  const cloudToken = cloudUrl && asked ? (session.cloudToken ?? null) : null;
  const [found, setFound] = useState<{ token: string; status: DanTerms | null } | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!cloudUrl || !cloudToken || cleared.has(cloudToken)) return;
    let cancelled = false;
    getDanTerms(cloudUrl, cloudToken)
      .then((status) => {
        if (!cancelled) setFound({ token: cloudToken, status });
      })
      .catch(() => {
        if (!cancelled) setFound({ token: cloudToken, status: null });
      });
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken]);

  const accepted = useCallback(() => {
    if (cloudToken) cleared.add(cloudToken);
    setTick((n) => n + 1);
  }, [cloudToken]);

  if (!cloudUrl || !cloudToken || cleared.has(cloudToken)) return { state: "clear" };
  if (!found || found.token !== cloudToken) return { state: "checking" };
  if (!found.status?.needsAcceptance || !found.status.terms) return { state: "clear" };
  return { state: "needed", status: found.status, cloudUrl, cloudToken, accepted };
}
