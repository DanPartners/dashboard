/*
 * Plain, with no "use client", so a server component (the not-found page)
 * can call buttonClass too. ui.tsx passes it on to the rest.
 */

/**
 * The one look every button has: the same corners, height, weight, edge,
 * lift, press and disabled state, with only the fill telling them apart.
 * There is no button without a fill.
 *
 * - `accent`: the main action (Accept, Save, Send).
 * - `ink`: a strong action that is not the main one, and a chosen chip.
 * - `neutral`: every other action (Cancel, Back, Edit, Copy, Close).
 * - `danger`: an action that removes or throws something away.
 * - `ok`: an action that settles something well (Mark paid).
 *
 * Every size is a full 44px tap (DAN-78): `md` for words, `sm` for words in a
 * tight row, `lg` for the one big action of a screen seen from afar (the
 * kitchen's Done), `icon` for a square holding only a picture.
 */
export type ButtonTone = "accent" | "ink" | "neutral" | "danger" | "ok";
export type ButtonSize = "md" | "sm" | "lg" | "icon";

const BUTTON_TONES: Record<ButtonTone, string> = {
  accent: "bg-accent text-on-accent hover:bg-accent-deep active:bg-accent-deep",
  ink: "bg-ink text-paper hover:bg-ink-hover active:bg-ink-hover",
  neutral: "bg-control text-ink hover:bg-control-hover active:bg-control-press",
  danger: "bg-bad text-on-status hover:bg-bad-deep active:bg-bad-deep",
  ok: "bg-ok text-on-status hover:bg-ok-deep active:bg-ok-deep",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  md: "min-h-control min-w-control px-3.5 text-base",
  sm: "min-h-control min-w-control px-2.5 text-sm",
  lg: "min-h-14 min-w-control px-5 text-lg",
  icon: "size-control shrink-0 px-0",
};

export function buttonClass(tone: ButtonTone = "neutral", size: ButtonSize = "md"): string {
  return `inline-flex cursor-pointer items-center justify-center gap-2 rounded-control border border-edge text-center leading-none font-medium shadow-button transition-[background-color,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 ${BUTTON_TONES[tone]} ${BUTTON_SIZES[size]}`;
}
