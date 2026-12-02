"use client";

import { useEffect, useRef, useState } from "react";
import { onArrival } from "@/lib/arrivals";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { soundForArrival } from "@/lib/sound-queue";
import { audioUnlocked, playSound, unlockAudio } from "@/lib/sounds";
import { writePersisted } from "@/lib/storage";
import { IconButton } from "./ui";

export type NewOrderSound = {
  /** This device has muted the sound. */
  muted: boolean;
  /** The browser lets the page play sound. Null until first checked. */
  unlocked: boolean | null;
  toggle: () => void;
};

/**
 * The new-order sound (RK, 1 Dec 2026, DAN-93): one 叮 on the Orders page
 * when an order reaches New for the first time (see `isNewOrder`). It is on
 * unless this device mutes it. Browsers keep sound off until a tap on the
 * page, so after a load the first tap anywhere lets it play. Use it once, on
 * the Orders page: the sound plays nowhere else.
 */
export function useNewOrderSound(): NewOrderSound {
  const shop = useShop();
  const muted = shop.persisted.soundMuted;
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const latestMuted = useRef(muted);

  useEffect(() => {
    latestMuted.current = muted;
  }, [muted]);

  // Sound already allowed on this page (an earlier tap): no need to ask.
  useEffect(() => {
    const check = () => setUnlocked(audioUnlocked());
    const first = window.setTimeout(check, 0);
    const timer = window.setInterval(check, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  // On, but not allowed yet: the first tap anywhere allows it.
  useEffect(() => {
    if (muted || unlocked) return;
    const allow = () => void unlockAudio().then(setUnlocked);
    window.addEventListener("pointerdown", allow, { once: true });
    window.addEventListener("keydown", allow, { once: true });
    return () => {
      window.removeEventListener("pointerdown", allow);
      window.removeEventListener("keydown", allow);
    };
  }, [muted, unlocked]);

  useEffect(
    () =>
      onArrival((arrival) => {
        soundForArrival(arrival, latestMuted.current);
      }),
    [],
  );

  const toggle = () => {
    if (!muted) {
      writePersisted({ soundMuted: true });
      return;
    }
    writePersisted({ soundMuted: false });
    void unlockAudio().then((ok) => {
      setUnlocked(ok);
      // A quiet sample, so the shop knows it works.
      if (ok) playSound();
    });
  };

  return { muted, unlocked, toggle };
}

/** One line, only while the sound is on and the browser has not allowed it yet. */
export function NewOrderSoundNotice({ sound }: { sound: NewOrderSound }) {
  const { t } = useI18n();
  if (sound.muted || sound.unlocked !== false) return null;
  return (
    <p className="mb-3 notice type-hint" role="status" data-testid="sounds-blocked">
      {t("newOrderSoundBlocked")}
    </p>
  );
}

/** Mutes the new-order sound on this device, or turns it on again. */
export function NewOrderSoundToggle({ sound, className = "" }: { sound: NewOrderSound; className?: string }) {
  const { t } = useI18n();
  return (
    <IconButton
      label={t(sound.muted ? "newOrderSoundUnmute" : "newOrderSoundMute")}
      className={`shrink-0 ${sound.muted ? "text-ink-soft" : ""} ${className}`}
      onClick={sound.toggle}
      data-testid={sound.muted ? "sounds-unmute" : "sounds-mute"}
      data-unlocked={sound.unlocked ? "true" : "false"}
    >
      <svg viewBox="0 0 24 24" className="size-5" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z" />
        {sound.muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />}
      </svg>
    </IconButton>
  );
}
