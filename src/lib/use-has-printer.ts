"use client";

import { useEffect, useState } from "react";
import { getPrinters, onPrinting } from "./printers";
import { useShop } from "./shop-context";
import { isVisitor } from "./visitor";

/** The last answer, per sign-in, so Settings does not bring its Printers line in late on each visit. */
let cached: { key: string; has: boolean } | null = null;

/**
 * Whether the shop has a printer set up (DAN-201), for a kind of shop whose
 * Settings lists Printers only then. The cloud is asked only while `ask`: the
 * other kinds always list it. False until known. Asked again when a printer
 * comes or goes on any device. A demo's visitor may not read printers.
 */
export function useHasPrinter(ask: boolean): boolean {
  const session = useShop().persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const key = ask && cloudUrl && cloudToken && !isVisitor(session) ? `${cloudUrl}:${cloudToken}` : "";
  const [has, setHas] = useState(() => cached !== null && cached.key === key && cached.has);
  useEffect(() => {
    if (!key || !cloudUrl || !cloudToken) return;
    let live = true;
    const load = () =>
      void getPrinters(cloudUrl, cloudToken)
        .then((printers) => {
          cached = { key, has: printers.length > 0 };
          if (live) setHas(cached.has);
        })
        // Not known: the page keeps what it had.
        .catch(() => undefined);
    load();
    const stop = onPrinting(load);
    return () => {
      live = false;
      stop();
    };
  }, [key, cloudUrl, cloudToken]);
  return key ? has : false;
}
