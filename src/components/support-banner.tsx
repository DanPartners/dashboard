"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { minutesLeft, SUPPORT_END } from "@/lib/support";
import type { Session } from "@/lib/types";

/**
 * Says, on every screen, that this is Dan in a support session and not the
 * owner (DAN-62): whose shop, how long is left, and a way to end it. When the
 * time is up the session is ended here too, without waiting for the cloud to
 * refuse the next request.
 */
export function SupportBanner({ session }: { session: Session }) {
  const { t } = useI18n();
  const router = useRouter();
  const endsAt = session.support?.endsAt ?? null;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!endsAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  const over = endsAt !== null && Date.parse(endsAt) <= now;
  // The session is ended on the support page, not here: ending it here would
  // sign this screen out first, and the sign-in page would open instead.
  useEffect(() => {
    if (over) router.replace(SUPPORT_END);
  }, [over, router]);

  if (!endsAt) return null;
  const minutes = minutesLeft(endsAt, now);
  return (
    <div className="no-print flex items-center justify-between gap-4 bg-ink px-4 py-2 text-paper md:px-8" role="status" data-testid="support-banner">
      <p className="min-w-0 truncate">
        <span className="font-display text-sm tracking-[0.16em] uppercase">{t("supportBanner")}</span>
        <span className="ml-3 text-sm opacity-80">
          {/* On a phone the shop's name is in the header just below; here only the time left. */}
          <span className="hidden sm:inline">{session.shop.name} · </span>
          {t(minutes === 1 ? "supportEndsOne" : "supportEnds").replace("{n}", String(minutes))}
        </span>
      </p>
      <button
        type="button"
        className="min-h-9 shrink-0 cursor-pointer border border-paper/50 px-3 font-display text-sm tracking-[0.12em] uppercase hover:bg-paper hover:text-ink"
        onClick={() => router.replace(SUPPORT_END)}
        data-testid="support-end"
      >
        {t("supportEnd")}
      </button>
    </div>
  );
}
