"use client";

import { useI18n } from "@/lib/i18n";
import { useShop } from "@/lib/shop-context";
import { Button, CornerSpace } from "./ui";

/**
 * In place of the page while the shop has not loaded: the Dan cloud has not
 * answered for 10 seconds, or the load failed (DAN-154). The corner light
 * says Disconnected too, in full on a phone, so the words leave room for it;
 * Retry asks again now.
 */
export function NoShopYet() {
  const { t } = useI18n();
  const shop = useShop();
  return (
    <section className="flow-root py-6" data-testid="no-shop-yet">
      <CornerSpace className="h-6" />
      <p>{t("serverDown")}</p>
      <Button className="mt-4" variant="neutral" onClick={() => void shop.retryRemote().catch(() => undefined)}>
        {t("retry")}
      </Button>
    </section>
  );
}
