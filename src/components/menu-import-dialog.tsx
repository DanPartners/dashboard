"use client";

import { useState, useSyncExternalStore } from "react";
import { attachmentAllowed, attachmentType } from "@/lib/ai";
import { aiMockOn } from "@/lib/ai-mode";
import { DanError, isDanError } from "@/lib/errors";
import {
  clearReading,
  CSV_TYPE,
  forgetSent,
  idleReading,
  importCsv,
  importCsvFile,
  importWithAi,
  MAX_CSV_BYTES,
  MAX_FILE_BYTES,
  readingNow,
  sendMenuFile,
  sourceNames,
  startReading,
  subscribeReading,
  type ImportFile,
} from "@/lib/menu-import";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { shrinkPhoto } from "@/lib/photos";
import { featureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { Button, Dialog, Toggle } from "./ui";
import { MailDan } from "./mail-dan";
import { LockIcon, usePlan } from "./pro-feature";

type Source = "file" | "link" | "text" | "csv";

const SOURCES: { id: Source; name: CopyKey; ai: boolean }[] = [
  { id: "file", name: "importFromFile", ai: true },
  { id: "link", name: "importFromLink", ai: true },
  { id: "text", name: "importFromText", ai: true },
  { id: "csv", name: "importFromCsv", ai: false },
];

/** The cloud reads up to 4 files at once. */
const MAX_FILES = 4;

/** A photo above this is made smaller on the device before it is sent (DAN-211, text 40): a phone's photo is 4 to 8 MB. */
const SHRINK_ABOVE = 1_500_000;
/** The largest photo taken to be made smaller. */
const MAX_PHOTO_BYTES = 40_000_000;

const isHeic = (file: File) => /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
const isPhoto = (file: File) => /^image\/(jpeg|png|webp)$/.test(attachmentType(file.type, file.name));

/** What goes to the cloud for a chosen file: kept, so that "Try again" sends the same one and the cloud answers the same draft. */
const prepared = new WeakMap<File, Blob>();

async function prepare(file: File): Promise<{ blob: Blob; type: string }> {
  const type = attachmentType(file.type, file.name);
  if (!isPhoto(file) || file.size <= SHRINK_ABOVE) return { blob: file, type };
  const small = prepared.get(file) ?? (await shrinkPhoto(file));
  prepared.set(file, small);
  if (small.size > MAX_FILE_BYTES) throw new DanError("file_too_large", "That file is too large.");
  return { blob: small, type: "image/jpeg" };
}

/** A file put right and saved again under its name can no longer be read through the one chosen before (DAN-211, text 40). */
async function stillThere(file: File): Promise<boolean> {
  try {
    await file.slice(0, 1).arrayBuffer();
    return true;
  } catch {
    return false;
  }
}

const CSV_REASON: Record<string, CopyKey> = {
  columns: "importCsvColumns",
  chinese_unreadable: "importCsvChinese",
  row: "importCsvRow",
  number: "importCsvNumber",
  number_twice: "importCsvNumberTwice",
  no_name: "importCsvNoName",
  price: "importCsvPrice",
  allergen: "importCsvAllergen",
  includes: "importCsvIncludes",
  sold_out: "importCsvSoldOut",
  no_category: "importCsvNoCategory",
  too_long: "importCsvTooLong",
  set_itself: "importCsvSetItself",
  set_in_set: "importCsvSetInSet",
  empty: "importCsvEmpty",
};

/** The first lines of a CSV that the cloud refused, in the page's language (DAN-211, text 40). Null for a cloud that names no reason. */
export function csvRefusal(error: unknown, t: (key: CopyKey) => string): string | null {
  if (!isDanError(error) || error.code !== "bad_csv" || !error.details) return null;
  const say = (problem: Record<string, unknown>) => {
    const reason = typeof problem.reason === "string" ? problem.reason : "";
    const key = reason === "row" && !problem.line ? "importCsvUnread" : CSV_REASON[reason];
    if (!key) return null;
    return t(key).replace(/\{(\w+)\}/g, (_all, name: string) => String(problem[name] ?? ""));
  };
  const listed = Array.isArray(error.details.problems) ? (error.details.problems as Record<string, unknown>[]) : [];
  const words = (listed.length ? listed : [error.details]).slice(0, 3).flatMap((problem) => say(problem ?? {}) ?? []);
  return words.length ? [...new Set(words)].join(" ") : null;
}

/** Two dishes with every column, to start a menu file from (DAN-211, text 40). With a mark at its start, so Excel reads the Chinese. */
function exampleCsv(chinese: boolean): string {
  const head = chinese
    ? "編號,英文名稱,中文名稱,價錢,英文類別,中文類別,致敏物,描述,套餐,售罄"
    : "number,name_en,name_zh,price,category_en,category_zh,allergens,description_en,includes,sold_out";
  return `\ufeff${head}\r\n11,Spring rolls,春卷,3.20,Starters,小食,gluten,Two crisp rolls,,\r\n31,House special noodles,招牌麵,7.80,Noodles,麵,soya,,,\r\n`;
}

function readBase64(file: File): Promise<ImportFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      resolve({ filename: file.name, mediaType: attachmentType(file.type, file.name), data: value.slice(value.indexOf(",") + 1) });
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Menu, Import a menu (DAN-144): a photo or PDF, a web page, pasted text or a
 * CSV file becomes a draft, matched against the menu. Reading with AI is Dan
 * Pro and uses the owner's own key; a CSV works on every plan. Nothing
 * reaches the menu until the owner publishes the draft in the review.
 */
export function MenuImportDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t, locale } = useI18n();
  const shop = useShop();
  const plan = usePlan();
  const pro = featureState(plan, "SHOP_ASSISTANT") === "open";
  const session = shop.persisted.session;
  const cloudUrl = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  // The reading lives outside the window (DAN-211, text 85): closing it while Dan reads only puts it away.
  const reading = useSyncExternalStore(subscribeReading, readingNow, idleReading);
  const busy = reading.state === "reading";
  // What was put in comes back with a reading that is under way or failed, also after another page of the dashboard.
  const [kept] = useState(() => readingNow().input);
  const [source, setSource] = useState<Source>((kept?.source as Source | undefined) ?? (pro ? "file" : "csv"));
  const [files, setFiles] = useState<File[]>(kept?.files ?? []);
  const [link, setLink] = useState(kept?.link ?? "");
  const [text, setText] = useState(kept?.text ?? "");
  const [csv, setCsv] = useState<File | null>(kept?.csv ?? null);
  // How many files were chosen, when more than Dan reads at a time.
  const [chosenCount, setChosenCount] = useState(0);
  const [said, setSaid] = useState<string | null>(null);
  // The file boxes are made anew when the dialog is emptied, so the same file can be chosen again (DAN-211, text 40).
  const [round, setRound] = useState(0);
  const locked = SOURCES.find((entry) => entry.id === source)?.ai === true && !pro;

  /** Why the reading failed, in the page's language. */
  const failure = (error: unknown, from: string) => {
    const big = isDanError(error) && error.code === "file_too_large";
    return big ? t(from === "csv" ? "importCsvBig" : "importFileBig") : (csvRefusal(error, t) ?? cloudMessage(error, t));
  };
  const problem = said ?? (reading.state === "failed" ? failure(reading.error, reading.input?.source ?? source) : null);
  const setProblem = (words: string | null) => {
    setSaid(words);
    // A new choice or a new try: the last reading's end has been read.
    clearReading();
  };

  const reset = () => {
    setFiles([]);
    setLink("");
    setText("");
    setCsv(null);
    setChosenCount(0);
    setProblem(null);
    setRound((count) => count + 1);
  };

  const close = () => {
    // The browser has closed the window by now, whatever Dan is doing: it counts as closed every time, and is emptied only when Dan is not reading.
    if (!busy) reset();
    onClose();
  };

  const pickFiles = (list: FileList | null) => {
    setProblem(null);
    const chosen = Array.from(list ?? []).slice(0, MAX_FILES);
    setChosenCount(list?.length ?? 0);
    // A photo is made smaller before it is sent; a PDF or a text file goes as it is.
    const wrong = chosen.some(isHeic)
      ? "importHeic"
      : chosen.some((file) => !attachmentAllowed(attachmentType(file.type, file.name), file.name))
        ? "importFileWrong"
        : chosen.some((file) => file.size > (isPhoto(file) ? MAX_PHOTO_BYTES : MAX_FILE_BYTES))
          ? "importFileBig"
          : null;
    if (wrong) {
      setFiles([]);
      setProblem(t(wrong));
      return;
    }
    setFiles(chosen);
  };

  const pickCsv = (list: FileList | null) => {
    setProblem(null);
    const chosen = list?.[0] ?? null;
    if (chosen && chosen.size > MAX_CSV_BYTES) {
      setCsv(null);
      setProblem(t("importCsvBig"));
      return;
    }
    setCsv(chosen);
  };

  const ready =
    (source === "file" && files.length > 0) || (source === "link" && link.trim() !== "") || (source === "text" && text.trim() !== "") || (source === "csv" && csv != null);

  const submit = async () => {
    if (busy || locked) return;
    if (!ready) {
      setProblem(t("importNothing"));
      return;
    }
    setProblem(null);
    const chosen = source === "csv" && csv ? [csv] : source === "file" ? files : [];
    let going: Blob[] = [];
    const saved = await startReading({ source, link, text, files, csv }, async () => {
      try {
        if ((await Promise.all(chosen.map(stillThere))).includes(false)) throw new DanError("file_changed", "This file has changed. Choose it again.");
        if (source === "csv" && csv) {
          // The stand-in has no route for files.
          if (aiMockOn()) await importCsv(cloudUrl, token, await csv.text(), csv.name);
          else {
            going = [csv];
            await importCsvFile(cloudUrl, token, await sendMenuFile(cloudUrl, token, csv, CSV_TYPE), csv.name);
          }
        } else if (source === "file") {
          // The draft names every file it was made from (DAN-211, text 85).
          const sourceName = sourceNames(files);
          if (aiMockOn()) await importWithAi(cloudUrl, token, { attachments: await Promise.all(files.map(readBase64)), sourceName });
          else {
            // One after another, and each by itself: together they are more than a phone's line carries in one request.
            const ready = [];
            for (const file of files) ready.push(await prepare(file));
            going = ready.map((entry) => entry.blob);
            const fileIds = [];
            for (const entry of ready) fileIds.push(await sendMenuFile(cloudUrl, token, entry.blob, entry.type));
            await importWithAi(cloudUrl, token, { fileIds, sourceName });
          }
        } else if (source === "link") {
          await importWithAi(cloudUrl, token, { link: link.trim() });
        } else {
          await importWithAi(cloudUrl, token, { text: text.trim() });
        }
      } catch (error) {
        forgetSent(going, error);
        throw error;
      }
    });
    if (saved) {
      reset();
      onSaved();
    } else if (isDanError(readingNow().error) && (readingNow().error as DanError).code === "file_changed") {
      setFiles([]);
      setCsv(null);
      setChosenCount(0);
      setRound((count) => count + 1);
    }
  };

  const downloadExample = () => {
    const url = URL.createObjectURL(new Blob([exampleCsv(locale !== "en")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "dan-menu-example.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  // Emptied at every press, so choosing the same file again counts as a choice in every browser (DAN-211, text 40).
  const emptyBox = (event: React.MouseEvent<HTMLInputElement>) => {
    event.currentTarget.value = "";
    setFiles([]);
    setCsv(null);
    setChosenCount(0);
  };

  const ai = source !== "csv";
  return (
    <Dialog open={open} title={t("importTitle")} onClose={close}>
      <div className="grid gap-4" data-testid="menu-import">
        <p className="type-hint text-ink-soft">{t("importLede")}</p>
        <p className="type-hint text-ink-soft" data-testid="menu-import-own">
          {t("importOwnMenu")}
        </p>
        {/* Two by two on a phone, one row wider: every choice in sight. */}
        <div role="group" aria-label={t("importFrom")} className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="menu-import-sources">
          {SOURCES.map((entry) => (
            <Toggle
              key={entry.id}
              pressed={source === entry.id}
              className="whitespace-nowrap"
              onClick={() => {
                setSource(entry.id);
                setProblem(null);
              }}
              data-testid={`menu-import-source-${entry.id}`}
            >
              <span className="inline-flex items-center gap-1.5">
                {entry.ai && !pro ? <LockIcon className="text-ink-soft" /> : null}
                {t(entry.name)}
              </span>
            </Toggle>
          ))}
        </div>
        {locked ? (
          <p className="notice type-hint" data-testid="menu-import-pro">
            <LockIcon className="mr-1.5 align-[-2px] text-ink-soft" />
            <MailDan words={t("importProOnly")} subject="Dan Pro" />
          </p>
        ) : (
          <>
            {source === "file" ? (
              <label className="grid gap-1">
                <span className="type-label text-ink-soft">{t("importFileLabel")}</span>
                <input
                  key={round}
                  type="file"
                  multiple
                  onClick={emptyBox}
                  accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,.jpg,.jpeg,.png,.webp,.pdf,.txt"
                  onChange={(event) => pickFiles(event.target.files)}
                  className="field py-2"
                  data-testid="menu-import-file"
                />
                <span className="type-hint text-ink-soft">{t("importFileHint")}</span>
                {chosenCount > MAX_FILES ? (
                  <span className="type-hint text-accent-ink" role="status" data-testid="menu-import-first">
                    {t("importFilesFirst").replaceAll("{read}", String(MAX_FILES)).replaceAll("{count}", String(chosenCount))}
                  </span>
                ) : null}
              </label>
            ) : null}
            {source === "link" ? (
              <label className="grid gap-1">
                <span className="type-label text-ink-soft">{t("importLinkLabel")}</span>
                <input
                  type="url"
                  inputMode="url"
                  placeholder="https://"
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  className="field"
                  data-testid="menu-import-link"
                />
                <span className="type-hint text-ink-soft">{t("importLinkHint")}</span>
              </label>
            ) : null}
            {source === "text" ? (
              <label className="grid gap-1">
                <span className="type-label text-ink-soft">{t("importTextLabel")}</span>
                <textarea
                  rows={8}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  className="field min-h-40 py-2 font-zh"
                  data-testid="menu-import-text"
                />
              </label>
            ) : null}
            {source === "csv" ? (
              <label className="grid gap-1">
                <span className="type-label text-ink-soft">{t("importCsvLabel")}</span>
                <input
                  key={round}
                  type="file"
                  accept=".csv,text/csv"
                  onClick={emptyBox}
                  onChange={(event) => pickCsv(event.target.files)}
                  className="field py-2"
                  data-testid="menu-import-csv"
                />
                <span className="type-hint text-ink-soft">{t("importCsvHint")}</span>
              </label>
            ) : null}
            {source === "csv" ? (
              <p>
                <button type="button" className="min-h-control type-hint underline" onClick={downloadExample} data-testid="menu-import-example">
                  {t("importExample")}
                </button>
              </p>
            ) : null}
            {ai ? <p className="type-hint text-ink-soft">{t("importAiNote")}</p> : null}
          </>
        )}
        {problem ? (
          <p className="type-hint text-accent-ink" role="alert" data-testid="menu-import-problem">
            {problem}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <Button type="button" busy={busy} busyWords={t(ai ? "importReading" : "importMaking")} disabled={locked} onClick={() => void submit()} data-testid="menu-import-go">
            {t(ai ? "importRead" : "importMakeDraft")}
          </Button>
          <Button type="button" variant="neutral" onClick={close}>
            {t("aiClose")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
