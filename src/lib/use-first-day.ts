"use client";

import { countDrafts } from "./drafts";
import { kindOf } from "./flows";
import { getFloorPlan, onFloorPlan } from "./floor";
import { bankIsEmpty, byWay, wayOn, WAYS } from "./ordering";
import { getPayments } from "./payments";
import { firstDay, type FirstDay } from "./setup-next";
import { useSharedFact } from "./shared-fact";
import { usesCatalogue } from "./shop-capabilities";
import { useShop } from "./shop-context";
import { shopAddressOf } from "./tables";
import { isVisitor } from "./visitor";

/**
 * What is left before customers can order, from the shop as it stands
 * (DAN-220). Null while that is not known (the shop is still loading, or the
 * cloud does not say which ways work), and for a demo shop's visitor, who
 * has nothing to set up: then nothing is claimed either way.
 *
 * Two things the shop's snapshot does not hold are asked for (DAN-211, text
 * 41): whether Dan can take cards at all, only while a card is ticked and not
 * connected, and how many tables the floor plan has, only while table service
 * is on. Until they are known nothing is claimed; where the cloud does not
 * say, the list is as it was before.
 *
 * `finishing`: at the end of the setup. A new shop is open until then, and
 * the cloud closes it there when it still needs a phone number (DAN-273).
 */
export function useFirstDay(finishing = false): FirstDay | null {
  const { snapshot, persisted } = useShop();
  const session = persisted.session;
  const ordering = snapshot?.ordering;
  const mine = Boolean(ordering?.waysReady && session && !isVisitor(session));
  const cloud = mine && session?.cloudUrl && session.cloudToken ? { url: session.cloudUrl, token: session.cloudToken } : null;
  const cardWaits = Boolean(ordering?.waysReady && !ordering.waysReady.cards && WAYS.some((way) => wayOn(ordering.settings, way) && byWay(ordering.settings)[way].card));
  const cards = useSharedFact(cloud && cardWaits ? `cards ${cloud.token}` : null, async () => {
    const status = await getPayments(cloud!.url, cloud!.token);
    return Boolean(status.deal && status.terms);
  });
  const floor = useSharedFact(cloud && ordering?.settings.table ? `tables ${cloud.token}` : null, async () => (await getFloorPlan(cloud!)).tables.length, onFloorPlan);
  if (!snapshot?.ordering.waysReady || !session || isVisitor(session)) return null;
  const { settings, shopType, bank, waysReady, opening } = snapshot.ordering;
  if (cloud && ((cardWaits && !cards.known) || (settings.table && !floor.known))) return null;
  return firstDay({
    settings,
    ways: waysReady,
    bankReady: !bankIsEmpty(bank),
    details: Boolean(snapshot.shop.address?.trim()),
    published: snapshot.items.length - countDrafts(snapshot.items),
    items: snapshot.items.length,
    address: shopAddressOf(session),
    catalogue: usesCatalogue(kindOf(shopType, settings)),
    open: opening ? opening.open && !(finishing && !opening.since) : true,
    cardsCanStart: cloud && cardWaits ? cards.value : null,
    tables: cloud && settings.table ? floor.value : null,
  });
}
