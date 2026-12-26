import type { Page } from "@playwright/test";

/**
 * What cannot be read, or reached, on the page as it stands (DAN-190): words cut at an edge, words past the edge of their
 * own box and so onto whatever is beside it, words behind something solid, a word or a short Chinese name broken in two, a
 * button or a field outside its card, a field too narrow for what it holds, and a page wider than the screen. Empty when
 * all is well.
 *
 * Fine, and left out: words cut short with "…", words scrolled out of a strip that scrolls, words only a screen reader
 * says, addresses, which break anywhere, and words passing under a bar that stays put while the page scrolls. The corner
 * tools count while the page is at its top, which is where a page's title is. With a dialog open, only the dialog is
 * looked at.
 */
export function unreadable(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    // Not without end: a font that never arrives would hold this up until the test runs out of time, and not say why.
    await Promise.race([document.fonts.ready, new Promise((done) => setTimeout(done, 5_000))]);
    const problems = new Set<string>();
    for (const font of document.fonts) if (font.status === "loading") problems.add(`the font ${font.family} has not arrived`);
    const wider = Math.round(document.documentElement.scrollWidth - window.innerWidth);
    if (wider > 1) problems.add(`the page is ${wider}px wider than the screen`);

    const words = (text: string) => `"${text.trim().replace(/\s+/g, " ").slice(0, 40)}"`;
    const place = (element: Element) => element.closest("[data-testid]")?.getAttribute("data-testid") ?? element.tagName.toLowerCase();
    // Solid: a photo, or a background nobody can read through.
    const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const solid = (element: Element) => {
      if (/^(img|canvas|video)$/i.test(element.tagName)) return true;
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = "rgba(0, 0, 0, 0)";
      paint.fillStyle = getComputedStyle(element).backgroundColor;
      paint.fillRect(0, 0, 1, 1);
      return paint.getImageData(0, 0, 1, 1).data[3] > 128;
    };
    const staysPut = (element: Element) => {
      for (let up: Element | null = element; up; up = up.parentElement) if (/fixed|sticky/.test(getComputedStyle(up).position)) return true;
      return false;
    };

    const open = [...document.querySelectorAll("dialog[open]")].filter((dialog) => dialog.checkVisibility()).pop();
    const all = document.createTreeWalker(open ?? document.body, NodeFilter.SHOW_TEXT);
    while (all.nextNode()) {
      const node = all.currentNode;
      const element = node.parentElement;
      const text = node.textContent ?? "";
      if (!text.trim() || !element || element.closest(".sr-only, script, style, option, textarea, svg")) continue;
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      // Past the last line a clamp shows (ending in "…") nothing is drawn.
      const clamp = element.closest('[class*="line-clamp"]')?.getBoundingClientRect().bottom ?? Infinity;
      const lines = [...range.getClientRects()].filter((line) => line.width > 1 && line.height > 1 && line.top + line.height / 2 < clamp);
      if (lines.length === 0) continue;
      const left = Math.min(...lines.map((line) => line.left));
      const right = Math.max(...lines.map((line) => line.right));

      // Up through what holds it: a strip that scrolls, or an edge that cuts.
      let outOfSight = false;
      for (let up: Element | null = element; up && up !== document.body; up = up.parentElement) {
        const { overflowX, textOverflow } = getComputedStyle(up);
        if (overflowX === "visible") continue;
        const edge = up.getBoundingClientRect();
        if (right <= edge.right + 1.5 && left >= edge.left - 1.5) continue;
        outOfSight = true;
        if (/hidden|clip/.test(overflowX) && textOverflow !== "ellipsis") problems.add(`${words(text)} in ${place(element)} is cut by ${Math.round(Math.max(right - edge.right, edge.left - left))}px`);
        break;
      }
      if (outOfSight) continue;

      // Its own box: the nearest thing around it that is not part of the line. Then what holds that: a figure with no room
      // beside its label runs out of the row, not of itself. A figure over a bar of the Sales chart may be wider than its bar.
      let box: Element = element;
      while (box.parentElement && /^(inline|contents)$/.test(getComputedStyle(box).display)) box = box.parentElement;
      for (let up: Element | null = element.closest('[data-testid="sales-chart"]') ?? box; up && up !== document.body; up = up.parentElement) {
        // Not drawn itself, so it has no edge to run out of.
        if (getComputedStyle(up).display === "contents") continue;
        const own = up.getBoundingClientRect();
        const past = Math.round(Math.max(right - own.right, own.left - left));
        if (past > 1) {
          problems.add(`${words(text)} in ${place(element)} runs ${past}px out of ${up === box ? "its box" : place(up)}`);
          break;
        }
        const { overflowX, position } = getComputedStyle(up);
        if (overflowX !== "visible" || /absolute|fixed/.test(position)) break;
      }

      // Each word on one line, and a Chinese name of up to four characters, unless it is part of a sentence: in a line of
      // Chinese any character may start the next line.
      const anywhere = getComputedStyle(element).wordBreak === "break-all";
      const name = /^\s*\p{Script=Han}{2,4}\s*$/u.test(text) && !/\p{Script=Han}/u.test((box.textContent ?? "").replace(text, ""));
      const whole = name ? [...text.matchAll(/\p{Script=Han}+/gu)] : [];
      const latin = [...text.matchAll(/\S+/g)].flatMap((token) => (/[@/]|\w[.:]\w/.test(token[0]) ? [] : [...token[0].matchAll(/\p{Script=Latin}{2,}/gu)].map((word) => ({ 0: word[0], index: token.index + word.index }))));
      for (const word of anywhere ? [] : [...latin, ...whole]) {
        range.setStart(node, word.index!);
        range.setEnd(node, word.index! + word[0].length);
        const tops = [...range.getClientRects()].filter((part) => part.width > 0.5).map((part) => part.top);
        if (Math.max(...tops) - Math.min(...tops) > 4) problems.add(`"${word[0]}" in ${place(element)} is broken in two`);
      }

      // What is in front of it, at both ends of each line and its middle.
      if (getComputedStyle(element).pointerEvents === "none") continue;
      const behind = lines
        .flatMap((line) => [line.left + 2, line.left + line.width / 2, line.right - 2].map((x) => ({ x, y: line.top + line.height / 2 })))
        .map(({ x, y }) => document.elementFromPoint(x, y))
        .find((front) => {
          if (!front || front.contains(element) || element.contains(front)) return false;
          if (staysPut(front) && !(window.scrollY === 0 && front.closest('[data-testid="corner-tools"]') && !staysPut(element))) return false;
          for (let up: Element | null = front; up && !up.contains(element); up = up.parentElement) if (solid(up)) return true;
          return false;
        });
      if (behind) problems.add(`${words(text)} in ${place(element)} is behind ${place(behind)}`);
    }

    // Buttons and fields: inside the card that holds them, and wide enough for what they hold.
    for (const control of (open ?? document.body).querySelectorAll<HTMLElement>("button, a, select, input:not([type=hidden])")) {
      if (control.closest(".sr-only") || !control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const at = control.getBoundingClientRect();
      if (at.width < 2 || at.height < 2) continue;
      for (let up = control.parentElement; up && up !== document.body; up = up.parentElement) {
        const look = getComputedStyle(up);
        if (look.overflowX !== "visible") break;
        // A card: an edge drawn on both sides, or a surface of its own with round corners (DAN-191).
        const drawn = parseFloat(look.borderLeftWidth) > 0 && parseFloat(look.borderRightWidth) > 0;
        if (!drawn && (parseFloat(look.borderTopLeftRadius) === 0 || !solid(up))) continue;
        const card = up.getBoundingClientRect();
        const past = Math.round(Math.max(at.right - card.right, card.left - at.left));
        if (past > 1) problems.add(`${place(control)} is ${past}px outside ${place(up)}`);
        break;
      }
      const look = getComputedStyle(control);
      const chosen = control instanceof HTMLSelectElement ? (control.selectedOptions[0]?.text ?? "") : control instanceof HTMLInputElement && !/^(radio|checkbox|file|range|color)$/.test(control.type) ? control.value || control.placeholder : "";
      if (!chosen || chosen.length > 14) continue;
      paint.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
      let needs = paint.measureText(chosen).width + [look.borderLeftWidth, look.borderRightWidth, look.paddingLeft, look.paddingRight].reduce((sum, side) => sum + parseFloat(side), 0);
      if (control instanceof HTMLSelectElement) {
        // With its arrow: as wide as the browser makes a list that holds only this.
        const alone = control.cloneNode() as HTMLSelectElement;
        alone.add(new Option(chosen));
        alone.style.cssText = "position: absolute; width: auto; min-width: 0";
        control.after(alone);
        needs = alone.getBoundingClientRect().width;
        alone.remove();
      }
      const short = Math.round(needs - at.width);
      if (short > 1) problems.add(`${words(chosen)} is ${short}px too long for ${place(control)}`);
    }
    return [...problems];
  });
}
