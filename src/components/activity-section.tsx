"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { lostCall } from "@/lib/ask-again";
import { isDanError } from "@/lib/errors";
import { detailWords } from "@/lib/activity-details";
import { dayAndClock, orderLabel } from "@/lib/format";
import { kindOf } from "@/lib/flows";
import { type CopyKey, messageForError, useI18n } from "@/lib/i18n";
import { usesCatalogue } from "@/lib/shop-capabilities";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import type { ActivityEntry } from "@/lib/types";
import { CouldNotLoad } from "./could-not-load";
import { Button } from "./ui";

/*
 * Settings, Activity (RK, 1 Dec 2026, DAN-94): everything done in the shop,
 * newest first, written once and kept for good (DAN-44). The owner is the
 * only person who signs in; a Dan support session acts as the owner and is
 * named "Dan support". Lines from before DAN-94 still read as they were:
 * staff by their own name, and the staff and printer changes in their words.
 */

type Note = { text: string; failed: boolean } | null;

function useFailure() {
  const { t } = useI18n();
  return (caught: unknown): Note => ({
    text: messageForError(isDanError(caught) ? caught.code : undefined, t, caught instanceof Error ? caught.message : undefined),
    failed: true,
  });
}

function NoteLine({ note, testId }: { note: Note; testId: string }) {
  if (!note) return null;
  return (
    <p className={`type-hint ${note.failed ? "text-accent-ink" : "text-ink-soft"}`} role={note.failed ? "alert" : "status"} data-testid={testId}>
      {note.text}
    </p>
  );
}

/**
 * What an entry says was done, in the page's language; a change without words
 * of its own by its name. The staff and printer actions stay for the lines
 * written while shops had them (before DAN-93 and DAN-94).
 */
const ACTIONS: Record<string, CopyKey> = {
  // Dan moved the shop to another plan (DAN-211, text 47).
  plan_changed: "actPlanChanged",
  // What was changed, by its name (DAN-211, text 93).
  ordering_changed: "actOrderingChanged",
  shop_changed: "actShopChanged",
  // Who runs the shop (DAN-312).
  business_changed: "actBusinessChanged",
  shop_kind_changed: "actShopKindChanged",
  charges_changed: "actChargesChanged",
  constraints_changed: "actConstraintsChanged",
  dish_added: "actDishAdded",
  dish_removed: "actDishRemoved",
  category_added: "actCategoryAdded",
  category_changed: "actCategoryChanged",
  category_removed: "actCategoryRemoved",
  signed_in: "actSignedIn",
  support_opened: "actSupportOpened",
  logout: "actSignedOut",
  order_taken: "actOrderTaken",
  order_placed_online: "actOrderOnline",
  // The customer added or changed their name and phone after sending (DAN-165).
  order_details_given: "actDetailsGiven",
  order_moved: "actOrderMoved",
  order_changed: "actOrderChanged",
  order_cancelled: "actOrderCancelled",
  sold_out_on: "actSoldOutOn",
  sold_out_off: "actSoldOutOff",
  stock_set: "actStockSet",
  stock_off: "actStockOff",
  // Table bookings (DAN-157).
  booking_made: "actBookingMade",
  booking_changed: "actBookingChanged",
  booking_moved: "actBookingMoved",
  booking_seated: "actBookingSeated",
  booking_cancelled: "actBookingCancelled",
  booking_no_show: "actBookingNoShow",
  booking_finished: "actBookingFinished",
  booking_restored: "actBookingRestored",
  // "Send the email again" (DAN-211, text 53).
  booking_emailed: "actBookingEmailed",
  booking_settings: "actBookingSettings",
  seats_changed: "actSeatsChanged",
  dish_changed: "actDishChanged",
  courier_booked: "actCourierBooked",
  courier_called_off: "actCourierCalledOff",
  changed_to_collection: "actToCollection",
  delivery_by_set: "actDeliveryBy",
  bank_transfer_paid: "actBankPaid",
  // Where customers pay into by bank transfer (DAN-294).
  bank_changed: "actBankChanged",
  order_paid: "actOrderPaid",
  order_unpaid: "actOrderUnpaid",
  difference_settled: "actDifferenceSettled",
  rejectBankTransfer: "actBankRejected",
  order_rejected: "actOrderRejected",
  card_refunded: "actCardRefunded",
  card_refund_pending: "actCardRefundPending",
  card_refund_failed: "actCardRefundFailed",
  square_cancel_failed: "actSquareCancelFailed",
  square_update_failed: "actSquareUpdateFailed",
  addStaff: "actStaffAdded",
  renameStaff: "actStaffRenamed",
  setStaffPin: "actStaffPin",
  removeStaff: "actStaffRemoved",
  createCustomer: "actCustomer",
  addStamp: "actStamp",
  redeemReward: "actReward",
  reprintOrder: "actReprint",
  testPrint: "actTestPrint",
  savePrinter: "actPrinterSaved",
  removePrinter: "actPrinterRemoved",
  shop_opened: "actShopOpened",
  shop_closed: "actShopClosed",
  shop_closed_unwatched: "actShopClosedUnwatched",
  own_domain_added: "actOwnDomainAdded",
  own_domain_removed: "actOwnDomainRemoved",
  table_opened: "actTableOpened",
  table_closed: "actTableClosed",
  table_key_reissued: "actTableKey",
  table_opening: "actTableOpening",
  table_pays: "actTablePays",
  table_paying: "actTablePaying",
  table_reopened: "actTableReopened",
  table_calls: "actTableCalls",
  kitchen_station_added: "actKitchenStationAdded",
  kitchen_station_changed: "actKitchenStationChanged",
  kitchen_station_removed: "actKitchenStationRemoved",
  kitchen_delay: "actKitchenDelay",
  menu_languages: "actMenuLanguages",
  menu_names_translated: "actMenuNamesTranslated",
  menu_names_filled: "actMenuNamesFilled",
  menu_name_changed: "actMenuNameChanged",
  menu_names_published: "actMenuNamesPublished",
  menu_names_discarded: "actMenuNamesDiscarded",
  promo_code_added: "actPromoAdded",
  promo_code_changed: "actPromoChanged",
  promo_code_paused: "actPromoPaused",
  promo_code_resumed: "actPromoResumed",
  timed_menu_added: "actTimedMenuAdded",
  timed_menu_changed: "actTimedMenuChanged",
  timed_menu_removed: "actTimedMenuRemoved",
};

/** The same for an e-commerce shop, whose items are not on a menu (RK, 22 Dec 2026, DAN-201). */
const CATALOGUE_ACTIONS: Record<string, CopyKey> = { ...ACTIONS, sold_out_off: "actAvailableAgain" };

/**
 * Words for changes the page has no translated copy for, kept as the page has
 * always shown them. The item names are the API's since the rename; the
 * dish-menu names are what activity recorded before it is stored under.
 */
const ACTION_WORDS: Record<string, string> = {
  setBoardPreset: "Change order columns",
  createItem: "Create menu item",
  updateItem: "Update menu item",
  deleteItem: "Delete menu item",
  removeItemPhoto: "Remove menu item photo",
  createMenuItem: "Create menu item",
  updateMenuItem: "Update menu item",
  deleteMenuItem: "Delete menu item",
  removeMenuItemPhoto: "Remove menu item photo",
};

/** "updateBoard" as "Update board", for a change with no words of its own. */
export function actionWords(action: string): string {
  if (ACTION_WORDS[action]) return ACTION_WORDS[action];
  const spaced = action.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** The start and end of a day, as typed in a date field (this device's time). */
export function dayBounds(day: string): { from: string; to: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const [year, month, date] = day.split("-").map(Number);
  const from = new Date(year, month - 1, date);
  const to = new Date(year, month - 1, date + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

/**
 * Settings, Activity: everything done in the shop. Who: everyone, the owner
 * (Dan support's lines share the owner's id, so they show there too), or
 * online customers.
 */
export function ActivityView() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const failure = useFailure();
  const [by, setBy] = useState("");
  const [day, setDay] = useState("");
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  // The newest page could not be fetched (DAN-211, text 72): a call that was lost is asked again by itself.
  const [loadFailed, setLoadFailed] = useState<{ lost: object | null } | null>(null);
  const asking = useAskAgain(loadFailed?.lost ?? null);
  const owner = shop.persisted.session?.staff.id ?? null;
  const ordering = shop.snapshot?.ordering;
  const actions = usesCatalogue(kindOf(ordering?.shopType, ordering?.settings ?? { table: false })) ? CATALOGUE_ACTIONS : ACTIONS;

  // Per sign-in: the context's helpers change with every update of the shop.
  const signedIn = shop.persisted.session?.token ?? "";
  const fetchPage = useCallback(
    (before: string | null) => {
      const bounds = dayBounds(day);
      return shop.loadActivity({ by: by || null, from: bounds?.from ?? null, to: bounds?.to ?? null, before, limit: 50 });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [by, day, signedIn],
  );

  // The newest page, again whenever the filters change.
  useEffect(() => {
    let gone = false;
    fetchPage(null)
      .then((page) => {
        if (gone) return;
        setEntries(page.entries);
        setMore(page.more);
        setNote(null);
        setLoadFailed(null);
      })
      .catch((caught: unknown) => {
        if (gone) return;
        setNote(failure(caught));
        setLoadFailed({ lost: lostCall(caught) ? {} : null });
      });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchPage, asking.turn]);

  async function older() {
    setBusy(true);
    try {
      const page = await fetchPage(entries?.at(-1)?.at ?? null);
      setEntries((current) => [...(current ?? []), ...page.entries]);
      setMore(page.more);
    } catch (caught) {
      setNote(failure(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-4xl" data-testid="activity">
      <p className="max-w-form text-ink-soft">{t("activityLede")}</p>
      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="block">
          <span className="block type-label text-ink-soft">{t("activityWho")}</span>
          <select className="mt-1 field w-auto" value={by} onChange={(event) => setBy(event.target.value)} data-testid="activity-by">
            <option value="">{t("activityEveryone")}</option>
            {owner ? <option value={owner}>{t("roleOwner")}</option> : null}
            <option value="online">{t("activityOnline")}</option>
          </select>
        </label>
        <label className="block">
          <span className="block type-label text-ink-soft">{t("activityDay")}</span>
          <input type="date" className="mt-1 field w-auto" value={day} onChange={(event) => setDay(event.target.value)} data-testid="activity-day" />
        </label>
      </div>
      {loadFailed?.lost && note ? <CouldNotLoad className="mt-2" message={note.text} again={asking.again} testId="activity-status" /> : <NoteLine note={note} testId="activity-status" />}
      {entries === null ? (
        // "Loading…" goes when the loading has failed (DAN-211, text 72).
        loadFailed ? null : <p className="mt-6 text-ink-soft">{t("activityLoading")}</p>
      ) : entries.length === 0 ? (
        <p className="mt-6 text-ink-soft" data-testid="activity-empty">
          {t("activityEmpty")}
        </p>
      ) : (
        <ol className="mt-6 list-card">
          {entries.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3" data-testid="activity-entry" data-action={entry.action}>
              <time className="w-32 shrink-0 type-hint text-ink-soft" dateTime={entry.at}>
                {dayAndClock(entry.at, locale)}
              </time>
              <span className="w-32 shrink-0 font-display" data-testid="activity-who">
                {entry.byRole === "online" ? t("activityOnline") : entry.byName}
              </span>
              {/* What was done goes beneath when and who where little room is left beside them (DAN-190). */}
              <span className="min-w-0 grow basis-48" data-testid="activity-what">
                {actions[entry.action] ? t(actions[entry.action]) : actionWords(entry.action)}
                {entry.orderNumber && entry.orderId ? (
                  <>
                    {" "}
                    <Link href={`/shop/orders/${entry.orderId}`} className="underline">
                      {orderLabel(entry.orderNumber)}
                    </Link>
                  </>
                ) : null}
                {entry.detail ? <span className="text-ink-soft"> · {detailWords(entry.action, entry.detail, t, locale)}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      )}
      {more ? (
        <div className="mt-4">
          <Button type="button" variant="neutral" busy={busy} onClick={() => void older()}>
            {t("activityOlder")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
