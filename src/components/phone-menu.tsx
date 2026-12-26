"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useI18n, type CopyKey } from "@/lib/i18n";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { MenuMark } from "./icon-turn";
import { BOOKINGS_ROUTE, tellBookingsPressed } from "@/lib/bookings";
import { LockIcon } from "./pro-feature";

/** A page in the phone's menu: its name, the name in the other language, its icon, and a count beside it with the words it is read out in. */
export type PhoneMenuLink = { href: string; name: string; gloss: string; icon: LucideIcon; active: boolean; locked?: boolean; pro?: boolean; count?: number | null; said: CopyKey };

/** The count beside a page's name in the menu: "3", read out for what it counts: `said`, with {n} in it. */
export function NavCount({ count, said }: { count: number; said: CopyKey }) {
  const { t } = useI18n();
  return (
    <span className="ml-1.5 inline-block min-w-[1.25rem] rounded-full bg-accent px-1.5 py-0.5 text-center align-[1px] text-[11px] leading-none font-semibold text-on-accent tabular-nums" data-testid="nav-count">
      <span aria-hidden>
        <Roll>{String(count)}</Roll>
      </span>
      <span className="sr-only">{t(said).replace("{n}", String(count))}</span>
    </span>
  );
}

/** The small Pro tag beside a Dan Pro feature's link, on every plan (RK, 17 Dec 2026, DAN-162). */
export function ProTag() {
  const { t } = useI18n();
  return (
    <span className="ml-1.5 inline-block rounded border border-rule px-1.5 py-0.5 align-[1px] text-[10px] leading-none font-semibold tracking-wide text-ink-soft" data-tip-tag data-testid="nav-pro">
      <span aria-hidden>{t("navProTag")}</span>
      <span className="sr-only">{t("planPro")}</span>
    </span>
  );
}

/**
 * A phone's menu (RK, 12 Dec 2026, DAN-152), in place of the bottom bar: a
 * round button at the bottom left that opens every page, each with its icon,
 * above it. The shop and its Open switch head the menu. The language and
 * Sign out are in Settings (DAN-161). New order is not here: on Orders it
 * has its own button.
 *
 * Escape, a tap outside or a page chosen closes it. The button sits under the
 * chat's panel while the menu is shut, and over its own shade while it is open.
 */
export function PhoneMenu({
  links,
  top,
  bottom,
}: {
  links: PhoneMenuLink[];
  /** Whose shop this is, and whether it is open. */
  top: React.ReactNode;
  /** Below the pages. Language and Sign out moved to Settings (DAN-161): nothing for now. */
  bottom?: (close: () => void) => React.ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  // Shut, the menu gives the focus back to its button (DAN-302).
  const shut = useCallback(() => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      shut();
    };
    document.addEventListener("keydown", onKey);
    // The page you are on takes the focus, or else the first.
    const here = panel.current?.querySelector<HTMLElement>("[aria-current='page']") ?? panel.current?.querySelector<HTMLElement>("a[href]");
    here?.focus({ preventScroll: true });
    return () => document.removeEventListener("keydown", onKey);
  }, [open, shut]);

  return (
    <>
      <div
        aria-hidden
        className={`no-print fixed inset-0 z-40 bg-[rgb(27_25_22/0.25)] transition-opacity md:hidden motion-reduce:transition-none ${open ? "opacity-100 duration-200" : "pointer-events-none opacity-0 duration-150"}`}
        onClick={shut}
        data-testid="phone-menu-shade"
      />
      <div
        ref={panel}
        id={id}
        role="dialog"
        aria-label={t("phoneMenu")}
        inert={!open}
        className={`no-print fixed bottom-[calc(var(--float-top)+0.5rem)] left-3 z-50 flex max-h-[calc(100dvh-var(--float-top)-1.5rem)] w-[min(20rem,calc(100vw-1.5rem))] origin-[1.75rem_calc(100%+2.25rem)] flex-col overflow-y-auto rounded-panel bg-paper-raised text-ink shadow-float transition-[opacity,scale,visibility] md:hidden motion-reduce:transition-none ${open ? "visible scale-100 opacity-100 duration-200 ease-arrive" : "invisible scale-[0.94] opacity-0 duration-150 ease-travel"}`}
        data-testid="phone-menu"
        data-open={open ? "true" : "false"}
      >
        <div className="px-5 pt-5 pb-2">{top}</div>
        <nav aria-label="Dan" className="flex flex-col gap-0.5 p-2">
          {links.map((link) => {
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={link.active ? "page" : undefined}
                onClick={() => {
                  // Pressing Bookings is looking at them: the count goes (DAN-211, text 43).
                  if (link.href === BOOKINGS_ROUTE) tellBookingsPressed();
                  shut();
                }}
                className={`flex min-h-control items-center gap-3 rounded-row px-3 transition-colors duration-150 ${link.active ? "bg-tint-2 text-ink" : "text-ink-soft hover:bg-tint-1 hover:text-ink active:bg-tint-2"}`}
                data-testid="phone-menu-link"
              >
                <Icon className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="min-w-0 flex-1 text-base leading-none font-medium" data-locked={link.locked ? "true" : undefined}>
                  {link.name}
                  {link.pro ? <ProTag /> : null}
                  {link.locked ? <LockIcon className="ml-1.5 align-[-1px]" /> : null}
                  {link.count ? <NavCount count={link.count} said={link.said} /> : null}
                </span>
                <span className="shrink-0 font-zh text-xs">{link.gloss}</span>
              </Link>
            );
          })}
        </nav>
        {bottom ? <div className="space-y-2 px-5 pt-1 pb-4">{bottom(() => setOpen(false))}</div> : null}
      </div>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={open ? t("phoneMenuHide") : t("phoneMenuShow")}
        onClick={() => setOpen((was) => !was)}
        className={`no-print fixed bottom-[var(--float-bottom)] left-3 grid size-14 cursor-pointer place-items-center rounded-full bg-paper-raised text-ink shadow-float transition-[background-color,transform] duration-150 hover:bg-paper-raised-tint active:scale-[0.94] md:hidden ${open ? "z-50" : "z-30"}`}
        data-float
        data-testid="phone-menu-button"
      >
        <MenuMark open={open} />
      </button>
    </>
  );
}
