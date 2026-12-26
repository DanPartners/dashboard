"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n";
import { useDock } from "@/lib/use-dock";
import { HELD_MARK, answerLeave, anyUnsaved, asking, askLeave, backCloses, claim, holdsBack, subscribe } from "@/lib/unsaved";
import { Button, Dialog } from "./ui";

/**
 * Says that this page or form holds something unsaved (DAN-211, text 25), so
 * that leaving asks first. `onBack`: a form over a page, which the browser's
 * Back closes instead of leaving the page; it is called once the owner has
 * agreed to lose what was typed, or at once when nothing was.
 */
export function useUnsaved(dirty: boolean, onBack?: () => void) {
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  const closes = Boolean(onBack);
  useEffect(() => {
    if (!dirty && !closes) return;
    return claim({ dirty, onBack: closes ? () => back.current?.() : undefined });
  }, [dirty, closes]);
}

const held = () => Boolean((window.history.state as Record<string, unknown> | null)?.[HELD_MARK]);
const hold = () => {
  if (!held()) window.history.pushState({ ...(window.history.state as object | null), [HELD_MARK]: true }, "");
};

/**
 * The one place that asks "Leave without saving?" (DAN-211, text 25): for a
 * link, for the browser's Back, and for whoever calls `askLeave` (Cancel,
 * Escape). Closing the tab or loading the page again asks in the browser's
 * own words, as no page can change them.
 */
export function LeaveGuard() {
  const { t } = useI18n();
  const router = useRouter();
  const open = useSyncExternalStore(subscribe, asking, () => false);
  const holding = useSyncExternalStore(subscribe, holdsBack, () => false);
  const unsaved = useSyncExternalStore(subscribe, anyUnsaved, () => false);
  // Set while this component itself steps through the history, so that step is not asked about.
  const quiet = useRef(0);

  useEffect(() => {
    if (!unsaved) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers need a value; none shows it.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [unsaved]);

  // A link inside or out of the dashboard: asked first, then followed.
  useEffect(() => {
    if (!unsaved) return;
    const link = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!target || target.target === "_blank" || target.hasAttribute("download")) return;
      const to = new URL(target.href, window.location.href);
      if (to.protocol !== "http:" && to.protocol !== "https:") return;
      // The same page, another place on it: nothing is lost.
      if (to.origin === window.location.origin && to.pathname === window.location.pathname && to.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      void askLeave().then((leave) => {
        if (!leave) return;
        if (to.origin === window.location.origin) router.push(`${to.pathname}${to.search}${to.hash}`);
        else window.location.assign(to.href);
      });
    };
    document.addEventListener("click", link, true);
    return () => document.removeEventListener("click", link, true);
  }, [unsaved, router]);

  // The browser's Back: while something is held, one step of the history stands in front of the page, and Back takes that step first.
  useEffect(() => {
    const back = () => {
      if (quiet.current > 0) {
        quiet.current -= 1;
        return;
      }
      // Nothing held, or forward onto the step again: the browser's own.
      if (!holdsBack() || held()) return;
      const leave = () => {
        const close = backCloses();
        // A form closes and its page stays; a page is left by the step behind it.
        if (close) close();
        else {
          quiet.current += 1;
          window.history.back();
        }
      };
      if (!anyUnsaved()) return leave();
      hold();
      void askLeave().then((yes) => {
        if (!yes) return;
        // The step put back for the question is taken away again first.
        quiet.current += 1;
        window.history.back();
        leave();
      });
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    if (!holding) return;
    hold();
    return () => {
      // Saved, or closed by its own button: the step in front is taken away, so Back is the browser's again.
      if (held() && !holdsBack()) {
        quiet.current += 1;
        window.history.back();
      }
    };
  }, [holding]);

  return (
    <Dialog open={open} title={t("leaveUnsaved")} onClose={() => answerLeave(false)} data-testid="leave-question">
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="accent" onClick={() => answerLeave(false)} data-testid="leave-keep">
          {t("leaveKeep")}
        </Button>
        <Button variant="neutral" onClick={() => answerLeave(true)} data-testid="leave-go">
          {t("leaveGo")}
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * "Not saved yet", with Save, along the foot of the screen (DAN-211, text
 * 25): there as soon as something that waits for Save is changed, however far
 * down the page its own Save button is, and there while the line is off.
 * Leaving while it shows asks first. The floating buttons of a phone ride
 * above it (`useDock`), it stands above the keyboard, and the room kept under
 * the page means it covers nothing that can be pressed.
 */
export function UnsavedBar({ dirty, busy, onSave, form }: { dirty: boolean; busy: boolean; onSave?: () => void; form?: string }) {
  const { t } = useI18n();
  const dock = useDock<HTMLDivElement>();
  useUnsaved(dirty);
  // A phone's keyboard covers the foot of the window: the bar is lifted by what it covers.
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!dirty || !view) return;
    const measure = () => setLift(Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)));
    measure();
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
    };
  }, [dirty]);
  if (!dirty) return null;
  return (
    <>
      <div aria-hidden className="h-20" />
      <div
        ref={dock}
        style={lift ? { bottom: lift } : undefined}
        className="no-print fixed inset-x-0 bottom-0 z-20 flex min-h-control items-center justify-between gap-3 bg-bar px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-dock md:left-[var(--menu,13.75rem)] md:px-8 md:pb-2.5"
        role="status"
        data-testid="unsaved-bar"
      >
        <span className="type-label">{t("notSavedYet")}</span>
        <Button type={form ? "submit" : "button"} form={form} variant="accent" busy={busy} onClick={onSave} data-testid="unsaved-save">
          {t("unsavedSave")}
        </Button>
      </div>
    </>
  );
}
