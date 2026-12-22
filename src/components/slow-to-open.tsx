"use client";

import { copyFor } from "@/lib/i18n";
import { buttonClass } from "./button-style";

/**
 * What a page says when its own code does not arrive (DAN-190). A connection
 * that drops as the page loads, or one file lost on the way, leaves the splash
 * up for good, or a sign-in form that does nothing, and there is no code to say
 * so. So these words are in the page as it is sent, and CSS alone brings them
 * up after 12 seconds (`.slow-to-open` in globals.css). They go with whatever
 * is waiting: the splash holds them, and a signed-out page until it runs.
 *
 * In both languages: without its code, a page cannot read which one this
 * device is set to.
 */
export function SlowToOpen() {
  // The browser's own reload, called from the element itself: this has to work without any of the page's files, and React
  // would drop such a handler, so the link is written out. Its empty address alone would open the page without what follows
  // the #, which is where an invite, a password reset or a support session has its code.
  const reload =
    `<a href="" onclick="location.reload();return false" class="${buttonClass("accent")}">` +
    `${copyFor("en", "slowToOpenReload")}<span lang="zh-Hant">${copyFor("zh-Hant", "slowToOpenReload")}</span></a>`;
  return (
    <div
      role="status"
      className="slow-to-open no-print fixed inset-x-4 bottom-6 z-50 mx-auto max-w-form rounded-panel border border-rule bg-paper-raised p-4 text-center shadow-float"
      data-testid="slow-to-open"
    >
      <p>{copyFor("en", "slowToOpen")}</p>
      <p lang="zh-Hant" className="mt-1">
        {copyFor("zh-Hant", "slowToOpen")}
      </p>
      <p className="mt-4" dangerouslySetInnerHTML={{ __html: reload }} />
    </div>
  );
}
