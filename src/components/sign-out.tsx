"use client";

import { useRef, useState } from "react";
import { DEFAULT_BOARD } from "@/lib/board";
import { ordersToFinish } from "@/lib/closed-shop";
import { isDanError } from "@/lib/errors";
import { messageForError, useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { useShopOpen } from "@/lib/use-shop-open";
import { isVisitor } from "@/lib/visitor";
import { Button, Dialog } from "./ui";

/**
 * Signs this device out. While customers can order it asks first (DAN-270):
 * the shop stays open for five minutes after its last dashboard has gone,
 * and an order that comes then is seen by nobody. The cloud does not say how
 * many dashboards are open, so it is asked on every one. Not of a demo's
 * visitor, nor of Dan's support session: the shop is not theirs to close.
 */
export function SignOutButton({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const open = useShopOpen();
  /** `null` until it is first asked. From then on the question stays in the page, closed, so that Cancel gives the focus back to the button. */
  const [asking, setAsking] = useState<boolean | null>(null);
  const [closing, setClosing] = useState(false);
  /** Why the shop did not close. */
  const [failed, setFailed] = useState<string | null>(null);
  // What comes of closing the shop signs out only while its press still stands: not after Cancel, nor once signed out.
  const press = useRef(0);
  const left = ordersToFinish(shop.snapshot?.board ?? DEFAULT_BOARD, shop.snapshot?.orders ?? []);

  const cancel = () => {
    press.current += 1;
    setAsking(false);
    setClosing(false);
    setFailed(null);
  };
  const leave = () => {
    press.current += 1;
    shop.logout();
  };
  const closeThenLeave = () => {
    const mine = (press.current += 1);
    setClosing(true);
    setFailed(null);
    shop.setOpen(false).then(
      () => {
        if (mine === press.current) leave();
      },
      (error: unknown) => {
        if (mine !== press.current) return;
        setClosing(false);
        setFailed(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined));
      },
    );
  };

  return (
    <>
      <Button variant="neutral" onClick={() => (open && session && !session.support && !isVisitor(session) ? setAsking(true) : leave())} data-testid="sign-out">
        {children}
      </Button>
      {/* Closed meanwhile, on another device: there is nothing left to ask. */}
      {asking !== null ? (
        <Dialog open={asking && open} title={t("signOutOpenTitle")} onClose={cancel} data-testid="sign-out-question">
          {left > 0 ? <p data-testid="sign-out-left">{t(left === 1 ? "signOutOrderLeft" : "signOutOrdersLeft").replace("{count}", String(left))}</p> : null}
          {failed ? (
            <p className="notice-bad type-hint mt-3" role="alert" data-testid="sign-out-failed">
              {failed} {t("signOutStill")}
            </p>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="accent" disabled={closing} onClick={closeThenLeave} data-testid="sign-out-close">
              {closing ? t("signOutClosing") : t("signOutClose")}
            </Button>
            <Button variant="neutral" onClick={leave} data-testid="sign-out-only">
              {t("signOutOnly")}
            </Button>
            <Button variant="neutral" onClick={cancel} data-testid="sign-out-cancel">
              {t("cancel")}
            </Button>
          </div>
        </Dialog>
      ) : null}
    </>
  );
}
