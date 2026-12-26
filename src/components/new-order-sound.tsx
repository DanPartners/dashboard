"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { missedKey, missedOrders, onArrival, onMissed } from "@/lib/arrivals";
import { KITCHEN_ROUTE } from "@/lib/focus";
import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { queueSound, soundForArrival } from "@/lib/sound-queue";
import { audioUnlocked, playSound, unlockAudio } from "@/lib/sounds";
import { writePersisted } from "@/lib/storage";
import { Collapse } from "@/stageshow/kit/motion/Collapse";
import { IconTurn } from "./icon-turn";
import { IconButton } from "./ui";

export type NewOrderSound = {
  /** This device has muted the sound. */
  muted: boolean;
  /** The browser lets the page play sound. Null until first checked. */
  unlocked: boolean | null;
  /** On, but the browser has not allowed it yet (DAN-211, text 63): drawn as muted, since nothing can be heard. */
  blocked: boolean;
  /** A press on the loudspeaker begins. */
  press: () => void;
  toggle: () => void;
};

/**
 * The new-order sound (RK, 1 Dec 2026, DAN-93): one 叮 when an order reaches
 * New for the first time (see `isNewOrder`). It is on unless this device
 * mutes it. Browsers keep sound off until a tap on the page, so after a load
 * a tap anywhere lets it play.
 *
 * It plays on every page of the dashboard (DAN-267, which changes the
 * decision of 1 Dec 2026 that it plays on Orders only), as a bank transfer
 * that starts to wait does (`TransfersProvider`, DAN-272): not on the kitchen
 * screen, where the 叮 is a ticket's (DAN-133). Used once, by the shop's
 * layout. Orders that came while the line was down ring once for all of them.
 */
export function NewOrderSoundEverywhere() {
  const { snapshot, persisted } = useShop();
  const pathname = usePathname();
  const muted = persisted.soundMuted;
  // A press anywhere allows the sound, on whatever page it is made.
  useSoundAllowed(muted);
  const quiet = muted || pathname === KITCHEN_ROUTE;
  const latestMuted = useRef(quiet);

  useEffect(() => {
    latestMuted.current = quiet;
  }, [quiet]);

  useEffect(
    () =>
      onMissed((orders) => {
        if (!latestMuted.current) queueSound(missedKey(orders));
      }),
    [],
  );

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

  return null;
}

/** The loudspeaker on Orders: the device's sound, muted or not. The sound itself is the layout's (`NewOrderSoundEverywhere`). */
export function useNewOrderSound(): NewOrderSound {
  return useSoundSetting();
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

  const blocked = !muted && unlocked === false;
  // How it stood as the press began: the same press may have allowed the sound by the time it is a click, and must not mute it then.
  const pressedBlocked = useRef<boolean | null>(null);
  const press = () => {
    pressedBlocked.current = blocked;
  };

  const toggle = () => {
    const wasBlocked = pressedBlocked.current ?? blocked;
    pressedBlocked.current = null;
    if (!muted && !wasBlocked) {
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

  return { muted, unlocked, blocked, press, toggle };
}

/** After a press, how long the page is left as it is: its click, which a finger's comes a moment later, reaches what was pressed. */
const PRESS_SETTLES_MS = 350;

/**
 * Whether the browser lets this page play sound: null until first checked.
 * This is the one place where a tap turns the sound on: the new-order sound,
 * the kitchen screen and the call sound (DAN-132) all share it.
 *
 * While the sound is on and not allowed, every press anywhere asks for it,
 * until it is really on (DAN-211, text 63). It asks as the finger or the
 * button is lifted: a finger that has only touched is not yet a press to the
 * browser, and what it is asked then it never answers.
 */
export function useSoundAllowed(muted: boolean): [boolean | null, (allowed: boolean) => void] {
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const settlesAt = useRef(0);

  // Looked at all the time: allowed on this page by an earlier tap, or taken away while the tablet slept.
  useEffect(() => {
    const check = () => {
      if (Date.now() >= settlesAt.current) setUnlocked(audioUnlocked());
    };
    const first = window.setTimeout(check, 0);
    const timer = window.setInterval(check, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  // On, but not allowed: each press asks, until one is answered with yes.
  useEffect(() => {
    if (muted || unlocked) return;
    let timer = 0;
    const allow = () => {
      settlesAt.current = Date.now() + PRESS_SETTLES_MS;
      void unlockAudio();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setUnlocked(audioUnlocked()), PRESS_SETTLES_MS);
    };
    window.addEventListener("pointerup", allow);
    window.addEventListener("keydown", allow);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerup", allow);
      window.removeEventListener("keydown", allow);
    };
  }, [muted, unlocked]);

  return [unlocked, setUnlocked];
}

/** One line, only while the sound is on and the browser has not allowed it yet. It opens and folds its own space (DAN-113). */
export function NewOrderSoundNotice({ sound }: { sound: NewOrderSound }) {
  const { t } = useI18n();
  const show = sound.blocked;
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

/** Mutes the new-order sound on this device, or turns it on: also when it is only the browser that keeps it quiet. */
export function NewOrderSoundToggle({ sound, className = "" }: { sound: NewOrderSound; className?: string }) {
  const { t } = useI18n();
  const quiet = sound.muted || sound.blocked;
  return (
    <IconButton
      label={t(quiet ? "newOrderSoundUnmute" : "newOrderSoundMute")}
      className={className}
      onPointerDown={sound.press}
      onKeyDown={(event) => {
        if (!event.repeat) sound.press();
      }}
      onClick={sound.toggle}
      data-testid={quiet ? "sounds-unmute" : "sounds-mute"}
      data-unlocked={sound.unlocked ? "true" : "false"}
    >
      <IconTurn on={quiet} from={<Volume2 className="size-5" />} to={<VolumeX className="size-5" />} />
    </IconButton>
  );
}
