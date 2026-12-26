"use client";

import { Fragment } from "react";
import { DAN_EMAIL } from "./menu-ways";

/**
 * A sentence that names Dan's address, with the address as a link that opens
 * an email with its subject filled in (DAN-268): "Ask Dan" named no way to
 * reach Dan. The words are copy strings, so the address is found in them.
 * Not for a red refusal, nor inside something that is itself a link: there
 * the address stays plain text.
 */
export function MailDan({ words, subject }: { words: string; subject: string }) {
  const parts = words.split(DAN_EMAIL);
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <a href={`mailto:${DAN_EMAIL}?subject=${encodeURIComponent(subject)}`} className="font-medium text-ink underline underline-offset-4" data-testid="mail-dan">
              {DAN_EMAIL}
            </a>
          ) : null}
          {part}
        </Fragment>
      ))}
    </>
  );
}
