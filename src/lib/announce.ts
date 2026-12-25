"use client";

const ID = "dan-announce";

/**
 * Words for a screen reader alone: what a spinner says to the eye (DAN-302).
 * Kept in one polite region. While a dialog is open the rest of the page is
 * out of reach of a screen reader, so the region goes into the dialog then.
 */
export function announce(words: string) {
  let region = document.getElementById(ID);
  if (!region) {
    region = document.createElement("div");
    region.id = ID;
    region.className = "sr-only";
    region.setAttribute("aria-live", "polite");
  }
  const home = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
  if (region.parentElement !== home) home.append(region);
  region.textContent = "";
  const said = region;
  // Emptied first, and filled a moment later: the same words twice are read twice.
  window.setTimeout(() => (said.textContent = words), 80);
}
