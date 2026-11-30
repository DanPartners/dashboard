"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { linkToken, supportSignIn } from "@/lib/cloud";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { inSupport } from "@/lib/storage";
import { SignedOutPage } from "./brand-header";

/**
 * Where a support session begins and ends (DAN-62). Dan opens it from the
 * admin app with a one-time link: the link is used here, the session is kept
 * in this tab only, and the shop's dashboard opens. With no link (the session
 * was ended, or its time ran out) it only says so.
 */
export function SupportScreen() {
  const { t } = useI18n();
  const shop = useShop();
  const router = useRouter();
  const [state, setState] = useState<{ name: "opening" } | { name: "ended" } | { name: "refused"; message: string }>({ name: "opening" });
  const started = useRef(false);
  const { adoptSupportSession, logout } = shop;

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = linkToken(window.location.hash);
    const ending = new URLSearchParams(window.location.search).has("end");
    // The link works once: it does not stay in the address bar or the history.
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      // Sent here to end it (the End button, or its time ran out): the session is signed out at the shop too.
      if (ending && inSupport()) logout();
      // A session still open in this tab carries on; otherwise there is none.
      if (inSupport()) router.replace("/shop/orders");
      else window.setTimeout(() => setState({ name: "ended" }), 0);
      return;
    }
    supportSignIn(token)
      .then(({ cloud, endsAt }) => adoptSupportSession(cloud, endsAt))
      .then(() => router.replace("/shop/orders"))
      .catch((caught: unknown) => {
        const code = isDanError(caught) ? caught.code : undefined;
        setState({ name: "refused", message: messageForError(code, t, caught instanceof Error ? caught.message : undefined) });
      });
  }, [adoptSupportSession, logout, router, t]);

  return (
    <SignedOutPage>
      <div className="mt-8 border-t border-rule pt-6" data-testid="support-screen" data-state={state.name}>
        {state.name === "opening" ? (
          <p role="status">{t("supportOpening")}</p>
        ) : state.name === "ended" ? (
          <p data-testid="support-ended">{t("supportEnded")}</p>
        ) : (
          <p className="border-l-2 border-accent pl-3" role="alert" data-testid="link-invalid">
            {state.message}
          </p>
        )}
      </div>
    </SignedOutPage>
  );
}
