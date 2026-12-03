import { flushSync } from "react-dom";

/**
 * Changes what part of a page shows as a crossfade (DAN-113): the old view
 * fades as the new one rises 8px into its place, over 200ms (the `dan-page`
 * view transition in globals.css). For a change that is not a page change,
 * such as the Board/List switch, which keeps its choice in this device's
 * store and so cannot be a React transition. The part is named only for the
 * change, so it does not take part in a page change. Taps go straight
 * through while it fades. No motion asked for, or no view transitions in
 * this browser: the change is simply made.
 */
export function crossfade(part: HTMLElement | null, change: () => void) {
  const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!part || reduced || typeof document.startViewTransition !== "function") {
    change();
    return;
  }
  part.style.viewTransitionName = "dan-part";
  part.style.setProperty("view-transition-class", "dan-page");
  const done = () => {
    part.style.viewTransitionName = "";
    part.style.removeProperty("view-transition-class");
  };
  try {
    const transition = document.startViewTransition(() => flushSync(change));
    transition.finished.then(done, done);
  } catch {
    done();
    change();
  }
}
