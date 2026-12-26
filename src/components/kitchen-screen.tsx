"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fulfilmentLabel, orderLabel, primaryName, secondaryName } from "@/lib/format";
import { cloudMessage, useI18n } from "@/lib/i18n";
import {
  CHECK_EVERY_MS,
  getKitchenGone,
  getKitchenTickets,
  goneKey,
  isLate,
  lineMade,
  kitchenDone,
  kitchenRecall,
  minutesWaiting,
  newTickets,
  onKitchen,
  otherStations,
  pickedStations,
  ticketKey,
  untaken,
  type KitchenGone,
  type KitchenStation,
  type KitchenTicket,
} from "@/lib/kitchen";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { queueSound } from "@/lib/sound-queue";
import { writePersisted } from "@/lib/storage";
import { lineDetails } from "@/lib/ticket";
import { useKitchen } from "@/lib/use-kitchen";
import { LineAllergens, LineDetails, SetParts } from "./line-details";
import { NewOrderSoundNotice, NewOrderSoundToggle, useSoundSetting } from "./new-order-sound";
import { Button, OtherName, PageTitle, Pill, Toggle } from "./ui";

/**
 * The kitchen screen (RK, 8 Dec 2026, DAN-133), on Dan Pro: a tablet picks
 * the stations it shows (kept on the tablet), and sees each order the shop
 * has accepted with only those stations' items, oldest first. A ticket that
 * has waited longer than the owner's delay is red and says Late. Done takes a
 * station's part off its screen; once every station is done, the cloud moves
 * the order to Ready. Recall brings back the station's last Done, within 10
 * minutes. A new ticket plays the 叮, with the same mute as the Orders page.
 */
export function KitchenScreen() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const live = Boolean(cloudUrl && cloudToken);
  const kitchen = useKitchen();
  const locked = shop.persisted.focus?.position === "stations";
  const picked = shop.persisted.screenStations;
  const shown = useMemo(() => (kitchen ? pickedStations(picked, kitchen.stations) : []), [kitchen, picked]);
  const shownIds = shown.map((station) => station.id).join(",");
  const on = Boolean(kitchen?.on);
  const orders = shop.snapshot?.orders;
  const sound = useSoundSetting();
  const [tickets, setTickets] = useState<KitchenTicket[] | null>(null);
  // What left these stations before they were done with it (DAN-211, text 37): the cloud keeps each for 10 minutes, so a screen that was offline is told when it is back.
  const [gone, setGone] = useState<KitchenGone[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  // Answers can cross on a slow line: only the latest one counts.
  const asked = useRef(0);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(async () => {
    if (!cloudUrl || !cloudToken || !on) return;
    const ask = ++asked.current;
    const ids = shownIds ? shownIds.split(",") : [];
    try {
      const cloud = { url: cloudUrl, token: cloudToken };
      // The tickets stand without the second answer: the next check asks again.
      const [next, left] = await Promise.all([getKitchenTickets(cloud, ids), getKitchenGone(cloud, ids).catch(() => null)]);
      if (ask !== asked.current) return;
      setTickets(next);
      if (left) setGone(left);
      setError(null);
    } catch (caught) {
      if (ask === asked.current) setError(cloudMessage(caught, tRef.current));
    }
  }, [cloudUrl, cloudToken, on, shownIds]);

  // Whenever an order changes (the live channel brings each one), and when the stations do.
  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      if (!cancelled) void load();
    };
    tick();
    return () => {
      cancelled = true;
    };
  }, [load, orders]);
  // And every half minute, in case the channel missed one.
  useEffect(() => {
    if (!on) return;
    const tick = () => void load();
    const stop = onKitchen(tick);
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      stop();
      window.clearInterval(timer);
    };
  }, [on, load]);
  // A ticket turns late by itself.
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // A ticket new on the screen since the stations were picked plays the 叮, once per device, unless this
  // device muted it: an accepted order, one moved back by hand, or one whose items changed. Not a recall,
  // which the screen asked for (the same ticket, already played).
  const heard = useRef<{ stations: string; keys: Set<string> } | null>(null);
  useEffect(() => {
    if (tickets === null) return;
    const keys = new Set(tickets.map(ticketKey));
    if (heard.current === null || heard.current.stations !== shownIds) {
      heard.current = { stations: shownIds, keys };
      return;
    }
    for (const ticket of newTickets(heard.current.keys, tickets)) {
      if (!sound.muted) queueSound(`kitchen:${ticketKey(ticket)}:${ticket.since}:${ticket.changed ? "changed" : "new"}`);
    }
    heard.current = { stations: shownIds, keys };
  }, [tickets, shownIds, sound.muted]);

  // A cancelled order, or one with nothing left to make here, plays the 叮 once too: the cook is to stop (DAN-211, text 37).
  useEffect(() => {
    if (sound.muted) return;
    for (const entry of gone) queueSound(`kitchen-gone:${goneKey(entry)}`);
  }, [gone, sound.muted]);

  const pick = (station: KitchenStation) => {
    const next = picked.includes(station.id) ? picked.filter((id) => id !== station.id) : [...picked, station.id];
    // Only stations the shop still has.
    writePersisted({ screenStations: next.filter((id) => kitchen?.stations.some((entry) => entry.id === id)) });
  };

  const done = async (ticket: KitchenTicket) => {
    if (!cloudUrl || !cloudToken) return;
    setBusy(ticketKey(ticket));
    setError(null);
    setNote(null);
    try {
      await kitchenDone({ url: cloudUrl, token: cloudToken }, ticket.orderId, ticket.stationId);
      // Off this screen at once; the cloud's answer follows.
      setTickets((current) => (current ?? []).filter((entry) => ticketKey(entry) !== ticketKey(ticket)));
      void load();
    } catch (caught) {
      setError(cloudMessage(caught, t));
      void load();
    } finally {
      setBusy(null);
    }
  };

  const recall = async (station: KitchenStation) => {
    if (!cloudUrl || !cloudToken) return;
    setBusy(`recall:${station.id}`);
    setError(null);
    setNote(null);
    try {
      const number = await kitchenRecall({ url: cloudUrl, token: cloudToken }, station.id);
      setNote(t("kitchenRecalled").replace("{number}", orderLabel(number)).replace("{station}", station.name));
      void load();
    } catch (caught) {
      setError(cloudMessage(caught, t));
    } finally {
      setBusy(null);
    }
  };

  const title = locked ? null : <PageTitle title={t("navKitchen")} gloss={t("navKitchenZh")} className="mb-4" />;
  const plain = (testId: string, text: string, link = false) => (
    <section data-testid="kitchen-page">
      {title}
      <p className="max-w-form text-ink-soft" data-testid={testId}>
        {text}
        {link ? (
          <>
            {" "}
            <Link href={settingsRoute("kitchen")} className="underline underline-offset-4" data-testid="kitchen-settings-link">
              {t("kitchenSetUp")}
            </Link>
          </>
        ) : null}
      </p>
    </section>
  );
  if (!live) return plain("kitchen-need-cloud", t("kitchenNeedCloud"));
  if (!kitchen) return plain("kitchen-checking", t("kitchenChecking"));
  if (kitchen.stations.length === 0) return plain("kitchen-no-stations", t("kitchenNoStations"), true);
  if (!kitchen.on) return plain("kitchen-locked", t("kitchenPro"));

  const several = shown.length > 1;
  // A category is often added long after the stations (DAN-211, text 37).
  const nobody = untaken(kitchen.stations, shop.snapshot?.categories ?? [], shop.snapshot?.items ?? []);
  const nameOf = (id: string) => kitchen.stations.find((station) => station.id === id)?.name ?? "";
  return (
    <section data-testid="kitchen-page">
      {title}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="mr-1 type-label text-ink-soft" id="kitchen-stations-label">
          {t("kitchenShows")}
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby="kitchen-stations-label" data-testid="kitchen-picker">
          {kitchen.stations.map((station) => (
            <Toggle key={station.id} pressed={picked.includes(station.id)} onClick={() => pick(station)} data-testid="kitchen-pick" data-station={station.id}>
              {station.name}
            </Toggle>
          ))}
        </div>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {shown.map((station) => (
            <Button
              key={station.id}
              type="button"
              variant="neutral"
              disabled={busy !== null}
              onClick={() => void recall(station)}
              data-testid="kitchen-recall"
              data-station={station.id}
            >
              {several ? t("kitchenRecallAt").replace("{station}", station.name) : t("kitchenRecall")}
            </Button>
          ))}
          <NewOrderSoundToggle sound={sound} />
        </span>
      </div>
      <NewOrderSoundNotice sound={sound} />
      {error ? (
        <p className="mb-4 notice-bad type-hint" role="alert" data-testid="kitchen-error">
          {error}
        </p>
      ) : null}
      {note ? (
        <p className="mb-4 type-hint" role="status" data-testid="kitchen-note">
          {note}
        </p>
      ) : null}
      {gone.length > 0 ? (
        <ul className="mb-4 space-y-2" role="alert" data-testid="kitchen-gone">
          {gone.map((entry) => (
            <li key={goneKey(entry)} className="notice-bad text-lg font-semibold" data-testid="kitchen-gone-line" data-why={entry.why} data-order-id={entry.orderId}>
              {t(entry.why === "cancelled" ? "kitchenGoneCancelled" : "kitchenGoneNothingLeft").replace("{number}", orderLabel(entry.number))}
              {several ? <span className="ml-2 type-label font-normal">{nameOf(entry.stationId)}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {nobody.length > 0 ? (
        <p className="mb-4 type-hint text-ink-soft" data-testid="kitchen-untaken">
          {t("kitchenNoStationMakes").replace("{names}", nobody.map((category) => primaryName(category.nameEn, category.nameZh, locale)).join(locale === "zh-Hant" ? "、" : ", "))}
        </p>
      ) : null}
      {shown.length === 0 ? (
        <p className="card px-6 py-12 text-center text-ink-soft" data-testid="kitchen-pick-first">
          {t("kitchenPickFirst")}
        </p>
      ) : tickets === null ? (
        <p className="text-ink-soft" data-testid="kitchen-loading">
          {t("kitchenChecking")}
        </p>
      ) : tickets.length === 0 ? (
        <p className="card px-6 py-12 text-center text-ink-soft" data-testid="kitchen-empty">
          {t("kitchenEmpty")}
        </p>
      ) : (
        // As many side by side as the page has room for, each at least 14rem: the menu and the reading size take some of it (DAN-190).
        <div className="@container">
          <div className="grid gap-4 @min-[28rem]:grid-cols-2 @min-[44rem]:grid-cols-3 @min-[76rem]:grid-cols-4" data-testid="kitchen-tickets">
            {tickets.map((ticket) => (
              <TicketCard
                key={ticketKey(ticket)}
                ticket={ticket}
                station={several ? nameOf(ticket.stationId) : null}
                late={isLate(ticket, kitchen.delayMinutes, clock)}
                minutes={minutesWaiting(ticket, clock)}
                busy={busy === ticketKey(ticket)}
                onDone={() => void done(ticket)}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function TicketCard({
  ticket,
  station,
  late,
  minutes,
  busy,
  onDone,
}: {
  ticket: KitchenTicket;
  /** The station's name, when the screen shows more than one. */
  station: string | null;
  late: boolean;
  minutes: number;
  busy: boolean;
  onDone: () => void;
}) {
  const { t, locale } = useI18n();
  const others = otherStations(ticket);
  return (
    <article
      className={`flex flex-col rounded-panel p-card transition-[background-color,box-shadow] duration-300 ${late ? "bg-accent-soft ring-2 ring-accent" : "bg-paper-raised shadow-card"}`}
      data-testid="kitchen-ticket"
      data-order-id={ticket.orderId}
      data-station={ticket.stationId}
      data-late={late ? "true" : "false"}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="type-number" data-testid="kitchen-number">
          {orderLabel(ticket.number)}
        </h2>
        <p className={`shrink-0 tabular-nums ${late ? "font-semibold text-accent-deep" : "type-hint text-ink-soft"}`} data-testid="kitchen-minutes">
          {t("kitchenMinutes").replace("{n}", String(minutes))}
        </p>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {late ? (
          // Red, as the ticket: the shared Pill's own colours would win over a class added to it.
          <span className="inline-flex items-center whitespace-nowrap rounded-small bg-accent px-2.5 py-0.5 text-sm leading-5 font-medium text-on-accent" data-testid="kitchen-late">
            {t("kitchenLate")}
          </span>
        ) : null}
        {/* Only what the cook can see: the dishes here, the note and the table each say so where they stand (DAN-211, text 37). */}
        {ticket.dishesChanged ? <Pill data-testid="kitchen-changed">{t("changedMark")}</Pill> : null}
        {station ? (
          <span className="type-label text-ink-soft" data-testid="kitchen-ticket-station">
            {station}
          </span>
        ) : null}
      </div>
      <p className="mt-2 type-label text-ink-soft">
        {t(ticket.source === "online" ? "sourceOnline" : ticket.source === "phone" ? "sourcePhone" : "sourceCounter")} · {fulfilmentLabel(ticket, t)}
        {ticket.tableChanged ? (
          <Pill className="ml-2" data-testid="kitchen-table-changed">
            {t("changedMark")}
          </Pill>
        ) : null}
      </p>
      {/* On every station's ticket, as any of them may hand the order over (DAN-296). */}
      {ticket.ageCheck ? (
        <p className="mt-2">
          <Pill tone="strong" wrap data-testid="kitchen-age">
            {t("ageCheck")}
          </Pill>
        </p>
      ) : null}
      <ul className="mt-3 space-y-2" data-testid="kitchen-lines">
        {ticket.lines.map((line, index) => (
          <li key={`${line.number}-${index}`} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 text-lg leading-snug" data-testid="kitchen-line">
            <span className="font-display tabular-nums" data-testid="kitchen-qty">
              {line.qty}×
            </span>
            <span className="min-w-0">
              <span className={`font-display tabular-nums ${late ? "text-accent-deep" : "text-accent-ink"}`}>{line.number}</span> {primaryName(line.nameEn, line.nameZh, locale)}
              {line.added > 0 ? (
                <Pill tone="strong" className="ml-2 align-middle" data-testid="kitchen-line-new">
                  {t("kitchenNew")}
                </Pill>
              ) : lineMade(line) ? (
                <span className="ml-2 inline-flex align-middle text-ink-soft" data-testid="kitchen-line-made">
                  <Check className="size-5" aria-hidden />
                  <span className="sr-only">{t("kitchenLineMade")}</span>
                </span>
              ) : null}
              <OtherName className="text-base text-ink-soft">{secondaryName(line.nameEn, line.nameZh, locale)}</OtherName>
              <SetParts parts={line.components} className="text-base text-ink-soft" />
              <LineDetails details={lineDetails(line)} className="text-base text-ink-soft" />
              <LineAllergens line={line} className="text-base text-ink-soft" />
            </span>
          </li>
        ))}
      </ul>
      {ticket.notes || ticket.noteChanged ? (
        <p className="mt-2 font-medium italic">
          {ticket.notes}
          {/* A new note can be about an allergy. */}
          {ticket.noteChanged ? (
            <Pill className={`not-italic ${ticket.notes ? "ml-2" : ""}`} data-testid="kitchen-note-changed">
              {t("changedMark")}
            </Pill>
          ) : null}
        </p>
      ) : null}
      {others.length > 0 ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 type-hint text-ink-soft" data-testid="kitchen-others">
          <span>{t("kitchenAlso")}</span>
          {others.map((part) => (
            // Green with a tick once that station is done, as on the board's tickets.
            <Pill key={part.stationId} tone={part.done ? "ok" : "quiet"} data-testid="kitchen-other" data-done={part.done ? "true" : "false"}>
              {part.done ? <Check className="mr-1 size-3.5" aria-hidden /> : null}
              {part.name}
              {part.done ? <span className="sr-only"> {t("kitchenStationDone")}</span> : null}
            </Pill>
          ))}
        </p>
      ) : null}
      {/* At the ticket's foot, however short the ticket: the Dones of a row are level. */}
      <div className="mt-auto pt-4">
        <Button type="button" size="lg" className="w-full" busy={busy} onClick={onDone} data-testid="kitchen-done">
          {busy ? t("kitchenDoing") : t("kitchenDone")}
        </Button>
      </div>
    </article>
  );
}
