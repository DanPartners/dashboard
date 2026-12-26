"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { isDanError } from "@/lib/errors";
import { CALL_WORDS, getTableCalls, getTableOpening, setTableCalls, setTableOpening, TABLE_CALL_KINDS, type TableCallKind, type TableCallSettings, type TableOpener } from "@/lib/floor";
import { messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { kindOf, TYPE_CARDS } from "@/lib/flows";
import { bankIsEmpty, bankOnPage, byWay, checkOrdering, composeOrdering, DEFAULT_SETUP, EMPTY_BANK, MAX_DELIVERY_AREA, normalised, poundsText, sortCodeDisplay, type BankDetails, type OrderingSettings, type OrderingSetup, type ShopType } from "@/lib/ordering";
import { onTop, same } from "@/lib/own-changes";
import { allergensComeBackOn, shopTypeSwitchNeedsConfirm, shownOrderWays } from "@/lib/shop-capabilities";
import { useShop } from "@/lib/shop-context";
import Link from "next/link";
import { chosenPos, settingsRoute } from "@/lib/settings";
import { UnsavedBar } from "./leave-guard";
import { Button, buttonClass, Dialog, Switch, TextField } from "./ui";
import { getBookingsAhead, getBookingsNextDay } from "@/lib/bookings";
import { BookingsLeft } from "./booking-settings";
import { OpenSwitch } from "./open-switch";
import { usePaymentsStatus } from "./payments-view";
import { WayPaymentsFields } from "./way-payments";
import { featureState } from "@/lib/plans";
import { LockIcon, ProFeatureCard, usePlan } from "./pro-feature";

export type Flag = Exclude<keyof OrderingSettings, "deliveryFeePence" | "deliveryMinimumPence" | "deliveryAreaEn" | "deliveryAreaZh" | "payments">;

/**
 * How customers get their order: collection, table service and delivery by
 * the shop's own driver, each a switch of its own, on alone or together
 * (RK, 6 Dec 2026, DAN-143, in place of one of collection or table service,
 * DAN-89). Uber Direct is parked (DAN-89): Dan books no couriers. The till
 * switch is gone: New order is always there (DAN-91).
 */
export const ORDER_ROWS: { key: Flag; label: CopyKey; hint: CopyKey }[] = [
  { key: "collection", label: "serviceCollection", hint: "serviceCollectionHint" },
  { key: "table", label: "serviceTable", hint: "serviceTableHint" },
  { key: "delivery", label: "methodDelivery", hint: "methodDeliveryHint" },
];

/**
 * The kind of shop (DAN-143): a stall, an e-commerce shop, a takeaway, a cafe or a
 * restaurant. Each kind shows only the features that fit it. Changing the
 * kind in Settings asks first: the dashboard and the features shown change
 * with it, and the question says when allergens go back on (DAN-199). A cloud
 * from before the kind has none, so none is shown.
 */
function KindOfShop() {
  const { t } = useI18n();
  const shop = useShop();
  const ordering = shop.snapshot?.ordering;
  const [busy, setBusy] = useState(false);
  // The kind just picked, shown at once while it saves; back to the saved one if the save fails.
  const [picked, setPicked] = useState<ShopType | null>(null);
  // The kind waiting for confirmation. Cancel leaves the saved kind as it is.
  const [pending, setPending] = useState<ShopType | null>(null);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  if (!ordering || ordering.shopType === undefined) return null;
  const current = picked ?? kindOf(ordering.shopType, ordering.settings);
  const save = (type: ShopType) => {
    setPicked(type);
    setBusy(true);
    setMessage(null);
    void shop
      .setShopType(type)
      .then(() => setMessage({ text: t("shopTypeSaved"), failed: false }))
      .catch((error: unknown) => setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined), failed: true }))
      .finally(() => {
        setPicked(null);
        setBusy(false);
      });
  };
  const pick = (type: ShopType) => {
    if (type === current) return;
    if (shopTypeSwitchNeedsConfirm(current, type)) {
      setPending(type);
      return;
    }
    save(type);
  };
  return (
    <section aria-labelledby="ordering-type" className="@container section-card" data-testid="shop-type" data-type={current}>
      <h2 id="ordering-type" className="type-section">
        {t("shopTypeTitle")}
      </h2>
      <p className="mt-1 mb-4 type-hint text-ink-soft">{t("shopTypeHint")}</p>
      {/* Two side by side where the section has room for them, whatever the window and the reading size (DAN-190), each with one line, as in the setup (DAN-221). */}
      <div role="radiogroup" aria-labelledby="ordering-type" className="grid gap-3 @min-[28rem]:grid-cols-2">
        {TYPE_CARDS.map((option) => {
          const on = current === option.type;
          return (
            <label
              key={option.type}
              className={`flex cursor-pointer flex-col rounded-tile p-4 transition-[background-color,box-shadow] duration-150 choice-card ${on ? "bg-paper-raised ring-2 ring-ink" : "bg-tint-1 hover:bg-tint-2"} ${busy ? "opacity-60" : ""}`}
              data-testid={`shop-type-${option.type}`}
            >
              <span className="flex items-center gap-3 type-sub leading-tight">
                <input type="radio" name="shop-type" value={option.type} checked={on} disabled={busy} onChange={() => pick(option.type)} className="size-5 shrink-0" />
                {t(option.label)}
              </span>
              {/* Under the kind's name, past the radio. */}
              <span className="mt-1 block pl-8 type-hint text-ink-soft">{t(option.hint)}</span>
            </label>
          );
        })}
      </div>
      {message ? (
        <p className={`mt-2 ${message.failed ? "notice-bad" : "notice-ok"}`} role={message.failed ? "alert" : "status"} data-testid="shop-type-message">
          {message.text}
        </p>
      ) : null}
      <Dialog open={pending !== null} title={t("shopTypeChangeTitle")} onClose={() => setPending(null)}>
        <p className="text-ink-soft" data-testid="shop-type-change-body">
          {t("shopTypeChangeBody")}
        </p>
        {pending !== null && allergensComeBackOn(current, pending, shop.snapshot?.constraints ?? []) ? (
          <p className="mt-3" data-testid="shop-type-change-allergens">
            {t("shopTypeChangeAllergens")}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="accent"
            data-testid="shop-type-change-confirm"
            disabled={busy}
            onClick={() => {
              const next = pending;
              setPending(null);
              if (next) save(next);
            }}
          >
            {t("shopTypeChangeConfirm")}
          </Button>
          <Button variant="neutral" data-testid="shop-type-change-cancel" onClick={() => setPending(null)}>
            {t("cancel")}
          </Button>
        </div>
      </Dialog>
    </section>
  );
}

/** The delivery fee and the minimum order, as pounds typed in two fields. */
export function DeliveryFields({ fee, minimum, onFee, onMinimum }: { fee: string; minimum: string; onFee: (value: string) => void; onMinimum: (value: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField name="delivery-fee" label={t("deliveryFee")} inputMode="decimal" value={fee} hint={t("deliveryMoneyHint")} onChange={(event) => onFee(event.target.value)} />
      <TextField name="delivery-minimum" label={t("deliveryMinimum")} inputMode="decimal" value={minimum} onChange={(event) => onMinimum(event.target.value)} />
    </div>
  );
}

/** How far the shop delivers, in its own words: customers read them before they pay (DAN-211, text 33). One language alone will do. */
function DeliveryAreaFields({ en, zh, onEn, onZh }: { en: string; zh: string; onEn: (value: string) => void; onZh: (value: string) => void }) {
  const { t } = useI18n();
  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      <TextField name="delivery-area-en" label={t("deliveryAreaEn")} maxLength={MAX_DELIVERY_AREA} value={en} hint={t("deliveryAreaHint")} onChange={(event) => onEn(event.target.value)} />
      <TextField name="delivery-area-zh" label={t("deliveryAreaZh")} maxLength={MAX_DELIVERY_AREA} value={zh} hint={t("deliveryAreaOneHint")} onChange={(event) => onZh(event.target.value)} />
    </div>
  );
}

/** The shop's bank details, as four fields. */
export function BankFields({ bank, onChange }: { bank: BankDetails; onChange: (bank: BankDetails) => void }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField name="bank-name" label={t("bankName")} value={bank.accountName} autoComplete="off" onChange={(event) => onChange({ ...bank, accountName: event.target.value })} />
      <TextField name="bank-prefix" label={t("bankPrefix")} value={bank.referencePrefix} autoComplete="off" hint={t("bankPrefixHint")} onChange={(event) => onChange({ ...bank, referencePrefix: event.target.value })} />
      <TextField name="bank-sort-code" label={t("bankSortCode")} inputMode="numeric" value={bank.sortCode} autoComplete="off" placeholder="12-34-56" onChange={(event) => onChange({ ...bank, sortCode: event.target.value })} />
      <TextField name="bank-account" label={t("bankAccount")} inputMode="numeric" value={bank.accountNumber} autoComplete="off" placeholder="12345678" onChange={(event) => onChange({ ...bank, accountNumber: event.target.value })} />
    </div>
  );
}

/**
 * Whether customers see the estimated wait on their order's page (DAN-58):
 * about how long, and how many orders are ahead, learned from the orders
 * that became ready in the past 30 minutes (DAN-211, text 82). Saved at once, like open and closed, and off
 * until the owner turns it on. A cloud from before has no such switch, so
 * none is shown.
 */
function WaitSwitch() {
  const { t } = useI18n();
  const shop = useShop();
  const shown = shop.snapshot?.ordering.showWait;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  if (shown === undefined) return null;
  const flip = () => {
    setBusy(true);
    setFailed(null);
    void shop
      .setShowWait(!shown)
      .catch((error: unknown) => setFailed(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  return (
    <section aria-labelledby="ordering-wait" className="section-card" data-testid="wait-setting">
      <h2 id="ordering-wait" className="type-section">
        {t("waitTitle")}
      </h2>
      <div className="mt-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="type-sub">{t("waitShow")}</p>
          <p className="type-hint text-ink-soft">{t("waitShowHint")}</p>
        </div>
        <Switch
          on={shown}
          aria-label={t("waitShow")}
          busy={busy}
          data-testid="switch-show-wait"
          onClick={flip}
        />
      </div>
      {failed ? (
        <p className="mt-2 notice-bad" role="alert">
          {failed}
        </p>
      ) : null}
    </section>
  );
}

/**
 * Who opens a table (RK, 8 Dec 2026, DAN-130): the first guest to scan its
 * card (the rest of the party join), or staff on the floor plan, while the
 * guest's phone waits. Saved at once, like open and closed. Shown while table
 * service is on; a cloud from before has no such setting, so none is shown.
 */
function TableOpeningSwitch() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const tables = shop.snapshot?.ordering.settings.table ?? false;
  const [by, setBy] = useState<TableOpener | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!cloudUrl || !cloudToken || !tables) return;
    let cancelled = false;
    getTableOpening({ url: cloudUrl, token: cloudToken })
      .then((saved) => {
        if (!cancelled) setBy(saved);
      })
      .catch(() => {
        if (!cancelled) setBy(null);
      });
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken, tables]);
  if (!cloudUrl || !cloudToken || !tables || by === null) return null;
  const flip = () => {
    setBusy(true);
    setFailed(null);
    void setTableOpening({ url: cloudUrl, token: cloudToken }, by === "staff" ? "guest" : "staff")
      .then(setBy)
      .catch((error: unknown) => setFailed(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  return (
    <section aria-labelledby="ordering-table-opening" className="section-card" data-testid="table-opening" data-by={by}>
      <h2 id="ordering-table-opening" className="type-section">
        {t("tableOpeningTitle")}
      </h2>
      <div className="mt-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="type-sub">{t("tableOpeningStaff")}</p>
          <p className="type-hint text-ink-soft">{t("tableOpeningStaffHint")}</p>
        </div>
        <Switch on={by === "staff"} aria-label={t("tableOpeningStaff")} busy={busy} data-testid="switch-staff-open" onClick={flip} />
      </div>
      {failed ? (
        <p className="mt-2 notice-bad" role="alert">
          {failed}
        </p>
      ) : null}
    </section>
  );
}

/**
 * When a table that pays at the counter pays (RK, 23 Dec 2026, DAN-239): at
 * the end, so the board offers Accept on its order, or before the shop
 * starts, so it offers Mark paid. Saved at once. Shown while a table can
 * order and pay at the counter; a cloud from before has no such choice, so
 * none is shown.
 */
function TablePaySwitch() {
  const { t } = useI18n();
  const shop = useShop();
  const ordering = shop.snapshot?.ordering;
  const atEnd = ordering?.tablePaysAtEnd;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  if (!ordering || atEnd === undefined || !ordering.settings.table || !byWay(ordering.settings).table.inPerson) return null;
  const flip = () => {
    setBusy(true);
    setFailed(null);
    void shop
      .setTablePaysAtEnd(!atEnd)
      .catch((error: unknown) => setFailed(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  return (
    <section aria-labelledby="ordering-table-pay" className="section-card" data-testid="table-pay" data-at-end={atEnd}>
      <h2 id="ordering-table-pay" className="type-section">
        {t("tablePayTitle")}
      </h2>
      <div className="mt-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="type-sub">{t("tablePayEnd")}</p>
          <p className="type-hint text-ink-soft">{t("tablePayEndHint")}</p>
        </div>
        <Switch on={atEnd} aria-label={t("tablePayEnd")} busy={busy} data-testid="switch-table-pays-at-end" onClick={flip} />
      </div>
      {failed ? (
        <p className="mt-2 notice-bad" role="alert">
          {failed}
        </p>
      ) : null}
    </section>
  );
}

/**
 * Calls from tables (RK, 8 Dec 2026, DAN-132): on Dan Pro, guests at a table
 * call staff from their phone. On for every eat-in Pro shop; the owner turns
 * it off, or turns off what guests can ask for, one by one. Saved at once.
 * Shown while table service is on; on Basic it shows locked.
 */
function TableCallsSection() {
  const { t } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const tables = shop.snapshot?.ordering.settings.table ?? false;
  const state = featureState(usePlan(), "TABLE_CALLS");
  const [saved, setSaved] = useState<TableCallSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!cloudUrl || !cloudToken || !tables) return;
    let cancelled = false;
    getTableCalls({ url: cloudUrl, token: cloudToken })
      .then((next) => {
        if (!cancelled) setSaved(next);
      })
      .catch(() => {
        if (!cancelled) setSaved(null);
      });
    return () => {
      cancelled = true;
    };
  }, [cloudUrl, cloudToken, tables, state]);
  if (!cloudUrl || !cloudToken || !tables || saved === null) return null;
  const locked = state !== "open";
  const save = (on: boolean, kinds: TableCallKind[]) => {
    setBusy(true);
    setFailed(null);
    void setTableCalls({ url: cloudUrl, token: cloudToken }, on, kinds)
      .then(setSaved)
      .catch((error: unknown) => setFailed(messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined)))
      .finally(() => setBusy(false));
  };
  const flipKind = (kind: TableCallKind) =>
    save(
      saved.on,
      TABLE_CALL_KINDS.filter((each) => (each === kind ? !saved.kinds.includes(each) : saved.kinds.includes(each))),
    );
  return (
    <section aria-labelledby="ordering-table-calls" className="section-card" data-testid="table-calls" data-on={!locked && saved.on ? "true" : "false"} data-state={state}>
      <h2 id="ordering-table-calls" className="flex items-center gap-2 type-section">
        {locked ? <LockIcon className="text-ink-soft" /> : null}
        {t("tableCallsTitle")}
        {locked ? <span className="sr-only">{t("proLocked")}</span> : null}
      </h2>
      {locked ? (
        <p className="mt-2 type-hint text-ink-soft" data-testid="table-calls-locked">
          {t("tableCallsPro")}
        </p>
      ) : (
        <>
          <div className="mt-3 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="type-sub">{t("tableCallsOn")}</p>
              <p className="type-hint text-ink-soft">{t("tableCallsOnHint")}</p>
            </div>
            <Switch on={saved.on} aria-label={t("tableCallsOn")} busy={busy} data-testid="switch-table-calls" onClick={() => save(!saved.on, saved.kinds)} />
          </div>
          {saved.on ? (
            <div className="mt-5">
              <p className="type-label text-ink-soft">{t("tableCallsKinds")}</p>
              <ul className="-mb-3 divide-y divide-rule-faint">
                {TABLE_CALL_KINDS.map((kind) => (
                  <li key={kind} className="flex items-center justify-between gap-4 py-3">
                    <p className="type-sub">{t(CALL_WORDS[kind])}</p>
                    <Switch on={saved.kinds.includes(kind)} aria-label={t(CALL_WORDS[kind])} busy={busy} data-testid={`switch-call-${kind}`} onClick={() => flipKind(kind)} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
      {failed ? (
        <p className="mt-2 notice-bad" role="alert">
          {failed}
        </p>
      ) : null}
    </section>
  );
}

/** The shop's settings as this page's boxes hold them. */
const asTyped = (setup: OrderingSetup) => ({
  settings: setup.settings,
  fee: poundsText(setup.settings.deliveryFeePence),
  minimum: poundsText(setup.settings.deliveryMinimumPence),
  bank: setup.bank ? { ...setup.bank, sortCode: sortCodeDisplay(setup.bank.sortCode) } : EMPTY_BANK,
});

/**
 * The owner chooses how the shop takes orders and payment. While nothing is
 * changed here the page follows the shop's live settings, and Save puts only
 * what was changed here on top of them: a switch another device has just
 * moved stays where it is, and the bank details are sent only when they were
 * changed here (DAN-211, text 35).
 */
export function OrderingView() {
  const { t } = useI18n();
  const shop = useShop();
  const setup = shop.snapshot?.ordering ?? DEFAULT_SETUP;
  const kind = kindOf(setup.shopType, setup.settings);
  // The shop as this page last followed it: what differs from it was changed here.
  const [opened, setOpened] = useState(() => asTyped(setup));
  const [settings, setSettings] = useState<OrderingSettings>(setup.settings);
  const [fee, setFee] = useState(poundsText(setup.settings.deliveryFeePence));
  const [minimum, setMinimum] = useState(poundsText(setup.settings.deliveryMinimumPence));
  const [areaEn, setAreaEn] = useState(setup.settings.deliveryAreaEn ?? "");
  const [areaZh, setAreaZh] = useState(setup.settings.deliveryAreaZh ?? "");
  const [bank, setBank] = useState<BankDetails>(setup.bank ? { ...setup.bank, sortCode: sortCodeDisplay(setup.bank.sortCode) } : EMPTY_BANK);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // After a save the boxes take the shop as it now is.
  const [follow, setFollow] = useState(false);
  const live = asTyped(setup);
  const untouched = same(settings, opened.settings) && fee === opened.fee && minimum === opened.minimum && same(bank, opened.bank) && areaEn === (opened.settings.deliveryAreaEn ?? "") && areaZh === (opened.settings.deliveryAreaZh ?? "");
  if (!busy && (follow || (untouched && !same(live, opened)))) {
    setOpened(live);
    setSettings(live.settings);
    setFee(live.fee);
    setMinimum(live.minimum);
    setBank(live.bank);
    setAreaEn(live.settings.deliveryAreaEn ?? "");
    setAreaZh(live.settings.deliveryAreaZh ?? "");
    setFollow(false);
  }
  // Bookings still to come when table service is switched off (DAN-211, text 43).
  const [left, setLeft] = useState<{ day: string; count: number } | null>(null);
  const session = shop.persisted.session;

  // The shop-wide payment switches follow each way's own payments (DAN-63).
  const toggle = (key: Flag) => setSettings((current) => normalised({ ...current, payments: byWay(current), [key]: !current[key] }));
  const delivering = settings.delivery;
  const showBank = normalised(settings).bankTransfer || !bankIsEmpty(setup.bank);

  const save = () => {
    setMessage(null);
    setLeft(null);
    try {
      // An empty box for how far the shop delivers takes the words away; the cloud trims them (DAN-211, text 33).
      // Bank boxes that are not on the page are not checked, and change nothing (DAN-211, text 46).
      const { settings: typed, bank: bankNext } = composeOrdering({ ...settings, deliveryAreaEn: areaEn.trim(), deliveryAreaZh: areaZh.trim() }, fee, minimum, bankOnPage(showBank, bank, setup.bank), setup.uberReady);
      // Only what was changed here goes on top of the shop as it is now; the bank details go only when they were changed here.
      const next = normalised(onTop(normalised(setup.settings), normalised({ ...opened.settings, uberDirect: false }), typed));
      const bankChanged = showBank && !same(bank, opened.bank);
      checkOrdering(next, bankChanged ? bankNext : setup.bank, setup.uberReady);
      const tableOff = setup.settings.table && !next.table;
      setBusy(true);
      void shop
        .saveOrdering(next, bankChanged ? (bankNext ?? EMPTY_BANK) : undefined)
        .then(() => {
          setFollow(true);
          setMessage({ text: t("orderingSaved"), failed: false });
          if (!tableOff || !session?.cloudUrl || !session.cloudToken) return;
          const cloud = { url: session.cloudUrl, token: session.cloudToken };
          void Promise.all([getBookingsAhead(cloud), getBookingsNextDay(cloud)])
            .then(([count, day]) => {
              if (count > 0 && day) setLeft({ day, count });
            })
            .catch(() => undefined);
        })
        .catch((error: unknown) => setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t, error instanceof Error ? error.message : undefined), failed: true }))
        .finally(() => setBusy(false));
    } catch (error) {
      setMessage({ text: messageForError(isDanError(error) ? error.code : undefined, t), failed: true });
    }
  };

  // Card payments need Stripe connected (Integrations). Only the owner, signed in to the cloud, can ask.
  const payments = usePaymentsStatus();
  const stripeMissing = payments.status ? !payments.status.cardPayments : false;
  const pos = chosenPos(payments.status);

  const rows = (list: typeof ORDER_ROWS) =>
    list.map((row) => {
      return (
        <li key={row.key} className="flex items-center justify-between gap-4 py-3">
          <div className="min-w-0">
            <p className="type-sub">{t(row.label)}</p>
            <p className="type-hint text-ink-soft">{t(row.hint)}</p>
          </div>
          <Switch
            on={settings[row.key]}
            aria-label={t(row.label)}
            data-testid={`switch-${row.key}`}
            onClick={() => toggle(row.key)}
          />
        </li>
      );
    });

  return (
    <div className="max-w-list space-y-4">
      <p className="mb-6 text-ink-soft">{t("orderingLede")}</p>

      {/* The kind of shop (DAN-143): asked first, then saved, and the dashboard follows the new kind. */}
      <KindOfShop />

      {/* Open or closed: the same switch as under the shop's name (DAN-88). */}
      <div className="section-card">
        <OpenSwitch place="settings" />
      </div>

      {/* The estimated wait customers see (DAN-58): saved at once too. */}
      <WaitSwitch />

      {/* Who opens a table (DAN-130): saved at once too. */}
      <TableOpeningSwitch />

      {/* When a table that pays at the counter pays (DAN-239): saved at once too. */}
      <TablePaySwitch />

      {/* Calls from tables (DAN-132): Dan Pro, saved at once too. */}
      <TableCallsSection />

      <section aria-labelledby="ordering-methods" className="section-card">
        <h2 id="ordering-methods" className="type-section">
          {t("serviceTitle")}
        </h2>
        <p className="mt-1 type-hint text-ink-soft">{t("serviceLede")}</p>
        <ul className="mt-2 divide-y divide-rule-faint *:last:pb-0" data-testid="service-switches">
          {rows(ORDER_ROWS.filter((row) => shownOrderWays(kind, settings).includes(row.key as "collection" | "table" | "delivery")))}
        </ul>
        {delivering ? (
          <div className="mt-5">
            <DeliveryFields fee={fee} minimum={minimum} onFee={setFee} onMinimum={setMinimum} />
            <DeliveryAreaFields en={areaEn} zh={areaZh} onEn={setAreaEn} onZh={setAreaZh} />
          </div>
        ) : null}
      </section>

      <section aria-labelledby="ordering-payments" className="section-card">
        <h2 id="ordering-payments" className="type-section">
          {t("waysPayTitle")}
        </h2>
        <p className="mt-1 mb-2 type-hint text-ink-soft">{t("waysPayLede")}</p>
        <WayPaymentsFields
          idPrefix="ordering"
          settings={settings}
          cardReady={!stripeMissing}
          bankReady={!bankIsEmpty(bank)}
          tablePaysAtEnd={setup.tablePaysAtEnd ?? false}
          onChange={(payments) => setSettings((current) => normalised({ ...current, payments }))}
        />
        {/* Card is ticked somewhere but Stripe, or the shop's Square, is not connected: the way to connect it. */}
        {stripeMissing && normalised(settings).stripe ? (
          <Link href={`${settingsRoute("integrations")}/${pos}`} className={`${buttonClass("neutral")} mt-2`} data-testid="connect-stripe">
            {t(pos === "square" ? "orderingConnectSquare" : "orderingConnectStripe")}
            <ChevronRight className="size-4 shrink-0" aria-hidden />
          </Link>
        ) : null}
      </section>

      {showBank ? (
        <section aria-labelledby="ordering-bank" className="section-card" data-testid="bank-details">
          <h2 id="ordering-bank" className="type-section">
            {t("bankTitle")}
          </h2>
          <p className="mt-1 mb-4 type-hint text-ink-soft">{t("bankHint")}</p>
          <BankFields bank={bank} onChange={setBank} />
        </section>
      ) : null}

      {message ? (
        <p className={message.failed ? "notice-bad" : "notice-ok"} role={message.failed ? "alert" : "status"} data-testid="ordering-message">
          {message.text}
        </p>
      ) : null}
      {left ? <BookingsLeft count={left.count} day={left.day} one="bookingsAheadOne" many="bookingsAheadMany" /> : null}
      <Button variant="accent" className="mt-2" busy={busy} onClick={save}>
        {t("orderingSave")}
      </Button>
      {/* What waits for Save is said at the foot of the screen, with Save, as soon as it is changed (DAN-211, text 25). */}
      <UnsavedBar dirty={!untouched} busy={busy} onSave={save} />
      {/* Dan Pro (DAN-109): customers ordering ahead, for a time they choose. Coming soon. */}
      <ProFeatureCard feature="SCHEDULED_ORDERS" className="mt-6" />
    </div>
  );
}
