"use client";

import { useEffect, useId, useRef } from "react";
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

/** One choice of several, or something switched on: pressed is ink on paper turned round. */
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
      className={`min-h-control cursor-pointer border px-3 font-display transition-colors duration-150 active:scale-[0.97] ${pressed ? "border-ink bg-ink text-paper" : "border-rule text-ink-soft hover:bg-paper-deep"} ${className}`}
    />
  );
}

/** A button that is only a picture. Its name goes in `label`, for a screen reader and as the tip. */
export function IconButton({
  label,
  className = "",
  children,
  ...props
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "aria-label"> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} {...props} className={`grid size-control cursor-pointer place-items-center border border-rule active:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-40 ${className}`}>
      {children}
    </button>
  );
}

/** A button that reads as a link: a way back, or something offered quietly. */
export function LinkButton({ className = "", ...props }: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type">) {
  return <button type="button" {...props} className={`min-h-control cursor-pointer font-display text-ink-soft underline active:text-ink ${className}`} />;
}

export function PageTitle({
  kicker,
  title,
  gloss,
  className = "mb-6",
}: {
  kicker?: string;
  title: string;
  gloss?: string;
  className?: string;
}) {
  return (
    <header className={`border-b-[3px] border-ink pb-3 ${className}`}>
      {kicker ? <Kicker>{kicker}</Kicker> : null}
      {/* Clear of the corner tools, where the page has them (--corner, DAN-78). */}
      <div className="mt-1 flex min-h-10 items-center gap-3 pr-[var(--corner,0px)] md:items-baseline">
        <h1 className="type-page">{title}</h1>
        {gloss ? <p className="font-zh text-base text-accent-ink md:text-lg">{gloss}</p> : null}
      </div>
    </header>
  );
}

export function Button({
  variant = "ink",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "ink" | "accent" | "ghost" | "line" }) {
  const styles = {
    ink: "bg-ink text-paper hover:bg-ink/90 active:bg-ink/80",
    accent: "bg-accent text-on-accent hover:bg-accent-deep active:bg-accent-deep",
    ghost: "bg-transparent text-ink hover:bg-paper-deep active:bg-paper-deep",
    line: "border border-rule bg-paper-raised text-ink hover:bg-paper-deep active:bg-paper-deep",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex min-h-control cursor-pointer items-center justify-center gap-2 px-3.5 text-center font-display text-base leading-none transition-transform duration-75 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 ${styles} ${className}`}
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
        className="mt-2 field outline-none placeholder:text-ink-soft/70"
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
      <textarea id={fieldId} aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined} rows={3} {...props} className="mt-2 field py-2 outline-none placeholder:text-ink-soft/70" />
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
      <div className={`border-b border-rule px-5 py-4 ${full ? "mx-auto w-full max-w-read" : ""}`}>
        <h2 id={titleId} className="font-display text-3xl leading-none">
          {title}
        </h2>
      </div>
      <div className={`px-5 py-4 ${full ? "mx-auto w-full max-w-read" : ""}`}>{children}</div>
    </dialog>
  );
}
