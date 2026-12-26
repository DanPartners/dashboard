"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { announce } from "@/lib/announce";
import { buttonClass, type ButtonSize, type ButtonTone } from "./button-style";
import { useI18n } from "@/lib/i18n";
import { growFrom, leaveBehind, openerNow } from "@/lib/surface";
import { DanMark } from "./mark";
import { SlowToOpen } from "./slow-to-open";

export { buttonClass, type ButtonSize, type ButtonTone };

/** The first stop of the Tab key on every page: past the menu, in the language of this device (DAN-300). */
export function SkipLink() {
  const { t } = useI18n();
  return (
    <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:bg-paper focus:px-3 focus:py-2">
      {t("skip")}
    </a>
  );
}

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

/** What a button adds to a plain one when it cannot be pressed now (DAN-302). */
export type Held = {
  /** Its own work is under way: a turning ring in place of its words, as wide as before, and no second press. */
  busy?: boolean;
  /** What a screen reader hears when the work starts. "One moment…" when nothing better is said. */
  busyWords?: string;
  /** Why it cannot be pressed now, in a few words: shown on a press, a hover and a keyboard's focus. Nothing when it can. */
  why?: string | null | false;
};

/**
 * A button that is off keeps its place under a finger and for a keyboard: it
 * is `aria-disabled` and swallows the press, where `disabled` would drop the
 * focus and say nothing. A press swallowed on a form's own button does not
 * send the form, and Enter in a field presses that same button.
 */
function useHeld({ busy = false, busyWords, why }: Held, onClick?: React.MouseEventHandler<HTMLButtonElement>) {
  const { t } = useI18n();
  const words = busyWords ?? t("oneMoment");
  useEffect(() => {
    if (busy) announce(words);
  }, [busy, words]);
  if (!busy && !why) return { props: { onClick }, look: "", ring: null };
  return {
    props: {
      "aria-disabled": true,
      "aria-busy": busy || undefined,
      "aria-description": busy ? undefined : why || undefined,
      "data-why": busy ? undefined : why || undefined,
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
      },
    },
    look: busy ? "at-work" : "",
    ring: busy ? <span aria-hidden className="at-work__ring" /> : null,
  };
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
  busy,
  busyWords,
  why,
  onClick,
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "role" | "aria-checked"> & { on: boolean } & Held) {
  const held = useHeld({ busy, busyWords, why }, onClick);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      {...props}
      {...held.props}
      // Being saved it stays as bright as it was: the answer is most often there before the eye has moved (DAN-302).
      className={`group grid h-control w-16 shrink-0 cursor-pointer place-items-center rounded-control disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed data-why:opacity-50 aria-busy:cursor-progress ${className}`}
    >
      <span aria-hidden className={`relative h-[2.125rem] w-15 rounded-full transition-colors duration-200 ${on ? "bg-ok" : "bg-tint-4 group-live-hover:bg-tint-5"}`}>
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
  busy,
  busyWords,
  why,
  onClick,
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "aria-label"> & { label: string; tone?: ButtonTone } & Held) {
  const pressed = props["aria-pressed"] === true || props["aria-pressed"] === "true";
  const held = useHeld({ busy, busyWords, why }, onClick);
  return (
    <button type="button" aria-label={label} data-tip={/\p{L}{2}/u.test(label) ? label : undefined} {...props} {...held.props} className={`${buttonClass(pressed ? "ink" : tone, "icon")} ${held.look} ${className}`}>
      {children}
      {held.ring}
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
 * the main action; one step darker under the pointer, never grey. `why` and
 * `busy` are for a button that cannot be pressed now (`Held`); plain
 * `disabled` is for the ones beside a button at work.
 */
export function Button({
  variant = "accent",
  size = "md",
  className = "",
  busy,
  busyWords,
  why,
  onClick,
  children,
  ...props
}: React.ComponentProps<"button"> & { variant?: ButtonTone; size?: ButtonSize } & Held) {
  const held = useHeld({ busy, busyWords, why }, onClick);
  return (
    <button {...props} {...held.props} className={`${buttonClass(variant, size)} ${held.look} ${className}`}>
      {children}
      {held.ring}
    </button>
  );
}

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** What a field needs beside its label: the words under it, tied to it, and its red edge while it is wrong. */
type FieldWords = {
  label: string;
  hint?: React.ReactNode;
  /** What is wrong with it. The hint stays: it often says how to put it right. */
  error?: string;
  /** For a test that looks for the words of the error. */
  errorTestId?: string;
};

/**
 * The browser's own check of a field (`required`, an email, a shortest
 * length) still decides whether a form may be sent. What it says is said
 * here, under the field, in the shop's language, and stays until the field is
 * put right: the browser's own bubble is in the browser's language and goes
 * after a few seconds (DAN-302).
 */
function useFieldCheck(error: string | undefined) {
  const { t } = useI18n();
  const [wrong, setWrong] = useState<string | null>(null);
  const said = error ?? wrong ?? undefined;
  return {
    said,
    onInvalid: (event: React.InvalidEvent<FormControl>) => {
      const field = event.currentTarget;
      event.preventDefault();
      const { valueMissing, typeMismatch, tooShort } = field.validity;
      setWrong(
        valueMissing
          ? t(field.type === "password" ? "loginPasswordRequired" : field.type === "date" ? "fieldDay" : "fieldEmpty")
          : typeMismatch && field.type === "email"
            ? t("fieldEmail")
            : tooShort && field.type === "password"
              ? t("errPasswordWeak")
              : field.validationMessage,
      );
      // The first of them takes the focus, as it does with the browser's own words.
      const first = [...(field.form?.elements ?? [])].find((one) => "validity" in one && !(one as FormControl).validity.valid && !(one instanceof HTMLFieldSetElement));
      if (first === field) field.focus();
    },
    onInput: () => setWrong(null),
  };
}

const describedBy = (id: string, said: string | undefined, hint: React.ReactNode, more?: string) => [said && `${id}-error`, hint && `${id}-hint`, more].filter(Boolean).join(" ") || undefined;

export function TextField({
  label,
  hint,
  error,
  errorTestId,
  id,
  className = "",
  "aria-describedby": more,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & FieldWords) {
  const fieldId = id ?? props.name ?? "field";
  const { said, ...check } = useFieldCheck(error);
  return (
    <div>
      <Label htmlFor={fieldId}>{label}</Label>
      <input
        id={fieldId}
        aria-describedby={describedBy(fieldId, said, hint, more)}
        aria-invalid={said ? true : undefined}
        {...check}
        {...props}
        className={`mt-2 field placeholder:text-ink-soft ${className}`}
      />
      <FieldNote id={fieldId} hint={hint} error={said} testId={errorTestId} />
    </div>
  );
}

/** What sits under a field: what is wrong with it, then its hint. */
function FieldNote({ id, hint, error, testId }: { id: string; hint?: React.ReactNode; error?: string; testId?: string }) {
  return (
    <>
      {error ? (
        <p id={`${id}-error`} className="mt-2 type-hint font-medium text-accent-ink" role="alert" data-testid={testId}>
          {error}
        </p>
      ) : null}
      {hint ? (
        <Hint id={`${id}-hint`} className={error ? "mt-1" : "mt-2"}>
          {hint}
        </Hint>
      ) : null}
    </>
  );
}

/** A choice from a list, with the same label, hint and error as a text field. */
export function SelectField({
  label,
  hint,
  error,
  errorTestId,
  id,
  className = "",
  "aria-describedby": more,
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & FieldWords) {
  const fieldId = id ?? props.name ?? "select";
  const { said, ...check } = useFieldCheck(error);
  return (
    <div>
      <Label htmlFor={fieldId}>{label}</Label>
      <select id={fieldId} aria-describedby={describedBy(fieldId, said, hint, more)} aria-invalid={said ? true : undefined} {...check} {...props} className={`mt-2 field ${className}`}>
        {children}
      </select>
      <FieldNote id={fieldId} hint={hint} error={said} testId={errorTestId} />
    </div>
  );
}

/** A few lines of text, with the same label, hint and error as a text field. */
export function TextArea({
  label,
  hint,
  error,
  errorTestId,
  id,
  className = "",
  "aria-describedby": more,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & FieldWords) {
  const fieldId = id ?? props.name ?? "text";
  const { said, ...check } = useFieldCheck(error);
  return (
    <div>
      <Label htmlFor={fieldId}>{label}</Label>
      <textarea
        id={fieldId}
        aria-describedby={describedBy(fieldId, said, hint, more)}
        aria-invalid={said ? true : undefined}
        rows={3}
        {...check}
        {...props}
        className={`mt-2 field py-2 placeholder:text-ink-soft ${className}`}
      />
      <FieldNote id={fieldId} hint={hint} error={said} testId={errorTestId} />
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
  asks = false,
  "data-testid": testId,
}: {
  open: boolean;
  title: string;
  /** `onClose` may ask before it closes (DAN-211, text 25): Escape and a press outside call it, and the dialog stays until the page takes it away. */
  asks?: boolean;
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

  // Before the first paint: it opens from the button pressed for it, and closes back to it (DAN-302).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const closeQuietly = () => {
      closingQuietly.current = true;
      el.close();
    };
    if (open && !el.open) {
      const opener = openerNow();
      // The browser gives the focus back to where it was. Safari leaves it nowhere after a press.
      if (opener && document.activeElement === document.body) opener.on.focus({ preventScroll: true });
      el.showModal();
      growFrom(el, opener?.box ?? null);
    }
    if (!open && el.open) closeQuietly();
    return () => {
      // Most dialogs are simply taken off the page to shut them: a picture of it closes in its place.
      // Escape has closed it already, a moment ago, and it is still to be seen.
      if (el.open || getComputedStyle(el).display !== "none") leaveBehind(el, { shade: true });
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
        else if (asks) {
          event.preventDefault();
          onClose();
        }
      }}
      onClose={() => {
        if (closingQuietly.current) {
          closingQuietly.current = false;
          return;
        }
        if (onClose && asks) {
          // Closed over the page's head by a second Escape: it comes back, and the page is asked.
          ref.current?.showModal();
          onClose();
        } else if (onClose) onClose();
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
