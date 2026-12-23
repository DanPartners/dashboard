"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { missedOrders, onArrival } from "@/lib/arrivals";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { soundForArrival } from "@/lib/sound-queue";
import { audioUnlocked, playSound, unlockAudio } from "@/lib/sounds";
import { writePersisted } from "@/lib/storage";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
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
  const sound = useSoundSetting();
  const { snapshot } = useShop();
  const latestMuted = useRef(sound.muted);

  useEffect(() => {
    latestMuted.current = sound.muted;
  }, [sound.muted]);

  useEffect(
    () =>
      onArrival((arrival) => {
        soundForArrival(arrival, latestMuted.current);
      }),
    [],
  );

  // Signed in again after a sign-in that ended unnoticed (DAN-256): the orders that came meanwhile, as soon as they are on the board.
  useEffect(() => {
    if (!snapshot) return;
    for (const arrival of missedOrders(snapshot.orders, snapshot.board)) soundForArrival(arrival, latestMuted.current);
  }, [snapshot]);

  return sound;
}

/**
 * The device's sound, muted or not, with its toggle, and no order sound of
 * its own: for a page that plays the 叮 for something else, as the kitchen
 * screen does for a new ticket (DAN-133). The same mute as the Orders page.
 */
export function useSoundSetting(): NewOrderSound {
  const shop = useShop();
  const muted = shop.persisted.soundMuted;
  const [unlocked, setUnlocked] = useSoundAllowed(muted);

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

/**
 * Whether the browser lets this page play sound: null until first checked.
 * While the sound is on and not allowed yet, the first tap anywhere allows
 * it. The new-order sound and the call sound (DAN-132) share it.
 */
export function useSoundAllowed(muted: boolean): [boolean | null, (allowed: boolean) => void] {
  const [unlocked, setUnlocked] = useState<boolean | null>(null);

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

  return [unlocked, setUnlocked];
}

/** One line, only while the sound is on and the browser has not allowed it yet. It opens and folds its own space (DAN-113). */
export function NewOrderSoundNotice({ sound }: { sound: NewOrderSound }) {
  const { t } = useI18n();
  const show = !sound.muted && sound.unlocked === false;
  return (
    <Collapse open={show}>
      {show ? (
        <div className="pb-3">
          <p className="notice type-hint" role="status" data-testid="sounds-blocked">
            {t("newOrderSoundBlocked")}
          </p>
        </div>
      ) : null}
    </Collapse>
  );
}

/** Mutes the new-order sound on this device, or turns it on again. */
export function NewOrderSoundToggle({ sound, className = "" }: { sound: NewOrderSound; className?: string }) {
  const { t } = useI18n();
  return (
    <IconButton
      label={t(sound.muted ? "newOrderSoundUnmute" : "newOrderSoundMute")}
      className={className}
      onClick={sound.toggle}
      data-testid={sound.muted ? "sounds-unmute" : "sounds-mute"}
      data-unlocked={sound.unlocked ? "true" : "false"}
    >
      {sound.muted ? <VolumeX className="size-5" aria-hidden /> : <Volume2 className="size-5" aria-hidden />}
    </IconButton>
  );
}
