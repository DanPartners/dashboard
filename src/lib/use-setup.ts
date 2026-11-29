"use client";

import { useEffect, useState } from "react";
import { getSetup } from "./setup";
import { useIsOwner, useShop } from "./shop-context";

/**
 * The cloud address and sign-in the guided setup talks to, or null when the
 * setup is not for this session: only the owner has one, never the counter
 * PIN, never the demo, and only a sign-in that reaches the Dan cloud.
 */
export function useSetupAccess(): { cloudUrl: string; cloudToken: string } | null {
  const shop = useShop();
  const isOwner = useIsOwner();
  const session = shop.persisted.session;
  if (!isOwner || !session || session.mode === "demo" || !session.cloudUrl || !session.cloudToken) return null;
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
