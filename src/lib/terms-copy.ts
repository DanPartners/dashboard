import type { TermsText } from "./dan-terms";

/**
 * A copy of Dan's terms for the owner to keep (DAN-288): the whole text under
 * its title and its version, in a plain text file that opens anywhere. The
 * title is English, as the terms are.
 */
export function termsCopy({ version, text }: TermsText): { name: string; text: string } {
  return { name: `dan-terms-${version.replace(/[^\w.-]+/g, "-")}.txt`, text: `Dan's terms for shops\nVersion ${version}\n\n${text}\n` };
}

/** Hands the copy to the browser, which saves it as a file. */
export function downloadTerms(terms: TermsText): void {
  const copy = termsCopy(terms);
  const url = URL.createObjectURL(new Blob([copy.text], { type: "text/plain;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.download = copy.name;
  anchor.href = url;
  anchor.click();
  // The browser may still be reading it.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
