"use client";

import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { buttonClass, type ButtonSize, type ButtonTone } from "./button-style";
import { DanMark } from "./mark";
import { SlowToOpen } from "./slow-to-open";

export { buttonClass, type ButtonSize, type ButtonTone };

export function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <div className="flex items-center gap-3">
        <DanMark size={44} />
        <p className="font-wordmark text-4xl leading-none">Dan</p>
      </div>
      <SlowToOpen />
    </div>
  );
}

export function Kicker({ children }: { children: React.ReactNode }) {
  return <p className="type-label text-ink-soft">{children}</p>;
}

/**
 * The pieces below are the dashboard's design tokens as components (DAN-85):
 * a page builds from these and from the type-*, notice and field classes in
 * globals.css, and does not write a label, a field or a notice out by hand.
 * The wiki's design language page lists them all.
 */

/** The quiet label over a field or a group. For a field, pass the field's id. */
export function Label({ htmlFor, className = "", children }: { htmlFor?: string; className?: string; children: React.ReactNode }) {
  const style = `type-label text-ink-soft ${className}`;
  return htmlFor ? (
    <label htmlFor={htmlFor} className={style}>
      {children}
    </label>
  ) : (
    <span className={`block ${style}`}>{children}</span>
  );
}

/** A hint under a field, or a line of small print. */
export function Hint({ id, className = "", children }: { id?: string; className?: string; children: React.ReactNode }) {
  return (
    <p id={id} className={`type-hint text-ink-soft ${className}`}>
      {children}
    </p>
  );
}

/**
 * Something to notice: words on a soft tile. `strong` for what must not be
 * missed, `ok` for something that went well (green), `problem` for something
 * that went wrong (red, and read out at once). Plain is the default: grey.
 */
export function Notice({
  tone = "plain",
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { tone?: "plain" | "strong" | "ok" | "problem" }) {
  const style = { plain: "notice", strong: "notice-strong", ok: "notice-ok", problem: "notice-bad" }[tone];
  return (
    <div role={tone === "problem" ? "alert" : tone === "plain" ? undefined : "status"} {...props} className={`${style} ${className}`}>
      {children}
    </div>
  );
}

/**
 * A chip: a filter or a section to show, one of a row (DAN-113). A button
 * like any other: neutral off, ink when chosen. For a choice of a few side
 * by side, use Segmented.
 */
export function Toggle({
  pressed,
  className = "",
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type"> & { pressed: boolean }) {
  return <button type="button" aria-pressed={pressed} {...props} className={`${buttonClass(pressed ? "ink" : "neutral")} ${className}`} />;
}

/** The space between a segmented track and the highlight on it. */
const INSET = 4;

/**
 * A choice of a few, side by side: Board and List, Today and Week, the
 * language (DAN-113, after the website's hero demo). A track in the 6.5%
 * tint; the chosen segment sits on the surface with a ring and a small
 * shadow, and that highlight slides to a new choice. The track is as tall as
 * a button, and each segment is a full 44px tap (DAN-78): the highlight is
 * drawn 4px inside it. The segments are `Segment`s; the one pressed is the
 * one chosen.
 */
export function Segmented({ label, className = "", children, ...props }: React.HTMLAttributes<HTMLDivElement> & { label: string }) {
  const track = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  // Every render: the chosen segment may have changed, or its words.
  useLayoutEffect(() => {
    const box = track.current;
    const knob = mark.current;
    if (!box || !knob) return;
    const place = () => {
      const chosen = box.querySelector<HTMLElement>(':scope > [aria-pressed="true"]');
      if (!chosen) {
        knob.style.opacity = "0";
        return;
      }
      // The first placing is where it is, with no slide in from the edge.
      const first = knob.dataset.placed !== "true";
      if (first) knob.style.transition = "none";
      knob.style.width = `${chosen.offsetWidth - 2 * INSET}px`;
      knob.style.height = `${chosen.offsetHeight - 2 * INSET}px`;
      knob.style.transform = `translate(${chosen.offsetLeft + INSET}px, ${chosen.offsetTop + INSET}px)`;
      knob.style.opacity = "1";
      if (first) {
        void knob.offsetWidth;
        knob.style.transition = "";
        knob.dataset.placed = "true";
      }
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(box);
    return () => resized.disconnect();
  });
  return (
    <div ref={track} role="group" aria-label={label} {...props} className={`relative inline-flex rounded-control bg-tint-2 ${className}`}>
      <span
        ref={mark}
        aria-hidden
        className="pointer-events-none absolute top-0 left-0 rounded-thumb bg-paper-raised opacity-0 shadow-knob transition-[transform,width] duration-250 ease-travel motion-reduce:transition-none"
      />
      {children}
    </div>
  );
}

/** One segment of a Segmented switch. */
export function Segment({
  pressed,
  className = "",
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type"> & { pressed: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      {...props}
      className={`relative min-h-control cursor-pointer rounded-control px-4 font-medium transition-colors duration-150 ${pressed ? "text-ink" : "text-ink-soft hover:text-ink"} ${className}`}
    />
  );
}

/**
 * An on and off switch (Open, a setting) (DAN-113): a pill track, a grey tint
 * off and green on (RK, 22 Dec 2026, DAN-191), with a white knob that slides.
 * Its label sits beside it, never inside; pass it as aria-label or
 * aria-labelledby.
 */
export function Switch({
  on,
  className = "",
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "role" | "aria-checked"> & { on: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      {...props}
      className={`group grid h-control w-16 shrink-0 cursor-pointer place-items-center disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      <span aria-hidden className={`relative h-[2.125rem] w-15 rounded-full transition-colors duration-200 ${on ? "bg-ok" : "bg-tint-4 group-enabled:group-hover:bg-tint-5"}`}>
        <span className={`absolute top-[3px] left-[3px] size-7 rounded-full bg-white shadow-switch transition-transform duration-250 ease-travel motion-reduce:transition-none ${on ? "translate-x-[1.625rem]" : ""}`} />
      </span>
    </button>
  );
}

export type PillTone = "quiet" | "raised" | "strong" | "accent" | "ok" | "warn";

const PILL_TONES: Record<PillTone, string> = {
  quiet: "bg-tint-2 text-ink-soft",
  raised: "bg-paper-raised text-ink-soft",
  strong: "bg-ink text-paper",
  accent: "bg-accent-soft text-accent-deep",
  ok: "bg-ok-soft text-ok-ink",
  warn: "bg-warn-soft text-warn-ink",
};

/**
 * A name's other language, after it (`secondaryName`, `columnGloss`): one
 * piece, so when the rest of the line is too short for it, it goes to the
 * next line whole. What parts the two is a space, which a new line drops; a
 * margin would leave the name indented there (DAN-190). Nothing when there is
 * only one name.
 */
export function OtherName({ className = "text-sm text-ink-soft", children }: { className?: string; children: string }) {
  if (!children) return null;
  return (
    <>
      <span className="[word-spacing:0.25rem]"> </span>
      <span className={`inline-block font-zh ${className}`}>{children}</span>
    </>
  );
}

/**
 * A status word: Coming soon, Draft, Sold out (DAN-113), 8px corners. Quiet
 * is a tint and the secondary ink (raised is the same on a tile, where a
 * second tint would dull the words); strong is ink, for the one thing that is
 * news; accent is for something to act on; ok (green) is on, paid or done;
 * warn (amber) is still to pay (DAN-191).
 */
export function Pill({
  tone = "quiet",
  wrap = false,
  className = "",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: PillTone; wrap?: boolean }) {
  // `wrap` lets a long line (a sentence, not a label) break inside its column.
  const lines = wrap ? "max-w-full whitespace-normal rounded-field py-1" : "whitespace-nowrap rounded-small py-1";
  return <span {...props} className={`inline-flex items-center px-2.5 text-sm leading-5 font-semibold ${lines} ${PILL_TONES[tone]} ${className}`} />;
}

/**
 * A button that is only a picture. Its name goes in `label`, for a screen
 * reader and as the tip. Neutral, or `tone`; pressed (aria-pressed) is ink.
 */
export function IconButton({
  label,
  tone = "neutral",
  className = "",
  children,
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "aria-label"> & { label: string; tone?: ButtonTone }) {
  const pressed = props["aria-pressed"] === true || props["aria-pressed"] === "true";
  return (
    <button type="button" aria-label={label} title={label} {...props} className={`${buttonClass(pressed ? "ink" : tone, "icon")} ${className}`}>
      {children}
    </button>
  );
}

/**
 * Room at the top right of a page's first row for the corner tools, where the
 * page has them (`--corner`, DAN-78). Put it first, in a block and not a flex
 * row: what has no room beside the tools goes beneath them, whole (DAN-190).
 * `className` is how far down the tools reach, from where the row starts.
 */
export function CornerSpace({ className = "h-10" }: { className?: string }) {
  return <span aria-hidden className={`float-right w-[var(--corner,0px)] ${className}`} />;
}

export function PageTitle({
  kicker,
  title,
  spoken,
  gloss,
  className = "mb-6",
}: {
  kicker?: string;
  title: string;
  /** Words the heading says to a screen reader but does not show (an order's number, which the page shows once elsewhere). */
  spoken?: string;
  gloss?: string;
  className?: string;
}) {
  return (
    <header className={className}>
      {kicker ? <Kicker>{kicker}</Kicker> : null}
      <div className="mt-1 flow-root min-h-10">
        <CornerSpace />
        <h1 className="mr-3 inline-block type-page">
          {title}
          {spoken ? <span className="sr-only"> {spoken}</span> : null}
        </h1>
        {gloss ? <p className="inline-block font-zh text-base whitespace-nowrap text-ink-soft md:text-lg">{gloss}</p> : null}
      </div>
    </header>
  );
}

/**
 * A button (DAN-113), in the look of buttonClass. `accent`, the default, is
 * the main action; one step darker under the pointer, never grey.
 */
export function Button({
  variant = "accent",
  size = "md",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonTone; size?: ButtonSize }) {
  return <button {...props} className={`${buttonClass(variant, size)} ${className}`} />;
}

export function TextField({
  label,
  hint,
  error,
  id,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const fieldId = id ?? props.name ?? "field";
  const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div>
      <Label htmlFor={fieldId}>{label}</Label>
      <input
        id={fieldId}
        aria-describedby={describedBy}
        {...props}
        className="mt-2 field outline-none placeholder:text-ink-soft"
      />
      <FieldNote id={fieldId} hint={hint} error={error} />
    </div>
  );
}

/** What sits under a field: what is wrong with it, or else its hint. */
function FieldNote({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  if (error) {
    return (
      <p id={`${id}-error`} className="mt-2 type-hint text-accent-ink" role="alert">
        {error}
      </p>
    );
  }
  return hint ? (
    <Hint id={`${id}-hint`} className="mt-2">
      {hint}
    </Hint>
  ) : null;
}

/** A choice from a list, with the same label, hint and error as a text field. */
export function SelectField({
  label,
  hint,
  error,
  id,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; hint?: string; error?: string }) {
  const fieldId = id ?? props.name ?? "select";
  return (
    <div>
      <Label htmlFor={fieldId}>{label}</Label>
      <select id={fieldId} aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined} {...props} className="mt-2 field">
        {children}
      </select>
      <FieldNote id={fieldId} hint={hint} error={error} />
    </div>
  );
}

/** A few lines of text, with the same label, hint and error as a text field. */
export function TextArea({
  label,
  hint,
  error,
  id,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string }) {
  const fieldId = id ?? props.name ?? "text";
  return (
    <div>
      <Label htmlFor={fieldId}>{label}</Label>
      <textarea id={fieldId} aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined} rows={3} {...props} className="mt-2 field py-2 outline-none placeholder:text-ink-soft" />
      <FieldNote id={fieldId} hint={hint} error={error} />
    </div>
  );
}

export function Dialog({
  open,
  title,
  onClose,
  children,
  full = false,
  top = null,
  "data-testid": testId,
}: {
  open: boolean;
  title: string;
  /** Left out, the person cannot close it: it goes when `open` does (DAN-270). */
  onClose?: () => void;
  children: React.ReactNode;
  /** The whole page, for a flow shown one section at a time (DAN-77). */
  full?: boolean;
  /** A row above the title: a way back, say. */
  top?: React.ReactNode;
  "data-testid"?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Set when this component closes the dialog itself. The browser still fires
  // a "close" event for that, and it must not read as the person cancelling:
  // in development React mounts twice, and the first unmount's close used to
  // shut the item editor the moment it opened.
  const closingQuietly = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const closeQuietly = () => {
      closingQuietly.current = true;
      el.close();
    };
    if (open && !el.open) el.showModal();
    if (!open && el.open) closeQuietly();
    return () => {
      if (el.open) closeQuietly();
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={full ? "sheet sheet-full" : "sheet"}
      aria-labelledby={titleId}
      data-testid={testId}
      onCancel={(event) => {
        if (!onClose) event.preventDefault();
      }}
      onClose={() => {
        if (closingQuietly.current) {
          closingQuietly.current = false;
          return;
        }
        if (onClose) onClose();
        // A second Escape closes a dialog whatever the page says: one that stays comes straight back.
        else ref.current?.showModal();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div className="sheet-bar">
        {top ? <div className={`px-5 pt-3 sm:px-6 ${full ? "mx-auto w-full max-w-read" : ""}`}>{top}</div> : null}
        <h2 id={titleId} className={`px-5 pt-6 pb-2 type-section sm:px-6 ${full ? "mx-auto w-full max-w-read" : ""}`}>
          {title}
        </h2>
      </div>
      <div className={`px-5 pt-2 pb-6 sm:px-6 ${full ? "mx-auto w-full max-w-read" : ""}`}>{children}</div>
    </dialog>
  );
}
