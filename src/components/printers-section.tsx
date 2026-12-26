"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useFormProblem } from "@/lib/form-problem";
import { lostCall } from "@/lib/ask-again";
import { cloudMessage, useI18n } from "@/lib/i18n";
import {
  blankPrinter,
  CHECK_EVERY_MS,
  draftOf,
  getPrinters,
  getPrinting,
  MAX_COPIES,
  MAX_NAME,
  newPrinterLink,
  onPrinting,
  printerAddress,
  printerProblem,
  removePrinter,
  savePrinter,
  STATE_WORDS,
  testPrinter,
  type Paper,
  type Printer,
  type PrinterDraft,
  type PrinterStatus,
  type Printing,
  type TicketLanguage,
} from "@/lib/printers";
import { untaken } from "@/lib/kitchen";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import { Roll } from "@/stageshow/kit/motion/Roll";
import { CouldNotLoad } from "./could-not-load";
import { Button, Dialog, Hint, Label, Pill, Segment, Segmented, Switch, TextField, Toggle } from "./ui";

/**
 * Settings, Printers (RK, 6 Dec 2026, DAN-129): the shop's Star CloudPRNT
 * printers. Each one's state as the cloud last heard, a test print, and the
 * form: its name, paper, what it prints, its words, copies, the cash drawer,
 * on or off, and its private address to put in the printer. Owner only:
 * a demo's visitor is told it is the owner's (the cloud refuses anyway).
 */
export function PrintersSettings() {
  const { t, locale } = useI18n();
  const shop = useShop();
  const session = shop.persisted.session;
  const cloudUrl = session?.cloudUrl ?? null;
  const cloudToken = session?.cloudToken ?? null;
  const [printers, setPrinters] = useState<Printer[] | null>(null);
  const [printing, setPrinting] = useState<Printing | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The list's first call was lost (DAN-211, text 72): asked again by itself.
  const [lost, setLost] = useState<object | null>(null);
  const asking = useAskAgain(lost);
  // `opened` tells one opening of the form from the next: saving a new printer keeps the form open, to show its address.
  const [editing, setEditing] = useState<{ opened: number; draft: PrinterDraft; whole: boolean; link: string | null } | null>(null);
  const [tested, setTested] = useState<string | null>(null);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const loadStatus = useCallback(async () => {
    if (!cloudUrl || !cloudToken) return;
    try {
      setPrinting(await getPrinting(cloudUrl, cloudToken));
    } catch {
      // The list still stands; the next check tries again.
    }
  }, [cloudUrl, cloudToken]);

  useEffect(() => {
    if (!cloudUrl || !cloudToken) return;
    let cancelled = false;
    getPrinters(cloudUrl, cloudToken)
      .then((list) => {
        if (cancelled) return;
        setPrinters(list);
        setLost(null);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setError(cloudMessage(caught, tRef.current));
        setLost(lostCall(caught) ? {} : null);
      });
    const tick = () => {
      if (!cancelled) void loadStatus();
    };
    tick();
    const stop = onPrinting(tick);
    const timer = window.setInterval(tick, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      stop();
      window.clearInterval(timer);
    };
  }, [cloudUrl, cloudToken, loadStatus, asking.turn]);

  if (!cloudUrl || !cloudToken) {
    return (
      <div className="max-w-read" data-testid="printers-settings">
        <p className="text-ink-soft">{t("printersNeedCloud")}</p>
      </div>
    );
  }
  if (!printers) {
    return (
      <div className="max-w-read" data-testid="printers-settings">
        {error && lost ? (
          <CouldNotLoad message={error} again={asking.again} testId="printers-error" />
        ) : error ? (
          <p className="notice-bad type-hint" role="alert" data-testid="printers-error">
            {error}
          </p>
        ) : (
          <p className="text-ink-soft">{t("printersChecking")}</p>
        )}
      </div>
    );
  }

  const statusOf = (id: string) => printing?.printers.find((status) => status.printerId === id) ?? null;
  // A part of the menu that prints nowhere (DAN-211, text 37). A printer that is switched off counts for nothing.
  const nobody = untaken(printers.filter((printer) => printer.enabled), shop.snapshot?.categories ?? [], shop.snapshot?.items ?? []);
  const open = (printer: Printer | null) => {
    setTested(null);
    const opened = (editing?.opened ?? 0) + 1;
    setEditing(printer ? { opened, draft: draftOf(printer), whole: printer.categories.length === 0, link: printer.link } : { opened, draft: blankPrinter(), whole: true, link: null });
  };
  const saved = (printer: Printer) => {
    setPrinters((current) => {
      const list = current ?? [];
      return list.some((entry) => entry.id === printer.id) ? list.map((entry) => (entry.id === printer.id ? printer : entry)) : [...list, printer];
    });
    void loadStatus();
  };
  const test = async (printer: Printer) => {
    setError(null);
    try {
      await testPrinter(cloudUrl, cloudToken, printer.id);
      setTested(printer.id);
      void loadStatus();
    } catch (caught) {
      setError(cloudMessage(caught, t));
    }
  };

  return (
    <div className="max-w-read space-y-4" data-testid="printers-settings">
      <p className="max-w-form text-ink-soft">{t("printersLede")}</p>
      {error ? (
        <p className="notice-bad type-hint" role="alert" data-testid="printers-error">
          {error}
        </p>
      ) : null}
      {printers.length === 0 ? (
        <p className="card px-6 py-10 text-center text-ink-soft" data-testid="printers-none">
          {t("printersNone")}
        </p>
      ) : (
        <ul className="list-card">
          {printers.map((printer) => (
            <PrinterRow
              key={printer.id}
              printer={printer}
              status={statusOf(printer.id)}
              tested={tested === printer.id}
              onEdit={() => open(printer)}
              onTest={() => void test(printer)}
            />
          ))}
        </ul>
      )}
      {nobody.length > 0 ? (
        <p className="notice type-hint" data-testid="printers-untaken">
          {t("printersNonePrints").replace("{names}", nobody.map((category) => (locale === "zh-Hant" ? category.nameZh || category.nameEn : category.nameEn || category.nameZh)).join(locale === "zh-Hant" ? "、" : ", "))}
        </p>
      ) : null}
      <Button type="button" variant="neutral" onClick={() => open(null)} data-testid="printer-add">
        {t("printersAdd")}
      </Button>
      {editing ? (
        <PrinterEditor
          key={editing.opened}
          cloudUrl={cloudUrl}
          cloudToken={cloudToken}
          start={editing}
          onSaved={saved}
          onRemoved={(id) => {
            setPrinters((current) => (current ?? []).filter((entry) => entry.id !== id));
            setEditing(null);
            void loadStatus();
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function PrinterRow({ printer, status, tested, onEdit, onTest }: { printer: Printer; status: PrinterStatus | null; tested: boolean; onEdit: () => void; onTest: () => void }) {
  const { t, locale } = useI18n();
  const categories = useShop().snapshot?.categories ?? [];
  const state = status?.state ?? "not_connected";
  const takes =
    printer.categories.length === 0
      ? t("printerWholeShort")
      : printer.categories
          .map((id) => categories.find((category) => category.id === id))
          .filter((category) => category !== undefined)
          .map((category) => (locale === "zh-Hant" ? category.nameZh || category.nameEn : category.nameEn || category.nameZh))
          .join(", ");
  const words: Record<TicketLanguage, string> = { both: t("printerBoth"), english: t("printerEnglish"), chinese: t("printerChinese") };
  const details = [printer.paper === "mm58" ? "58\u00a0mm" : "80\u00a0mm", takes, words[printer.language]];
  if (printer.copies > 1) details.push(t("printerCopiesShort").replace("{n}", String(printer.copies)));
  if (printer.drawer) details.push(t("printerDrawerShort"));
  const bad = printer.enabled && ["offline", "paper_out", "cover_open", "paper_jam", "error"].includes(state);
  return (
    <li className="flex flex-wrap items-center gap-3 py-3" data-testid="printer-row" data-printer={printer.id} data-state={state}>
      {/* Its name and state keep 10rem: the two buttons go beneath them, together, where a page has less (DAN-190). */}
      <span className="min-w-0 grow basis-40">
        <span className="flex flex-wrap items-baseline gap-2">
          <span className="type-sub leading-tight" data-testid="printer-name">
            {printer.name}
          </span>
          {printer.enabled ? (
            <Pill tone={bad ? "accent" : state === "online" ? "ok" : "quiet"} data-testid="printer-state">
              <Roll variant="fade">{t(STATE_WORDS[state])}</Roll>
            </Pill>
          ) : (
            <Pill data-testid="printer-state">{t("printerOffShort")}</Pill>
          )}
          {status && status.waiting > 0 ? <span className="type-hint text-ink-soft">{t("printerWaiting").replace("{n}", String(status.waiting))}</span> : null}
        </span>
        <span className="block type-hint text-ink-soft">{details.join(" · ")}</span>
        {tested ? (
          <span className="block type-hint" role="status" data-testid="printer-test-sent">
            {/* A test on a printer that has never asked Dan for anything prints nowhere (DAN-211, text 38). */}
            {t(state === "not_connected" ? "printerTestNotConnected" : "printerTestSent")}
          </span>
        ) : null}
      </span>
      <span className="flex gap-3">
        <Button type="button" variant="neutral" onClick={onTest} data-testid="printer-test">
          {t("printerTest")}
        </Button>
        <Button type="button" variant="neutral" onClick={onEdit} data-testid="printer-edit">
          {t("printerEdit")}
        </Button>
      </span>
    </li>
  );
}

function PrinterEditor({
  cloudUrl,
  cloudToken,
  start,
  onSaved,
  onRemoved,
  onClose,
}: {
  cloudUrl: string;
  cloudToken: string;
  start: { draft: PrinterDraft; whole: boolean; link: string | null };
  onSaved: (printer: Printer) => void;
  onRemoved: (id: string) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const categories = useShop().snapshot?.categories ?? [];
  const [draft, setDraft] = useState(start.draft);
  const [whole, setWhole] = useState(start.whole);
  const [link, setLink] = useState(start.link);
  const [busy, setBusy] = useState(false);
  const trouble = useFormProblem();
  const [note, setNote] = useState<string | null>(null);
  const change = (patch: Partial<PrinterDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setNote(null);
  };
  const name = (en: string, zh: string) => (locale === "zh-Hant" ? zh || en : en || zh);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    trouble.clear();
    setNote(null);
    try {
      await work();
    } catch (caught) {
      trouble.say(cloudMessage(caught, t));
    } finally {
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const problem = printerProblem(draft, whole);
    if (problem) {
      trouble.say(t(problem), problem === "printerNameNeeded" ? "printer-name" : null);
      return;
    }
    await run(async () => {
      const printer = await savePrinter(cloudUrl, cloudToken, { ...draft, categories: whole ? [] : draft.categories });
      setDraft(draftOf(printer));
      setLink(printer.link);
      setNote(t("printerSaved"));
      onSaved(printer);
    });
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(printerAddress(cloudUrl, link));
      setNote(t("printerCopied"));
    } catch {
      setNote(t("printerCopyFailed"));
    }
  }

  const id = draft.id;
  return (
    <Dialog open title={id ? draft.name || t("printerEdit") : t("printersAdd")} onClose={onClose}>
      <form className="space-y-stack" onSubmit={(event) => void save(event)} data-testid="printer-form">
        <TextField
          label={t("printerName")}
          name="printer-name"
          value={draft.name}
          error={trouble.at("printer-name")}
          errorTestId="printer-error"
          maxLength={MAX_NAME}
          placeholder={t("printerNameHint")}
          onChange={(event) => change({ name: event.target.value })}
          data-testid="printer-name-field"
        />
        <div>
          <Label>{t("printerPaper")}</Label>
          <Segmented label={t("printerPaper")} className="mt-2">
            {(["mm80", "mm58"] as Paper[]).map((paper) => (
              <Segment key={paper} pressed={draft.paper === paper} onClick={() => change({ paper })} data-testid="printer-paper" data-paper={paper}>
                {paper === "mm58" ? "58\u00a0mm" : "80\u00a0mm"}
              </Segment>
            ))}
          </Segmented>
        </div>
        <div>
          <Label>{t("printerTakes")}</Label>
          <Segmented label={t("printerTakes")} className="mt-2">
            <Segment pressed={whole} onClick={() => setWhole(true)} data-testid="printer-whole">
              {t("printerWhole")}
            </Segment>
            <Segment pressed={!whole} onClick={() => setWhole(false)} data-testid="printer-chosen">
              {t("printerChosen")}
            </Segment>
          </Segmented>
          <Hint className="mt-2">{t(whole ? "printerWholeHint" : "printerChosenHint")}</Hint>
          {whole ? null : (
            <div className="mt-2 flex flex-wrap gap-2" data-testid="printer-categories">
              {categories.map((category) => {
                const chosen = draft.categories.includes(category.id);
                return (
                  <Toggle
                    key={category.id}
                    pressed={chosen}
                    onClick={() => change({ categories: chosen ? draft.categories.filter((entry) => entry !== category.id) : [...draft.categories, category.id] })}
                    data-testid="printer-category"
                    data-category={category.id}
                  >
                    {name(category.nameEn, category.nameZh)}
                  </Toggle>
                );
              })}
            </div>
          )}
        </div>
        <div>
          <Label>{t("printerLanguage")}</Label>
          <Segmented label={t("printerLanguage")} className="mt-2">
            {(["both", "english", "chinese"] as TicketLanguage[]).map((language) => (
              <Segment key={language} pressed={draft.language === language} onClick={() => change({ language })} data-testid="printer-language" data-language={language}>
                {t(language === "both" ? "printerBoth" : language === "english" ? "printerEnglish" : "printerChinese")}
              </Segment>
            ))}
          </Segmented>
        </div>
        <div>
          <Label>{t("printerCopies")}</Label>
          <Segmented label={t("printerCopies")} className="mt-2">
            {Array.from({ length: MAX_COPIES }, (_, index) => index + 1).map((copies) => (
              <Segment key={copies} pressed={draft.copies === copies} onClick={() => change({ copies })} data-testid="printer-copies" data-copies={copies}>
                {copies}
              </Segment>
            ))}
          </Segmented>
        </div>
        <div className="flex items-start gap-3">
          <span className="min-w-0 flex-1">
            <span id="printer-drawer-label" className="block font-medium">
              {t("printerDrawer")}
            </span>
            <Hint>{t("printerDrawerHint")}</Hint>
          </span>
          <Switch on={draft.drawer} aria-labelledby="printer-drawer-label" onClick={() => change({ drawer: !draft.drawer })} data-testid="printer-drawer" />
        </div>
        <div className="flex items-start gap-3">
          <span className="min-w-0 flex-1">
            <span id="printer-enabled-label" className="block font-medium">
              {t("printerEnabled")}
            </span>
            <Hint>{t("printerEnabledHint")}</Hint>
          </span>
          <Switch on={draft.enabled} aria-labelledby="printer-enabled-label" onClick={() => change({ enabled: !draft.enabled })} data-testid="printer-enabled" />
        </div>
        {trouble.rest ? (
          <p className="notice-bad type-hint" role="alert" data-testid="printer-error">
            {trouble.rest}
          </p>
        ) : null}
        {note ? (
          <p className="type-hint" role="status" data-testid="printer-note">
            {note}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" busy={busy} busyWords={t("printerSaving")} data-testid="printer-save">
            {t("printerSave")}
          </Button>
          {id ? (
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(t("printerRemoveConfirm").replace("{name}", draft.name))) return;
                void run(async () => {
                  await removePrinter(cloudUrl, cloudToken, id);
                  onRemoved(id);
                });
              }}
              data-testid="printer-remove"
            >
              {t("printerRemove")}
            </Button>
          ) : null}
        </div>
      </form>
      {id && link ? (
        <section aria-labelledby="printer-link-title" className="mt-6 space-y-2 tile p-4 sm:p-5" data-testid="printer-link">
          <h3 id="printer-link-title" className="type-sub">
            {t("printerLink")}
          </h3>
          <code className="block break-all" data-testid="printer-address">
            {printerAddress(cloudUrl, link)}
          </code>
          <Hint>{t("printerLinkHint")}</Hint>
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="neutral" disabled={busy} onClick={() => void copy()} data-testid="printer-copy">
              {t("printerCopy")}
            </Button>
            <Button
              type="button"
              variant="neutral"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(t("printerNewLinkConfirm"))) return;
                void run(async () => {
                  const printer = await newPrinterLink(cloudUrl, cloudToken, id);
                  setLink(printer.link);
                  onSaved(printer);
                });
              }}
              data-testid="printer-new-link"
            >
              {t("printerNewLink")}
            </Button>
          </div>
        </section>
      ) : null}
    </Dialog>
  );
}
