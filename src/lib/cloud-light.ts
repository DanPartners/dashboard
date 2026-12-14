"use client";

import { useEffect, useState } from "react";
import { pingServer } from "./graphql-client";
import type { Session } from "./types";

/**
 * The one light in the corner: is the shop connected to the Dan cloud (RK,
 * 1 Dec 2026, DAN-94)? Every shop runs in the cloud, so there is one server
 * to watch, and two things say it is there: the cloud answers the shop's
 * ping, asked every 10 seconds and sooner while it is missing, and the shop's
 * live channel is open.
 *
 * Both, and the shop's last load worked: connected. Otherwise it says
 * Reconnecting… straight away (Connecting… before the first time), and
 * Disconnected once that has lasted 10 seconds (RK, 14 Dec 2026, DAN-154).
 * A drop of a second or two never reads as an error.
 *
 * Photos and the logo are sent only while it is connected.
 */

/** How often the cloud is checked while all is well. */
export const CHECK_EVERY_MS = 10_000;
/** How often while it is missing. */
export const CHECK_SOON_MS = 3_000;
/** How long without the cloud before the light says Disconnected rather than Reconnecting…. */
export const OFFLINE_AFTER_MS = 10_000;

export type Link = "checking" | "connected" | "reconnecting" | "offline";

/**
 * The light from whether the shop is connected now, whether it has been
 * since the sign-in opened, and for how long it has not been.
 */
export function linkFrom(state: { up: boolean; everUp: boolean; downForMs: number }): Link {
  if (state.up) return "connected";
  if (state.downForMs >= OFFLINE_AFTER_MS) return "offline";
  return state.everUp ? "reconnecting" : "checking";
}

/**
 * Whether the Dan cloud answers the sign-in's ping: null until the first
 * answer, and again whenever the sign-in changes. A change of `again` asks at
 * once (the owner tapped to try again).
 */
export function useCloudPing(session: Session | null, again = 0): boolean | null {
  const url = session?.mode === "remote" ? session.serverUrl : null;
  const token = session?.mode === "remote" ? session.token : null;
  const key = url && token ? `${url} ${token}` : null;
  // Kept with the sign-in it was found for, so a new sign-in starts unknown.
  const [found, setFound] = useState<{ key: string; up: boolean } | null>(null);

  useEffect(() => {
    if (!url || !token || !key) return;
    let cancelled = false;
    let timer = 0;
    const check = async () => {
      const up = await pingServer(url, fetch, token).then(
        () => true,
        () => false,
      );
      if (cancelled) return;
      setFound((current) => (current?.key === key && current.up === up ? current : { key, up }));
      timer = window.setTimeout(() => void check(), up ? CHECK_EVERY_MS : CHECK_SOON_MS);
    };
    void check();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [url, token, key, again]);

  return key && found?.key === key ? found.up : null;
}

/**
 * The corner's light for a sign-in (`key`), from whether the shop is
 * connected now. It counts the 10 seconds itself, so the light turns red
 * even while nothing else changes.
 */
export function useLink(key: string | null, up: boolean): Link {
  // Each drop (and each new sign-in) is numbered, so a late timer from an earlier drop counts for nothing.
  const [track, setTrack] = useState({ key, up, everUp: up, drop: 0 });
  let current = track;
  if (track.key !== key) current = { key, up, everUp: up, drop: track.drop + 1 };
  else if (track.up !== up) current = { key, up, everUp: track.everUp || up, drop: up ? track.drop : track.drop + 1 };
  if (current !== track) setTrack(current);

  // The drop that has lasted 10 seconds.
  const [late, setLate] = useState<number | null>(null);
  useEffect(() => {
    if (current.up) return;
    const drop = current.drop;
    const timer = window.setTimeout(() => setLate(drop), OFFLINE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [current.up, current.drop]);

  if (!key) return "checking";
  const downForMs = !current.up && late === current.drop ? OFFLINE_AFTER_MS : 0;
  return linkFrom({ up: current.up, everUp: current.everUp, downForMs });
}
