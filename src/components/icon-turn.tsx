/**
 * Two icons that take turns in one button, changing as one (DAN-302): what
 * they share holds still while one gives way to the other where it stands.
 * `on` says which is showing. Both are in the page, so nothing moves aside.
 */
export function IconTurn({ on, from, to }: { on: boolean; from: React.ReactNode; to: React.ReactNode }) {
  return (
    <span className="icon-turn" data-on={on ? "true" : "false"} aria-hidden>
      <span>{from}</span>
      <span>{to}</span>
    </span>
  );
}

/** Three lines that cross into the mark that closes what they opened: the phone's menu button. */
export function MenuMark({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="menu-mark size-6" data-open={open ? "true" : "false"} aria-hidden>
      <path d="M4 5h16" />
      <path d="M4 12h16" />
      <path d="M4 19h16" />
    </svg>
  );
}
