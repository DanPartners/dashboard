"use client";

import { useEffect, useState } from "react";
import { getSetup } from "./setup";
import { useShop } from "./shop-context";
import { isVisitor } from "./visitor";

/**
 * The cloud address and sign-in the guided setup talks to, or null when the
 * setup is not for this session: never a demo shop's visitor (DAN-111), and
 * only a sign-in that reaches the Dan cloud.
 */
export function useSetupAccess(): { cloudUrl: string; cloudToken: string } | null {
  const shop = useShop();
  const session = shop.persisted.session;
  if (!session || isVisitor(session) || !session.cloudUrl || !session.cloudToken) return null;
  return { cloudUrl: session.cloudUrl, cloudToken: session.cloudToken };
}

/** True while the owner's setup is not finished (for the link in Settings). False while unknown. */
export function useSetupPending(): boolean {
  const access = useSetupAccess();
  const cloudUrl = access?.cloudUrl ?? null;
  const cloudToken = access?.cloudToken ?? null;
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    getSetup(cloudUrl, cloudToken)
      .then((progress) => {
        if (!cancelled) setPending(!progress.done);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken]);
  return Boolean(cloudUrl && cloudToken) && pending;
}

/** Setups finished in this tab, by sign-in token: finishing is known at once, with no round trip. */
const finished = new Set<string>();
const listeners = new Set<() => void>();

/** The setup screen calls this when the owner finishes, for each token the tab signs in with. */
export function markSetupFinished(...tokens: (string | null | undefined)[]): void {
  for (const token of tokens) if (token) finished.add(token);
  listeners.forEach((listener) => listener());
}

export type SetupGate = "checking" | "done" | "pending";

/**
 * Whether this shop's guided setup is finished (RK, 29 Nov 2026): until it is,
 * the owner can only do the setup. Asked for every sign-in to the Dan cloud
 * but a demo shop's visitor's (DAN-111). A check that fails counts as done,
 * so nobody is locked out by a passing hiccup.
 */
export function useSetupGate(): SetupGate {
  const shop = useShop();
  const session = shop.persisted.session;
  const url = session?.mode === "remote" && !isVisitor(session) ? (session.serverUrl ?? null) : null;
  const token = url ? (session?.token ?? null) : null;
  const [state, setState] = useState<{ token: string; gate: SetupGate } | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  useEffect(() => {
    if (!url || !token) return;
    let cancelled = false;
    getSetup(url, token)
      .then((progress) => {
        if (!cancelled) setState({ token, gate: progress.done ? "done" : "pending" });
      })
      .catch(() => {
        if (!cancelled) setState({ token, gate: "done" });
      });
    return () => {
      cancelled = true;
    };
  }, [url, token]);
  if (!url || !token || finished.has(token)) return "done";
  if (!state || state.token !== token) return "checking";
  return state.gate;
}
