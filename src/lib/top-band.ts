/** Tells the page a size of something in its frame, as a CSS variable, for as long as it is there. */
function watch(element: HTMLElement | null, name: string, size: (element: HTMLElement) => number) {
  if (!element || typeof ResizeObserver === "undefined") return;
  const root = document.documentElement;
  const tell = () => root.style.setProperty(name, `${size(element)}px`);
  tell();
  const watching = new ResizeObserver(tell);
  watching.observe(element);
  return () => {
    watching.disconnect();
    root.style.removeProperty(name);
  };
}

/**
 * How tall the band stuck along the top of the screen is (the support band,
 * the printers' strip, a locked screen's header), told to the page as
 * `--band`, so something else that sticks to the top (the Orders board's
 * tabs on a phone, DAN-183) stops under it and not behind it.
 *
 * A ref for the band's element: `ref={watchTopBand}`.
 */
export const watchTopBand = (band: HTMLElement | null) => watch(band, "--band", (element) => element.offsetHeight);

/**
 * How wide the corner tools are, and a little more, told to the page as
 * `--corner`: the room a page's first row leaves them (DAN-78, CornerSpace in
 * ui.tsx). Measured (DAN-190), since the day, the language, the reading size
 * and what the connection light says all change it.
 *
 * A ref for what holds them: `ref={watchCorner}`.
 */
export const watchCorner = (tools: HTMLElement | null) => watch(tools, "--corner", (element) => element.offsetWidth + 8);
