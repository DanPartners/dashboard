"use client";

import { countDrafts } from "./drafts";
import { kindOf } from "./flows";
import { bankIsEmpty } from "./ordering";
import { firstDay, type FirstDay } from "./setup-next";
import { usesCatalogue } from "./shop-capabilities";
import { useShop } from "./shop-context";
import { shopAddressOf } from "./tables";
import { isVisitor } from "./visitor";

/**
 * What is left before customers can order, from the shop as it stands
 * (DAN-220). Null while that is not known (the shop is still loading, or the
 * cloud does not say which ways work), and for a demo shop's visitor, who
 * has nothing to set up: then nothing is claimed either way.
 */
export function useFirstDay(): FirstDay | null {
  const { snapshot, persisted } = useShop();
  const session = persisted.session;
  if (!snapshot?.ordering.waysReady || !session || isVisitor(session)) return null;
  const { settings, shopType, bank, waysReady } = snapshot.ordering;
  return firstDay({
    settings,
    ways: waysReady,
    bankReady: !bankIsEmpty(bank),
    details: Boolean(snapshot.shop.address?.trim()),
    published: snapshot.items.length - countDrafts(snapshot.items),
    items: snapshot.items.length,
    address: shopAddressOf(session),
    catalogue: usesCatalogue(kindOf(shopType, settings)),
  });
}
