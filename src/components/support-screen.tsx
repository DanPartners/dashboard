"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { linkToken, supportSignIn } from "@/lib/cloud";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { inSupport } from "@/lib/storage";
import { supportStep } from "@/lib/support";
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
  // The link this tab has used (a link works once), and whether the page is opening a session or has said why it could not.
  const used = useRef<string | null>(null);
  const busy = useRef(false);
  const { adoptSupportSession, logout } = shop;

  /*
   * Acts on every visit, by what the address says (DAN-211, text 94). The framework keeps this page when it is left and shows
   * it again with its state, so End (which leads here with ?end=1) is a second visit of the same page: it must sign the
   * session out, not find that the page has run before. A second link pasted into a tab that stands here changes only the
   * part after #, and loads nothing: hashchange tells of it.
   */
  useEffect(() => {
    const visit = () => {
      const token = linkToken(window.location.hash);
      const ending = new URLSearchParams(window.location.search).has("end");
      const step = supportStep({ token, ending, used: used.current, busy: busy.current, inSupport: inSupport() });
      // The link works once: it does not stay in the address bar or the history.
      if (token || ending) window.history.replaceState(null, "", window.location.pathname);
      if (step === "leave") return;
      if (step === "orders") {
        router.replace("/shop/orders");
        return;
      }
      if (step === "open" && token) {
        used.current = token;
        busy.current = true;
        window.setTimeout(() => setState({ name: "opening" }), 0);
        supportSignIn(token)
          .then(({ cloud, endsAt }) => adoptSupportSession(cloud, endsAt))
          .then(() => {
            if (used.current !== token) return;
            busy.current = false;
            router.replace("/shop/orders");
          })
          .catch((caught: unknown) => {
            if (used.current !== token) return;
            const code = isDanError(caught) ? caught.code : undefined;
            setState({ name: "refused", message: messageForError(code, t, caught instanceof Error ? caught.message : undefined) });
          });
        return;
      }
      // Sent here to end it (the End button, or its time ran out): the session is signed out at the shop too, and this tab
      // forgets it whether or not the cloud could be told. The cloud ends it by itself after the half hour.
      if (step === "end" && inSupport()) logout();
      busy.current = false;
      window.setTimeout(() => setState((now) => (now.name === "ended" ? now : { name: "ended" })), 0);
    };
    visit();
    window.addEventListener("hashchange", visit);
    return () => window.removeEventListener("hashchange", visit);
  }, [adoptSupportSession, logout, router, t]);

  return (
    <SignedOutPage>
      <div className="mt-6 card p-6" data-testid="support-screen" data-state={state.name}>
        {state.name === "opening" ? (
          <p role="status">{t("supportOpening")}</p>
        ) : state.name === "ended" ? (
          <p data-testid="support-ended">{t("supportEnded")}</p>
        ) : (
          <p className="notice-bad" role="alert" data-testid="link-invalid">
            {state.message}
          </p>
        )}
      </div>
    </SignedOutPage>
  );
}
