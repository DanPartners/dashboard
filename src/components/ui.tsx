"use client";

import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { DanMark } from "./mark";

export function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <div className="flex items-center gap-3">
        <DanMark size={44} />
        <p className="font-wordmark text-4xl leading-none">Dan</p>
      </div>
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

/** The small capital label over a field or a group. For a field, pass the field's id. */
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
 * Something to notice. `strong` for what must not be missed, `ok` for
 * something that went well, `problem` for something that went wrong (it is
 * read out at once). Plain is the default: a rule down the side.
 */
export function Notice({
  tone = "plain",
  className = "",
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { tone?: "plain" | "strong" | "ok" | "problem" }) {
  const style = { plain: "notice", strong: "notice-strong", ok: "notice border-ok", problem: "notice text-accent-ink" }[tone];
  return (
    <div role={tone === "problem" ? "alert" : tone === "plain" ? undefined : "status"} {...props} className={`${style} ${className}`}>
      {children}
    </div>
  );
}

/**
 * A chip: a filter or a section to show, one of a row (DAN-113). Off, it is a
 * quiet action on the surface; chosen, its fill eases in to a tint, with the
 * words in strong ink. For a choice of a few side by side, use Segmented.
 */
export function Toggle({
  pressed,
  className = "",
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type"> & { pressed: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      {...props}
      className={`min-h-control cursor-pointer rounded-control border px-3 font-medium transition-colors duration-150 active:bg-tint-4 ${pressed ? "border-transparent bg-tint-4 text-ink" : "border-rule bg-paper-raised text-ink-soft hover:bg-paper-raised-tint hover:text-ink"} ${className}`}
    />
  );
}

/**
 * A choice of a few, side by side: Board and List, Today and Week, the
 * language (DAN-113, after the website's hero demo). A track in the 6.5%
 * tint; the chosen segment sits on the surface with a ring and a small
 * shadow, and that highlight slides to a new choice. Each segment is a full
 * 44px tap (DAN-78), so the track is 48px. The segments are
 * `Segment`s; the one pressed is the one chosen.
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
      knob.style.width = `${chosen.offsetWidth}px`;
      knob.style.height = `${chosen.offsetHeight}px`;
      knob.style.transform = `translate(${chosen.offsetLeft}px, ${chosen.offsetTop}px)`;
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
    <div ref={track} role="group" aria-label={label} {...props} className={`relative inline-flex rounded-control bg-tint-2 p-0.5 ${className}`}>
      <span
        ref={mark}
        aria-hidden
        className="pointer-events-none absolute top-0 left-0 rounded-small bg-paper-raised opacity-0 shadow-knob transition-[transform,width] duration-200 ease-travel motion-reduce:transition-none"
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
      className={`relative min-h-control cursor-pointer rounded-small px-3 font-medium transition-colors duration-150 ${pressed ? "text-ink" : "text-ink-soft hover:text-ink"} ${className}`}
    />
  );
}

/**
 * An on and off switch (Open, a setting) (DAN-113): a pill track, the 9% tint
 * off and the accent on, with a surface knob that slides. Its label sits
 * beside it, never inside; pass it as aria-label or aria-labelledby.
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
      <span aria-hidden className={`relative h-8 w-14 rounded-full transition-colors duration-200 ${on ? "bg-accent" : "bg-tint-3 group-hover:bg-tint-4"}`}>
        <span className={`absolute top-1 left-1 size-6 rounded-full bg-paper-raised shadow-knob transition-transform duration-200 ease-travel motion-reduce:transition-none ${on ? "translate-x-6" : ""}`} />
      </span>
    </button>
  );
}

/**
 * A status word: Coming soon, Draft, Sold out (DAN-113). A full pill. Quiet
 * is a tint and the secondary ink; strong is ink, for the one thing that is
 * news; accent is for something to act on.
 */
export function Pill({
  tone = "quiet",
  wrap = false,
  className = "",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: "quiet" | "strong" | "accent"; wrap?: boolean }) {
  const style = { quiet: "bg-tint-2 text-ink-soft", strong: "bg-ink text-paper", accent: "bg-accent-soft text-accent-ink" }[tone];
  // `wrap` lets a long line (a sentence, not a label) break inside its column.
  const lines = wrap ? "max-w-full whitespace-normal rounded-control py-1" : "whitespace-nowrap rounded-full py-0.5";
  return <span {...props} className={`inline-flex items-center px-2.5 text-sm leading-5 font-medium ${lines} ${style} ${className}`} />;
}

/**
 * A button that is only a picture. Its name goes in `label`, for a screen
 * reader and as the tip. A quiet action on the surface; `bare` has no box
 * until the pointer is on it (for a group that has its own); pressed
 * (aria-pressed) is the chosen tint.
 */
export function IconButton({
  label,
  bare = false,
  className = "",
  children,
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "aria-label"> & { label: string; bare?: boolean }) {
  const pressed = props["aria-pressed"] === true || props["aria-pressed"] === "true";
  const look = pressed
    ? `${bare ? "rounded-small" : "rounded-control border border-transparent"} bg-tint-4 text-ink`
    : bare
      ? "rounded-small hover:bg-tint-1 active:bg-tint-2"
      : "rounded-control border border-rule bg-paper-raised hover:bg-paper-raised-tint active:bg-tint-2";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={`grid size-control cursor-pointer place-items-center transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${look} ${className}`}
    >
      {children}
    </button>
  );
}

/** A button that reads as a link: a way back, or something offered quietly. */
export function LinkButton({ className = "", ...props }: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type">) {
  return <button type="button" {...props} className={`inline-flex min-h-control cursor-pointer items-center gap-1.5 font-display text-ink-soft underline underline-offset-4 active:text-ink ${className}`} />;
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
      {/* Clear of the corner tools, where the page has them (--corner, DAN-78). */}
      <div className="mt-1 flex min-h-10 flex-wrap items-baseline gap-x-3 gap-y-1 pr-[var(--corner,0px)]">
        <h1 className="type-page">
          {title}
          {spoken ? <span className="sr-only"> {spoken}</span> : null}
        </h1>
        {gloss ? <p className="font-zh text-base whitespace-nowrap text-accent-ink md:text-lg">{gloss}</p> : null}
      </div>
    </header>
  );
}

/**
 * A button (DAN-113). `accent`, the default, is the main action (Accept,
 * Save, Send): filled, white words, one step darker under the pointer, never
 * grey. `ghost` is a second action: words only, a tint under the pointer.
 * `line` is a quiet action: the surface with a 1px line. `soft` is filled
 * too, in the 6.5% tint, a step darker under the pointer: a choice about the
 * page (Hide completed) that sits beside the main action without competing.
 */
export function Button({
  variant = "accent",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "accent" | "ghost" | "line" | "soft" }) {
  const styles = {
    accent: "bg-accent text-on-accent hover:bg-accent-deep active:bg-accent-deep",
    ghost: "bg-transparent text-ink hover:bg-tint-1 active:bg-tint-2",
    soft: "bg-tint-2 text-ink hover:bg-tint-3 active:bg-tint-4",
    line: "border border-rule bg-paper-raised text-ink hover:bg-paper-raised-tint active:bg-tint-2",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex min-h-control cursor-pointer items-center justify-center gap-2 rounded-control px-3.5 text-center text-base leading-none font-medium transition-[background-color,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 ${styles} ${className}`}
    />
  );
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
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** The whole page, for a flow shown one section at a time (DAN-77). */
  full?: boolean;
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
      onClose={() => {
        if (closingQuietly.current) {
          closingQuietly.current = false;
          return;
        }
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet-bar border-b border-rule">
        <h2 id={titleId} className={`px-5 py-4 type-section ${full ? "mx-auto w-full max-w-read" : ""}`}>
          {title}
        </h2>
      </div>
      <div className={`px-5 py-4 ${full ? "mx-auto w-full max-w-read" : ""}`}>{children}</div>
    </dialog>
  );
}
