"use client";

import { useCallback, useEffect, useState } from "react";
import { isDanError } from "@/lib/errors";
import { useI18n } from "@/lib/i18n";
import { useIsOwner, useShop } from "@/lib/shop-context";
import { stationGloss, stationName } from "@/lib/stations";
import type { Paper, Printer, PrinterInput } from "@/lib/types";
import { Button, Dialog, IconButton, TextField, Toggle } from "./ui";

const BLANK: PrinterInput = { name: "", host: "", port: 9100, paper: "MM80", stations: [], copies: 1, enabled: true };

/**
 * The shop's receipt printers. The owner adds and changes them; anyone can
 * send a test print. They live on the shop's machine, which does the printing.
 */
export function PrintersSection() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const isOwner = useIsOwner();
  const [printers, setPrinters] = useState<Printer[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<PrinterInput | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const onServer = shop.onServer;

  const stations = shop.snapshot?.stations ?? [];

  const load = useCallback(() => {
    void onServer((client) => client.getPrinters())
      .then((list) => {
        setPrinters(list);
        setProblem(null);
      })
      .catch((error: unknown) => {
        const code = isDanError(error) ? error.code : undefined;
        setProblem(code === "printers_shop_only" ? t("printersShopOnly") : code === "printers_demo" ? t("printersDemo") : error instanceof Error ? error.message : t("errGeneric"));
      });
  }, [onServer, t]);

  // The list again when the server in use changes (a printer is the shop's).
  const inUse = shop.servers.inUse;
  useEffect(() => {
    load();
  }, [load, inUse]);

  const status = (id: string) => shop.servers.printers.find((printer) => printer.printerId === id);

  return (
    <section aria-labelledby="printers-title" className="no-print mt-section max-w-list" data-testid="printers">
      <h2 id="printers-title" className="type-section">
        {t("printersTitle")}
      </h2>
      <p className="mt-1 mb-4 text-ink-soft">{t("printersLede")}</p>
      {problem ? (
        <p className="notice" data-testid="printers-problem">
          {problem}
        </p>
      ) : printers === null ? null : (
        <>
          {printers.length === 0 ? <p className="text-ink-soft">{t("printersNone")}</p> : null}
          <ul className="divide-y divide-rule border-y border-rule">
            {printers.map((printer) => {
              const now = status(printer.id);
              const failing = Boolean(now?.failing);
              return (
                <li key={printer.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid="printer-row">
                  <div className="min-w-0 flex-1">
                    <p className="type-sub">
                      {printer.name}
                      <span className={`ml-3 type-hint ${!printer.enabled ? "text-ink-soft" : failing ? "text-bad" : "text-ok"}`} data-testid="printer-state">
                        {!printer.enabled ? t("printersOff") : failing ? `${t("printersFailing")}${now?.waiting ? ` · ${now.waiting} ${t("printersWaiting")}` : ""}` : t("printersOk")}
                      </span>
                    </p>
                    <p className="type-hint text-ink-soft">
                      {printer.host}:{printer.port} · {printer.paper === "MM58" ? "58 mm" : "80 mm"} ·{" "}
                      {printer.stations.length === 0 ? t("printersWhole") : printer.stations.map((station) => stationName(stations, station, locale)).join(", ")}
                      {printer.copies > 1 ? ` · ${printer.copies} ${t("printersCopies").toLowerCase()}` : ""}
                    </p>
                    {/* Its stations have all gone: it prints nothing, and never falls back to whole orders. */}
                    {printer.stations.length > 0 && !printer.stations.some((station) => stations.some((known) => known.id === station)) ? (
                      <p className="type-hint text-bad" role="alert" data-testid="printer-no-stations">
                        {t("printersStationsGone")}
                      </p>
                    ) : null}
                    {failing && now?.lastError ? <p className="type-hint text-bad">{now.lastError}</p> : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="line"
                      onClick={() =>
                        void onServer((client) => client.testPrint(printer.id))
                          .then(() => setNotice(t("printersTestSent")))
                          .catch((error: unknown) => setNotice(error instanceof Error ? error.message : t("errGeneric")))
                      }
                    >
                      {t("printersTest")}
                    </Button>
                    {isOwner ? (
                      <Button variant="ghost" onClick={() => setEditing({ ...printer })} data-testid="printer-edit">
                        {t("printersEditButton")}
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {notice ? (
            <p className="mt-3 type-hint" role="status" data-testid="printers-notice">
              {notice}
            </p>
          ) : null}
          {isOwner ? (
            <Button variant="accent" className="mt-4" onClick={() => setEditing({ ...BLANK })}>
              {t("printersAdd")}
            </Button>
          ) : (
            <p className="mt-3 type-hint text-ink-soft">{t("printersOwnerOnly")}</p>
          )}
        </>
      )}
      {editing ? (
        <PrinterForm
          start={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </section>
  );
}

function PrinterForm({ start, onClose, onDone }: { start: PrinterInput; onClose: () => void; onDone: () => void }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const known = shop.snapshot?.stations ?? [];
  // Stations that have gone are dropped as the form opens (the server refuses them), and the owner is told.
  const gone = start.stations.filter((station) => !known.some((entry) => entry.id === station));
  const [form, setForm] = useState<PrinterInput>({ ...start, stations: start.stations.filter((station) => !gone.includes(station)) });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<PrinterInput>) => setForm((current) => ({ ...current, ...patch }));
  const stations = shop.snapshot?.stations ?? [];
  const whole = form.stations.length === 0;
  const toggle = (station: string) =>
    set({
      stations: form.stations.includes(station)
        ? form.stations.filter((s) => s !== station)
        : stations.map((known) => known.id).filter((id) => id === station || form.stations.includes(id)),
    });

  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    void work()
      .then(onDone)
      .catch((caught: unknown) => {
        setError(caught instanceof Error ? caught.message : t("errGeneric"));
        setBusy(false);
      });
  };

  return (
    <Dialog open title={start.id ? t("printersEdit") : t("printersAdd")} onClose={onClose}>
      <form
        className="space-y-stack"
        data-testid="printer-form"
        onSubmit={(event) => {
          event.preventDefault();
          run(() => shop.onServer((client) => client.savePrinter({ ...form, port: Number(form.port) || 9100 })));
        }}
      >
        <TextField name="printer-name" label={t("printersName")} hint={t("printersNameHint")} value={form.name} onChange={(event) => set({ name: event.target.value })} />
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <TextField name="printer-host" label={t("printersAddress")} hint={t("printersAddressHint")} inputMode="url" autoComplete="off" value={form.host} onChange={(event) => set({ host: event.target.value })} />
          <TextField name="printer-port" label={t("printersPort")} inputMode="numeric" value={String(form.port ?? 9100)} onChange={(event) => set({ port: Number(event.target.value.replace(/\D/g, "")) || undefined })} />
        </div>
        <fieldset>
          <legend className="type-label text-ink-soft">{t("printersPaper")}</legend>
          <div className="mt-2 flex gap-2">
            {(["MM80", "MM58"] as Paper[]).map((paper) => (
              <Toggle key={paper} pressed={form.paper === paper} onClick={() => set({ paper })}>
                {paper === "MM80" ? "80 mm" : "58 mm"}
              </Toggle>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="type-label text-ink-soft">{t("kitchenStations")}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            <Toggle pressed={whole} onClick={() => set({ stations: [] })}>
              {t("printersWhole")}
            </Toggle>
            {stations.map((station) => (
              <Toggle key={station.id} pressed={form.stations.includes(station.id)} onClick={() => toggle(station.id)}>
                {stationName(stations, station.id, locale)} <span className="font-zh text-sm opacity-80">{stationGloss(stations, station.id, locale)}</span>
              </Toggle>
            ))}
          </div>
          <p className="mt-1 type-hint text-ink-soft">{t("printersWholeHint")}</p>
          {gone.length > 0 ? (
            <p className="mt-1 type-hint text-bad" role="alert" data-testid="printer-stations-gone">
              {t("printersStationsChoose")}
            </p>
          ) : null}
        </fieldset>
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2">
            <span className="type-label text-ink-soft">{t("printersCopies")}</span>
            <IconButton label="−" className="font-display" onClick={() => set({ copies: Math.max(1, form.copies - 1) })}>
              −
            </IconButton>
            <span className="w-6 text-center font-display" data-testid="printer-copies">
              {form.copies}
            </span>
            <IconButton label="+" className="font-display" onClick={() => set({ copies: Math.min(5, form.copies + 1) })}>
              +
            </IconButton>
          </div>
          <label className="flex min-h-control items-center gap-2">
            <input type="checkbox" checked={form.enabled} onChange={(event) => set({ enabled: event.target.checked })} />
            {t("printersOn")}
          </label>
        </div>
        {error ? (
          <p role="alert" className="type-hint text-accent-ink">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {start.id ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (window.confirm(t("printersRemoveConfirm"))) run(() => shop.onServer((client) => client.removePrinter(start.id!)));
              }}
            >
              {t("printersRemove")}
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button type="submit" variant="accent" disabled={busy}>
            {t("printersSave")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
