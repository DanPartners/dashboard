/**
 * How tall the band stuck along the top of the screen is (the support band,
 * the printers' strip, a locked screen's header), told to the page as
 * `--band`, so something else that sticks to the top (the Orders board's
 * tabs on a phone, DAN-183) stops under it and not behind it.
 *
 * A ref for the band's element: `ref={watchTopBand}`.
 */
export function watchTopBand(band: HTMLElement | null) {
  if (!band || typeof ResizeObserver === "undefined") return;
  const root = document.documentElement;
  const tell = () => root.style.setProperty("--band", `${band.offsetHeight}px`);
  tell();
  const watching = new ResizeObserver(tell);
  watching.observe(band);
  return () => {
    watching.disconnect();
    root.style.removeProperty("--band");
  };
}
