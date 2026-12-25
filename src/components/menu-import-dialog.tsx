"use client";

import { useState } from "react";
import { attachmentAllowed, attachmentType, MAX_ATTACHMENT_BYTES } from "@/lib/ai";
import { importCsv, importWithAi, MAX_CSV_BYTES, noteImportsChanged, type ImportFile } from "@/lib/menu-import";
import { cloudMessage, useI18n, type CopyKey } from "@/lib/i18n";
import { featureState } from "@/lib/plans";
import { useShop } from "@/lib/shop-context";
import { Button, Dialog, Toggle } from "./ui";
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
  const { t } = useI18n();
  const shop = useShop();
  const plan = usePlan();
  const pro = featureState(plan, "SHOP_ASSISTANT") === "open";
  const session = shop.persisted.session;
  const cloudUrl = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  const [source, setSource] = useState<Source>(pro ? "file" : "csv");
  const [files, setFiles] = useState<File[]>([]);
  const [link, setLink] = useState("");
  const [text, setText] = useState("");
  const [csv, setCsv] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const locked = SOURCES.find((entry) => entry.id === source)?.ai === true && !pro;

  const reset = () => {
    setFiles([]);
    setLink("");
    setText("");
    setCsv(null);
    setProblem(null);
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const pickFiles = (list: FileList | null) => {
    setProblem(null);
    const chosen = Array.from(list ?? []).slice(0, MAX_FILES);
    if (chosen.some((file) => !attachmentAllowed(attachmentType(file.type, file.name), file.name) || file.size > MAX_ATTACHMENT_BYTES)) {
      setFiles([]);
      setProblem(t("importFileWrong"));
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
    setBusy(true);
    try {
      if (source === "csv" && csv) {
        await importCsv(cloudUrl, token, await csv.text(), csv.name);
      } else if (source === "file") {
        await importWithAi(cloudUrl, token, { attachments: await Promise.all(files.map(readBase64)) });
      } else if (source === "link") {
        await importWithAi(cloudUrl, token, { link: link.trim() });
      } else {
        await importWithAi(cloudUrl, token, { text: text.trim() });
      }
      noteImportsChanged();
      reset();
      onSaved();
    } catch (error) {
      setProblem(cloudMessage(error, t));
    } finally {
      setBusy(false);
    }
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
            {t("importProOnly")}
          </p>
        ) : (
          <>
            {source === "file" ? (
              <label className="grid gap-1">
                <span className="type-label text-ink-soft">{t("importFileLabel")}</span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,application/pdf,text/plain,.jpg,.jpeg,.png,.webp,.pdf,.txt"
                  onChange={(event) => pickFiles(event.target.files)}
                  className="field py-2"
                  data-testid="menu-import-file"
                />
                <span className="type-hint text-ink-soft">{t("importFileHint")}</span>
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
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) => pickCsv(event.target.files)}
                  className="field py-2"
                  data-testid="menu-import-csv"
                />
                <span className="type-hint text-ink-soft">{t("importCsvHint")}</span>
              </label>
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
          <Button type="button" variant="neutral" disabled={busy} onClick={close}>
            {t("aiClose")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
