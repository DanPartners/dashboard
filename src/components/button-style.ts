/*
 * Plain, with no "use client", so a server component (the not-found page)
 * can call buttonClass too. ui.tsx passes it on to the rest.
 */

/**
 * How a button looks (RK, 21 Dec 2026, DAN-184: "just make it nice, as long
 * as it is shown clearly it is button"). Before, every button was a filled
 * slab with the same edge, and the page read as a wall of grey. Now the fill
 * is kept for the buttons that should draw the eye, and the everyday button
 * is light:
 *
 * - `accent`: the main action (Accept, Save, Send). The shop's red, filled.
 * - `ink`: a strong action that is not the main one, and a chosen chip. Filled.
 * - `neutral`: every other action (Cancel, Back, Edit, Copy, Close). A raised
 *   paper surface with a drawn edge and a small lift: plainly a button, and
 *   quiet beside a filled one.
 * - `danger`: an action that removes or throws something away. Filled.
 * - `ok`: an action that settles something well (Mark Paid). Filled.
 *
 * All share the corners, height, weight, lift, press and disabled state. A
 * control that is part of a strip (the corner tools, a ticket's eye) may be
 * flat, drawn by its strip.
 *
 * Every size is a full 44px tap (DAN-78): `md` for words, `sm` for words in a
 * tight row, `lg` for the one big action of a screen seen from afar (the
 * kitchen's Done), `icon` for a square holding only a picture.
 */
export type ButtonTone = "accent" | "ink" | "neutral" | "danger" | "ok";
export type ButtonSize = "md" | "sm" | "lg" | "icon";

const BUTTON_TONES: Record<ButtonTone, string> = {
  accent: "border-transparent bg-accent text-on-accent hover:bg-accent-deep active:bg-accent-deep",
  ink: "border-transparent bg-ink text-paper hover:bg-ink-hover active:bg-ink-hover",
  neutral: "border-edge bg-paper-raised text-ink hover:border-edge-strong hover:bg-paper-raised-tint active:bg-control",
  danger: "border-transparent bg-bad text-on-status hover:bg-bad-deep active:bg-bad-deep",
  ok: "border-transparent bg-ok text-on-status hover:bg-ok-deep active:bg-ok-deep",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  md: "min-h-control min-w-control px-3.5 text-base",
  sm: "min-h-control min-w-control px-2.5 text-sm",
  lg: "min-h-14 min-w-control px-5 text-lg",
  icon: "size-control shrink-0 px-0",
};

export function buttonClass(tone: ButtonTone = "neutral", size: ButtonSize = "md"): string {
  return `inline-flex cursor-pointer items-center justify-center gap-2 rounded-control border text-center leading-none font-medium shadow-button transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 ${BUTTON_TONES[tone]} ${BUTTON_SIZES[size]}`;
}
