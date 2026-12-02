"use client";

import { useEffect, useState } from "react";
import { pingServer } from "./graphql-client";
import type { Session } from "./types";

/**
 * The one light in the corner: is the Dan cloud there (RK, 1 Dec 2026,
 * DAN-94)? Every shop runs in the cloud, so there is one server to watch. It
 * is asked the shop's ping every 10 seconds, and sooner while it is missing,
 * so the light turns green again within seconds of the cloud coming back.
 * Photos and the logo are sent only while it is green.
 */

/** How often the cloud is checked while all is well. */
export const CHECK_EVERY_MS = 10_000;
/** How often while it is missing checks. */
export const CHECK_SOON_MS = 3_000;
/** Missed checks in a row before the light shows offline rather than reconnecting. */
export const OFFLINE_AFTER = 3;

export type Link = "checking" | "connected" | "reconnecting" | "offline";

/** Connected, then reconnecting for a couple of missed checks, then offline. */
export function linkFrom(misses: number, everChecked: boolean): Link {
  if (!everChecked) return "checking";
  if (misses === 0) return "connected";
  return misses < OFFLINE_AFTER ? "reconnecting" : "offline";
}

/**
 * The Dan cloud light for a sign-in. Checking until the first answer, and
 * again whenever the sign-in changes. The demo has no cloud: always checking.
 */
export function useCloudLight(session: Session | null): Link {
  const url = session?.mode === "remote" ? session.serverUrl : null;
  const token = session?.mode === "remote" ? session.token : null;
  const key = url && token ? `${url} ${token}` : null;
  // Kept with the sign-in it was found for, so a new sign-in starts at checking.
  const [found, setFound] = useState<{ key: string; link: Link } | null>(null);

  useEffect(() => {
    if (!url || !token || !key) return;
    let cancelled = false;
    let timer = 0;
    let misses = 0;
    const check = async () => {
      const up = await pingServer(url, fetch, token).then(
        () => true,
        () => false,
      );
      if (cancelled) return;
      misses = up ? 0 : misses + 1;
      const link = linkFrom(misses, true);
      setFound((current) => (current?.key === key && current.link === link ? current : { key, link }));
      timer = window.setTimeout(() => void check(), misses > 0 ? CHECK_SOON_MS : CHECK_EVERY_MS);
    };
    void check();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [url, token, key]);

  return key && found?.key === key ? found.link : "checking";
}
