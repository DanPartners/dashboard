"use client";

import { Check, MessageCircle, Paperclip, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
  attachmentAllowed,
  attachmentType,
  cancelAiChange,
  chatButtonShown,
  confirmAiChange,
  IMPORT_TOOL,
  MAX_ATTACHMENT_BYTES,
  needsSetup,
  onAiSettings,
  probeAi,
  readAiSettings,
  streamChat,
  type AiAction,
  type AiAttachment,
  type AiMode,
  type AiSettings,
  actionWords,
} from "@/lib/ai";
import { DanError } from "@/lib/errors";
import { FEATURES } from "@/lib/features";
import { CREATE_ORDER_ROUTE } from "@/lib/focus";
import { useSurface } from "@/lib/surface";
import { unanswered } from "@/lib/graphql-client";
import { messageForError, useI18n, type CopyKey } from "@/lib/i18n";
import { featureState } from "@/lib/plans";
import { settingsRoute } from "@/lib/settings";
import { useShop } from "@/lib/shop-context";
import { useAskAgain } from "@/lib/use-ask-again";
import { isVisitor } from "@/lib/visitor";
import { usePlan } from "./pro-feature";
import { Button, buttonClass, IconButton, Pill } from "./ui";

type Turn = {
  id: string;
  role: "owner" | "assistant";
  text: string;
  actions: AiAction[];
};

/** Where a change the chat holds has got to. Not in the list yet: waiting. */
type ChangeView = {
  /** `unsure`: the answer to Confirm was lost. `busy`: the cloud is still making it. `made`: Cancel came after it was made (DAN-211, text 90). */
  state: "waiting" | "working" | "unsure" | "busy" | "done" | "made" | "failed" | "cancelled" | "expired" | "closed";
  /** What the cloud answered, or why it could not be done: kept as the answer, the words' key or the code, so the card follows the language. */
  note: { action: AiAction } | { key: CopyKey } | { code: string } | null;
  /** When the cloud first said that the change is still being made. */
  busySince?: number;
};

/** How long a change may be "still being made" before the card says to look at the Menu page. */
const BUSY_TOO_LONG_MS = 60_000;

/**
 * Whether this sign-in should show the assistant. Hidden for a demo's
 * visitor, and hidden when the Dan cloud does not know `aiSettings` yet.
 */
export function useAiMode(): "pending" | AiMode {
  const shop = useShop();
  const session = shop.persisted.session;
  const visitor = isVisitor(session);
  const url = session?.serverUrl ?? "";
  const token = session?.token ?? "";
  const [mode, setMode] = useState<"pending" | AiMode>("pending");
  // The question was lost (DAN-211, text 72): not known yet, so no button, and asked again.
  const [lost, setLost] = useState<object | null>(null);
  const asking = useAskAgain(lost);
  useEffect(() => {
    if (!FEATURES.aiAssistant || visitor || !url || !token) return;
    let current = true;
    probeAi(url, token)
      .then((next) => {
        if (!current) return;
        if (next === "unknown") return setLost({});
        setLost(null);
        setMode(next);
      })
      .catch(() => {
        if (current) setMode("off");
      });
    return () => {
      current = false;
    };
  }, [visitor, url, token, asking.turn]);
  if (!FEATURES.aiAssistant || visitor || !url || !token) return "off";
  return mode;
}

/** The chat button on every dashboard page, on Dan Pro with the shop's own key saved (DAN-164), and the panel it opens. */
export function AiAssistant() {
  const mode = useAiMode();
  const shop = useShop();
  const session = shop.persisted.session;
  if (mode !== "live" && mode !== "mock") return null;
  if (!session?.serverUrl || !session.token) return null;
  return <AiChat cloudUrl={session.serverUrl} token={session.token} />;
}

/** A JPEG, PNG or WebP photo, a PDF or a text file: what the Dan cloud reads (DAN-140). */
function fileAllowed(file: File): boolean {
  return attachmentAllowed(attachmentType(file.type, file.name), file.name);
}

function readAttachment(file: File): Promise<AiAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new DanError("bad_response", "unreadable"));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      const data = value.slice(value.indexOf(",") + 1);
      resolve({ filename: file.name, mediaType: attachmentType(file.type, file.name), data });
    };
    reader.readAsDataURL(file);
  });
}

function AiChat({ cloudUrl, token }: { cloudUrl: string; token: string }) {
  const { t, locale } = useI18n();
  const plan = usePlan();
  const pathname = usePathname();
  const titleId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const sendAfterAttach = useRef(false);
  const stopRef = useRef<(() => void) | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // Open only on the page it was opened on, so a link inside the panel closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileNote, setFileNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [needKey, setNeedKey] = useState(false);
  const [changes, setChanges] = useState<Record<string, ChangeView>>({});
  const turnCount = useRef(0);
  const pro = featureState(plan, "SHOP_ASSISTANT") === "open";
  const till = pathname === CREATE_ORDER_ROUTE;
  const ordersHome = pathname === "/shop/orders";

  useEffect(() => () => stopRef.current?.(), []);

  // On Dan Pro, whether the shop's own key is saved decides the button (RK, 17 Dec 2026, DAN-164).
  // Read once; a read that failed is tried again on the next page. Basic asks nothing.
  const known = settings !== null;
  useEffect(() => {
    if (!pro || known) return;
    let current = true;
    readAiSettings(cloudUrl, token)
      .then((next) => {
        if (!current) return;
        setSettings(next);
        setNeedKey(!next.configured);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [pro, known, cloudUrl, token, pathname]);

  // Saved or removed in Settings, AI assistant: the button shows or goes at once.
  useEffect(
    () =>
      onAiSettings((next) => {
        setSettings(next);
        setNeedKey(!next.configured);
      }),
    [],
  );

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [turns, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenOn(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const takeFile = (next: File | null) => {
    setFileNote(null);
    if (!next) {
      setFile(null);
      return;
    }
    if (!fileAllowed(next)) {
      setFile(null);
      setFileNote(t("aiChatFileWrong"));
      return;
    }
    if (next.size > MAX_ATTACHMENT_BYTES) {
      setFile(null);
      setFileNote(t("aiChatFileBig"));
      return;
    }
    setFile(next);
    if (sendAfterAttach.current) {
      sendAfterAttach.current = false;
      void send(t("aiSuggestImport"), next);
    }
  };

  const send = async (text: string, attached: File | null = file) => {
    const message = text.trim();
    if (busy || (!message && !attached)) return;
    setFileNote(null);
    let attachments: AiAttachment[] = [];
    if (attached) {
      try {
        attachments = [await readAttachment(attached)];
      } catch {
        setFileNote(t("aiChatFileWrong"));
        return;
      }
    }
    const ownerId = `owner-${turnCount.current}`;
    const assistantId = `assistant-${turnCount.current}`;
    turnCount.current += 1;
    const shown = message || attached?.name || "";
    setTurns((current) => [
      ...current,
      { id: ownerId, role: "owner", text: shown, actions: [] },
      { id: assistantId, role: "assistant", text: "", actions: [], },
    ]);
    setDraft("");
    setFile(null);
    setBusy(true);
    stopRef.current?.();
    stopRef.current = streamChat(
      cloudUrl,
      token,
      { conversationId, message: message || t("aiSuggestImport"), attachments, locale },
      {
        onDelta(delta) {
          setTurns((current) => current.map((turn) => (turn.id === assistantId ? { ...turn, text: turn.text + delta } : turn)));
        },
        onActions(actions) {
          setTurns((current) => current.map((turn) => (turn.id === assistantId ? { ...turn, actions: [...turn.actions, ...actions] } : turn)));
        },
        onDone(id) {
          if (id) setConversationId(id);
          setBusy(false);
          stopRef.current = null;
        },
        onError(error) {
          setBusy(false);
          stopRef.current = null;
          if (needsSetup(error.code)) {
            setNeedKey(true);
            setTurns((current) => current.filter((turn) => turn.id !== assistantId && turn.id !== ownerId));
            return;
          }
          setTurns((current) =>
            current.map((turn) => (turn.id === assistantId && !turn.text ? { ...turn, text: messageForError(error.code, t, error.message === error.code ? undefined : error.message) } : turn)),
          );
        },
      },
    );
  };

  // A held change runs only when the owner taps Confirm (RK, 7 Dec 2026).
  const decide = async (id: string, confirm: boolean) => {
    const before = changes[id];
    if (before?.state === "working") return;
    const settle = (view: ChangeView) => setChanges((current) => ({ ...current, [id]: view }));
    settle({ state: "working", note: null });
    try {
      if (confirm) {
        // Asked again after a lost answer, the cloud says what happened the first time, and never makes the change twice (DAN-211, text 90).
        const done = await confirmAiChange(cloudUrl, token, id);
        settle({ state: done.ok ? "done" : "failed", note: { action: done } });
      } else {
        await cancelAiChange(cloudUrl, token, id);
        settle({ state: "cancelled", note: { key: "aiChangeCancelled" } });
      }
    } catch (error) {
      const code = error instanceof DanError ? error.code : "invalid";
      // No answer: it may have been made. The card says so, and Confirm asks again.
      if (unanswered(error)) settle({ state: "unsure", note: null });
      else if (code === "AI_CHANGE_EXPIRED") settle({ state: "expired", note: { key: "aiChangeExpired" } });
      // Closed only ever means that nothing was changed.
      else if (code === "AI_CHANGE_CLOSED") settle({ state: "cancelled", note: { key: "aiChangeCancelled" } });
      else if (code === "AI_CHANGE_DONE") settle({ state: "made", note: { key: "aiChangeAlreadyMade" } });
      else if (code === "AI_CHANGE_BUSY") {
        const at = new Date().getTime();
        const busySince = before?.busySince ?? at;
        settle({ state: "busy", busySince, note: { key: at - busySince >= BUSY_TOO_LONG_MS ? "aiChangeBusyLong" : "aiChangeBusy" } });
      } else settle({ state: "waiting", note: { code } });
    }
  };

  const suggest = (kind: "today" | "sold" | "import") => {
    const text = t(kind === "today" ? "aiSuggestToday" : kind === "sold" ? "aiSuggestSoldOut" : "aiSuggestImport");
    if (kind === "import" && !file) {
      sendAfterAttach.current = true;
      fileRef.current?.click();
      return;
    }
    void send(text);
  };

  const configured = settings?.configured === true && !needKey;
  // No Pro, no button and no panel. A key removed while the panel is open leaves the panel to say so.
  if (!pro || (!open && !chatButtonShown(pro, settings))) return null;
  const bottom = till
    ? "bottom-[var(--float-bottom)] md:bottom-40"
    : "bottom-[var(--float-bottom)] md:bottom-6";
  const right = ordersHome ? "right-[4.75rem] md:right-6" : "right-3 md:right-6";

  return (
    <>
      {open ? null : (
        <button
          type="button"
          className={`no-print fixed z-30 grid size-14 cursor-pointer place-items-center rounded-full bg-ink text-paper shadow-float transition-[background-color,transform] duration-150 hover:bg-accent hover:text-on-accent active:scale-[0.94] ${bottom} ${right}`}
          onClick={() => setOpenOn(pathname)}
          aria-expanded={false}
          aria-controls="ai-panel"
          data-float
          data-testid="ai-open"
        >
          <MessageCircle className="size-6" aria-hidden />
          <span className="sr-only">{t("aiChatOpen")}</span>
        </button>
      )}
      {open ? (
        <Panel labelledBy={titleId} className="no-print grows fixed inset-0 z-40 flex flex-col overflow-hidden bg-paper-raised text-ink shadow-float md:inset-y-3 md:right-3 md:left-auto md:w-[24rem] md:rounded-panel">
          <header className="flex shrink-0 items-center justify-between gap-3 px-5 pt-4 pb-2">
            <h2 id={titleId} className="flex items-baseline gap-2 type-section">
              {t("aiChatTitle")}
              <span className="font-zh text-sm text-ink-soft">{t("aiChatGloss")}</span>
            </h2>
            <IconButton label={t("aiClose")} onClick={() => setOpenOn(null)} data-testid="ai-close">
              <X className="size-5" aria-hidden />
            </IconButton>
          </header>
          {!configured ? (
            <Gate
              testId="ai-nokey"
              title={t("aiNoKeyTitle")}
              body={t("aiNoKeyBody")}
              href={settingsRoute("ai")}
              action={t("aiNoKeyAction")}
              linkTestId="ai-settings-link"
            />
          ) : (
            <>
              <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-3" data-testid="ai-transcript">
                {turns.length === 0 ? <p className="type-hint text-ink-soft">{t("aiChatHint")}</p> : null}
                {turns.map((turn) => (
                  <div key={turn.id} className={turn.role === "owner" ? "ml-8 rounded-tile bg-tint-2 px-4 py-2.5" : "mr-6"}>
                    {turn.text ? <p className="whitespace-pre-wrap">{turn.text}</p> : busy && turn.role === "assistant" ? <p className="text-ink-soft">{t("aiChatSending")}</p> : null}
                    {turn.actions.length > 0 ? (
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {turn.actions.map((action, index) => {
                          const pendingId = action.pendingId;
                          if (pendingId) {
                            return (
                              <li key={pendingId} className="w-full">
                                <ChangeCard action={action} view={changes[pendingId]} onDecide={(confirm) => void decide(pendingId, confirm)} />
                              </li>
                            );
                          }
                          // A saved menu draft links to its review on the Menu page.
                          const toMenu = action.tool === IMPORT_TOOL && action.ok;
                          const chip = (
                            <Pill
                              tone={action.ok ? "ok" : "quiet"}
                              wrap
                              className="text-left"
                              data-testid="ai-action"
                              data-tool={action.tool}
                              data-ok={action.ok ? "true" : "false"}
                            >
                              {actionWords(action, locale, (code, fallback) => messageForError(code, t, fallback))}
                            </Pill>
                          );
                          return <li key={`${action.tool}-${index}`}>{toMenu ? <Link href="/shop/menu">{chip}</Link> : chip}</li>;
                        })}
                      </ul>
                    ) : null}
                  </div>
                ))}
                {turns.length === 0 ? (
                  <div className="flex flex-col items-start gap-2">
                    <Suggest testId="ai-suggest-today" onClick={() => suggest("today")}>
                      {t("aiSuggestToday")}
                    </Suggest>
                    <Suggest testId="ai-suggest-sold-out" onClick={() => suggest("sold")}>
                      {t("aiSuggestSoldOut")}
                    </Suggest>
                    <Suggest testId="ai-suggest-import" onClick={() => suggest("import")}>
                      {t("aiSuggestImport")}
                    </Suggest>
                  </div>
                ) : null}
              </div>
              <form
                className="shrink-0 px-4 pt-2 pb-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void send(draft);
                }}
              >
                {file ? (
                  <p className="mb-2 flex items-center justify-between gap-2 type-hint" data-testid="ai-file">
                    <span className="min-w-0 truncate">{file.name}</span>
                    <Button type="button" variant="neutral" size="sm" onClick={() => setFile(null)}>
                      {t("aiChatRemoveFile")}
                    </Button>
                  </p>
                ) : null}
                {fileNote ? (
                  <p className="mb-2 type-hint text-accent-ink" role="alert">
                    {fileNote}
                  </p>
                ) : null}
                <div className="flex items-end gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf,text/plain"
                    className="sr-only"
                    // Opened by the button beside it, which is what a keyboard and a screen reader meet.
                    tabIndex={-1}
                    aria-hidden
                    data-testid="ai-attach-input"
                    onChange={(event) => {
                      takeFile(event.target.files?.[0] ?? null);
                      event.target.value = "";
                    }}
                  />
                  <IconButton label={t("aiChatAttach")} onClick={() => fileRef.current?.click()} data-testid="ai-attach" disabled={busy}>
                    <Paperclip className="size-5" aria-hidden />
                  </IconButton>
                  <label className="sr-only" htmlFor="ai-draft">
                    {t("aiChatPlaceholder")}
                  </label>
                  <textarea
                    id="ai-draft"
                    rows={2}
                    value={draft}
                    placeholder={t("aiChatPlaceholder")}
                    disabled={busy}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void send(draft);
                      }
                    }}
                    className="field min-h-16 flex-1 py-2 placeholder:text-ink-soft"
                    aria-describedby="ai-no-details"
                    data-testid="ai-compose"
                  />
                  <Button type="submit" busy={busy} why={!draft.trim() && !file && t("whyMessage")} data-testid="ai-send">
                    {t("aiChatSend")}
                  </Button>
                </div>
                <p id="ai-no-details" className="mt-2 type-hint text-ink-soft" data-testid="ai-no-details">
                  {t("aiChatNoDetails")}
                </p>
              </form>
            </>
          )}
        </Panel>
      ) : null}
    </>
  );
}

/** The panel itself: it opens from its button and closes back to it, and the focus with it (DAN-302). */
function Panel({ labelledBy, className, children }: { labelledBy: string; className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useSurface(ref, () => document.querySelector<HTMLElement>('[data-testid="ai-open"]'));
  return (
    <aside ref={ref} id="ai-panel" role="dialog" tabIndex={-1} aria-labelledby={labelledBy} data-testid="ai-panel" className={className}>
      {children}
    </aside>
  );
}

function Gate({
  testId,
  title,
  body,
  href,
  action,
  linkTestId,
}: {
  testId: string;
  title: string;
  body: string;
  href: string;
  action: string;
  linkTestId: string;
}) {
  return (
    <div className="flex flex-1 flex-col gap-4 px-4 py-6" data-testid={testId}>
      <p className="type-section">{title}</p>
      <p className="max-w-form text-ink-soft">{body}</p>
      <Link
        href={href}
        className={`${buttonClass("accent")} self-start`}
        data-testid={linkTestId}
      >
        {action}
      </Link>
    </div>
  );
}

/** A change the chat holds: what it would do, with Confirm and Cancel. */
function ChangeCard({ action, view, onDecide }: { action: AiAction; view: ChangeView | undefined; onDecide: (confirm: boolean) => void }) {
  const { t, locale } = useI18n();
  const state = view?.state ?? "waiting";
  // In the language on the screen now: the cards follow the switch (DAN-211, text 90).
  const words = (said: AiAction) => actionWords(said, locale, (code, fallback) => messageForError(code, t, fallback));
  const kept = view?.note ?? null;
  const note = !kept ? "" : "action" in kept ? words(kept.action) : "key" in kept ? t(kept.key) : messageForError(kept.code, t);
  const open = state === "waiting" || state === "working" || state === "unsure" || state === "busy";
  // A change that was made, or that may have been, is not crossed out.
  const whole = open || state === "failed" || state === "made";
  const quiet = state === "cancelled" || state === "made";
  return (
    <div className="tile px-4 py-3.5" data-testid="ai-change" data-tool={action.tool} data-state={state}>
      {state === "done" ? (
        <p className="flex items-start gap-1.5 font-medium text-ok-ink" data-testid="ai-change-note" role="status">
          <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
          {note}
        </p>
      ) : (
        <>
          <p className={whole ? "font-medium" : "text-ink-soft line-through"} data-testid="ai-change-summary">
            {words(action)}
          </p>
          {open && state !== "busy" ? (
            <p className="mt-1 type-hint text-ink-soft" role={state === "unsure" ? "status" : undefined} data-testid={state === "unsure" ? "ai-change-unsure" : undefined}>
              {state === "working" ? t("aiChangeWorking") : state === "unsure" ? t("aiChangeUnsure") : t("aiChangeWaiting")}
            </p>
          ) : null}
          {note && state !== "working" ? (
            <p className={`mt-1 type-hint ${quiet ? "text-ink-soft" : "text-accent-ink"}`} data-testid="ai-change-note" role={quiet ? "status" : "alert"}>
              {note}
            </p>
          ) : null}
          {open ? (
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button type="button" busy={state === "working"} busyWords={t("aiChangeWorking")} onClick={() => onDecide(true)} data-testid="ai-confirm">
                {t("aiChangeConfirm")}
              </Button>
              <Button type="button" variant="neutral" disabled={state === "working"} onClick={() => onDecide(false)} data-testid="ai-cancel">
                {t("aiChangeCancel")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function Suggest({ testId, onClick, children }: { testId: string; onClick: () => void; children: string }) {
  return (
    <button type="button" className={`${buttonClass("neutral")} justify-start py-2 text-left`} onClick={onClick} data-testid={testId}>
      <span className="leading-snug">{children}</span>
    </button>
  );
}
