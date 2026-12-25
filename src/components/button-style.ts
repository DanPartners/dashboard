/*
 * Plain, with no "use client", so a server component (the not-found page)
 * can call buttonClass too. ui.tsx passes it on to the rest.
 */

/**
 * How a button looks: 12px corners (RK, 22 Dec 2026, DAN-191). The fill is kept for
 * the buttons that should draw the eye, and the everyday button is light
 * (RK, 21 Dec 2026, DAN-184):
 *
 * - `accent`: the next step (Accept, Save, Send). The shop's red, filled.
 * - `ink`: a strong action that is not the main one, and a chosen chip. Filled.
 * - `neutral`: every other action (Cancel, Back, Edit, Copy, Close). The
 *   card's surface with a drawn edge: plainly a button, and quiet beside a
 *   filled one.
 * - `danger`: an action that removes or throws something away. Filled.
 * - `ok`: an action that settles something well (Mark paid). Green, filled.
 *
 * All share the shape, height, weight, press and disabled state, and none
 * has a shadow: only cards and what floats do. A control that is part of a
 * strip (the corner tools, a ticket's eye) may be flat, drawn by its strip.
 *
 * One that cannot be pressed now answers no pointer (`live-hover`,
 * `live-press`). `Button` makes one: `why` says the reason, `busy` is its own
 * work under way (DAN-302).
 *
 * Every size is a full 44px tap (DAN-78): `md` for words, `sm` for words in a
 * tight row, `lg` for the one big action of a screen seen from afar (the
 * kitchen's Done), `icon` for a circle holding only a picture.
 */
export type ButtonTone = "accent" | "ink" | "neutral" | "danger" | "ok";
export type ButtonSize = "md" | "sm" | "lg" | "icon";

const BUTTON_TONES: Record<ButtonTone, string> = {
  accent: "border-transparent bg-accent text-on-accent live-hover:bg-accent-deep live-press:bg-accent-deep",
  ink: "border-transparent bg-ink text-paper live-hover:bg-ink-hover live-press:bg-ink-hover",
  neutral: "border-edge bg-paper-raised text-ink live-hover:border-edge-strong live-hover:bg-paper-raised-tint live-press:bg-control",
  danger: "border-transparent bg-bad text-on-status live-hover:bg-bad-deep live-press:bg-bad-deep",
  ok: "border-transparent bg-ok text-on-status live-hover:bg-ok-deep live-press:bg-ok-deep",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  md: "min-h-control min-w-control rounded-control px-4.5 py-2 text-base",
  sm: "min-h-control min-w-control rounded-control px-3.5 py-2 text-sm",
  lg: "min-h-14 min-w-control rounded-control px-6 text-lg",
  icon: "size-control shrink-0 rounded-full px-0",
};

export function buttonClass(tone: ButtonTone = "neutral", size: ButtonSize = "md"): string {
  return `inline-flex cursor-pointer items-center justify-center gap-2 border text-center leading-tight font-semibold transition-[background-color,border-color,transform] duration-150 live-press:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed data-why:opacity-40 aria-busy:cursor-progress ${BUTTON_TONES[tone]} ${BUTTON_SIZES[size]}`;
}

/**
 * One tab on a tint track (`flex rounded-control bg-tint-2`): a floor's rooms,
 * All, Busy and Free. 44px to a finger; the open one is raised, drawn
 * 4px inside it, as `Segmented` draws its own (DAN-191).
 */
export function trackTabClass(open: boolean): string {
  return `relative isolate min-h-control cursor-pointer rounded-control text-sm font-medium transition-colors duration-150 ${open ? "text-ink before:absolute before:inset-1 before:-z-10 before:rounded-thumb before:bg-paper-raised before:shadow-knob" : "text-ink-soft hover:text-ink"}`;
}
