import type { Page } from "@playwright/test";
import { boardOrders, customerOrder, type CloudShop } from "./cloud-shop";

/*
 * What a page plays of the new-order sound, for the specs that listen for it
 * (e2e/sounds.spec.ts, e2e/signed-out.spec.ts). The pages record it in
 * window.__danSounds.
 */

/**
 * The browser keeps sound off until a real tap on the page, as a tablet's does. Chromium counts
 * Playwright's own checks on a page as a tap, so whether a page starts with sound allowed would
 * depend on timing: here sound waits for a real tap or key press (a click, a tap or a key in a
 * test) on each page, whatever the browser would allow. As in the browser, a mouse counts as its
 * button goes down and a finger only as it is lifted (DAN-211, text 63).
 */
export function soundWaitsForATap() {
  let tapped = false;
  const tap = (event: Event) => {
    if (event.isTrusted) tapped = true;
  };
  window.addEventListener("pointerdown", (event) => event.pointerType === "mouse" && tap(event), true);
  window.addEventListener("pointerup", tap, true);
  window.addEventListener("keydown", tap, true);
  const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "state")!.get!;
  const resume = AudioContext.prototype.resume;
  Object.defineProperty(AudioContext.prototype, "state", {
    configurable: true,
    get(this: AudioContext) {
      return tapped ? state.call(this) : "suspended";
    },
  });
  AudioContext.prototype.resume = function (this: AudioContext) {
    return tapped ? resume.call(this) : Promise.resolve();
  };
}

export const played = (page: Page) => page.evaluate(() => ((window as unknown as { __danSounds?: { key: string }[] }).__danSounds ?? []).slice());
/** The orders that played on these pages, by id: the shop is the test's own, so every one is the test's. */
export const ours = async (...pages: Page[]) => (await Promise.all(pages.map(played))).flat().map((entry) => entry.key.split("|")[0]).sort();

/** A customer's online order from the shop's ordering site, to pay at the counter: it reaches every open board live, in New under To pay. Its id. */
export async function arrive(page: Page, shop: CloudShop, name: string): Promise<string> {
  const number = await customerOrder(page.request, shop.address, { name });
  return (await boardOrders(page.request, shop)).find((order) => order.number === number)!.id;
}

/** An order's ticket on the board. */
export const ticket = (page: Page, id: string) => page.locator(`article[data-order-id="${id}"]`).filter({ visible: true });
