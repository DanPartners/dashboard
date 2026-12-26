import { lostCall } from "./ask-again";
import { aiFieldMissing, aiMockOn } from "./ai-mode";
import { FEATURES } from "./features";
import { DanError } from "./errors";
import { AI_TEST_LIMIT_MS, graphql } from "./graphql-client";
import { live } from "./live";
import { tellSignInEnded } from "./sign-in-ended";
import { clearImportListeners, holdMockImport, noteImportsChanged, resetMenuImportForTests, SAMPLE_IMPORT, type ImportRow } from "./menu-import";

export { aiFieldMissing, aiMockOn } from "./ai-mode";
export {
  discardImport,
  loadDraftImport,
  noteImportsChanged,
  publishImport,
  readImport,
  SAMPLE_IMPORT,
  subscribeImports,
  updateImportRow,
  type ImportPatch,
  type ImportRow,
  type MenuImport,
} from "./menu-import";

/**
 * Dan Pro's assistant, on the dashboard (the chat button, Settings, AI
 * assistant, and the menu import review). The Dan cloud is the same GraphQL
 * the rest of the dashboard uses, including the live channel
 * (`graphql-transport-ws`) for the reply. The contract is the cloud's
 * `docs/ai-assistant.md` (DAN-140).
 *
 * A cloud that does not know these fields yet answers with a query it
 * cannot read. That is remembered for the sign-in and the assistant stays
 * hidden. `NEXT_PUBLIC_DAN_AI_MOCK=1`, or `sessionStorage` `dan.ai.mock` set
 * to `1` outside a production build, answers in this browser instead. Do not
 * set the variable on the live dashboard. The preset `dan.ai.preset` `saved`
 * starts that stand-in with a key already stored (last 4 only).
 *
 * A change to the menu asked for in the chat (add, edit, sold out) waits
 * for the owner: its action carries `pendingId`, and nothing changes until
 * `confirmAiChange` (RK, 7 Dec 2026). Reading runs at once.
 *
 * The owner names the model: Dan has no default model (RK, 7 Dec 2026).
 * Chat with no key, or with no model, is `AI_KEY_REQUIRED` or
 * `AI_MODEL_REQUIRED`. The MCP address shown to the owner is
 * `https://<cloud host>/mcp/shop`.
 */

export const AI_PROVIDERS = ["openai", "anthropic", "google"] as const;
export type AiProviderId = (typeof AI_PROVIDERS)[number];

export type AiSettings = {
  provider: AiProviderId | null;
  model: string;
  /** The last 4 characters of the saved key. Empty when none is saved. The key itself is never kept here. */
  last4: string;
  /** A key and a model are both saved, so chat can run. */
  configured: boolean;
};

export type McpConnection = {
  id: string;
  clientName: string;
  createdAt: string;
  lastUsedAt: string | null;
};

/** One file for the chat: base64 without the `data:` prefix. */
export type AiAttachment = {
  filename: string;
  mediaType: string;
  data: string;
};

/**
 * What a tool call did, said by the cloud in its own words. With `pendingId`,
 * nothing has changed yet: the summary says what Confirm would do.
 */
export type AiAction = {
  tool: string;
  ok: boolean;
  summary: string;
  pendingId: string | null;
  /** The same sentence in Traditional Chinese, when the cloud has one (DAN-211, text 90). */
  summaryZh?: string | null;
  /** Why a change was not made, as a code: its words come from the dashboard's list when there is no Chinese sentence. */
  code?: string | null;
};

/** What an action says, in the language on the screen (DAN-211, text 90). An older card without the Chinese sentence shows the English one. */
export function actionWords(action: AiAction, locale: string, refusal: (code: string, fallback: string) => string): string {
  if (locale !== "zh-Hant") return action.summary;
  if (action.summaryZh) return action.summaryZh;
  return !action.ok && action.code ? refusal(action.code, action.summary) : action.summary;
}

/** The tool that saves a menu import draft. Its action links to the review. */
export const IMPORT_TOOL = "import_menu_draft";

/** `code`: the refusal's code, for its words in the language on the screen (DAN-211, text 56). */
export type KeyTest = { ok: boolean; message: string; code?: string | null };

/** The assistant was not sure of a line below this. */
export const LOW_CONFIDENCE = 0.7;

/** The files the cloud reads: a photo, a PDF or plain text, up to 3.5 MB each. */
export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf", "text/plain"] as const;
export const MAX_ATTACHMENT_BYTES = 3_500_000;

export type AiMode = "off" | "live" | "mock";

const SETTINGS_FIELDS = "configured provider model last4";
const SETTINGS_QUERY = `query AiSettings { aiSettings { ${SETTINGS_FIELDS} } }`;
const SET_KEY = `mutation SetAiKey($provider: AiProvider!, $apiKey: String!, $model: String!) {
  setAiKey(provider: $provider, apiKey: $apiKey, model: $model) { ${SETTINGS_FIELDS} }
}`;
const CLEAR_KEY = "mutation ClearAiKey { clearAiKey }";
const TEST_KEY = `mutation TestAiKey($provider: AiProvider, $apiKey: String, $model: String) {
  testAiKey(provider: $provider, apiKey: $apiKey, model: $model) { ok message code }
}`;
const CONNECTIONS_QUERY = "query McpConnections { mcpConnections { id clientName createdAt lastUsedAt } }";
const REVOKE = "mutation RevokeMcp($id: ID!) { revokeMcpConnection(id: $id) }";
const ACTION_FIELDS = "tool ok summary summaryZh code pendingId";
const CONFIRM_CHANGE = `mutation ConfirmAiChange($id: ID!) { confirmAiChange(id: $id) { ${ACTION_FIELDS} } }`;
const CANCEL_CHANGE = "mutation CancelAiChange($id: ID!) { cancelAiChange(id: $id) }";
const CHAT = `subscription AiChat($conversationId: String, $message: String!, $attachments: [AiAttachmentInput!]!) {
  aiChat(conversationId: $conversationId, message: $message, attachments: $attachments) {
    conversationId
    delta
    done
    actions { ${ACTION_FIELDS} }
  }
}`;

export type AiChatEvent = {
  conversationId?: string | null;
  delta?: string | null;
  done?: boolean | null;
  actions?: AiAction[] | null;
};

/** The shop's MCP address, on the Dan cloud the owner is signed in to. */
export function mcpShopUrl(cloudUrl: string): string {
  return `${cloudUrl.replace(/\/+$/, "")}/mcp/shop`;
}

export function isAiProvider(value: unknown): value is AiProviderId {
  return value === "openai" || value === "anthropic" || value === "google";
}

/** The last 4 characters the screen may show. The rest of the key is not kept. */
export function keyLast4(apiKey: string): string {
  return apiKey.trim().slice(-4);
}

export function readSettings(raw: unknown): AiSettings {
  const value = (raw ?? {}) as Partial<Record<keyof AiSettings, unknown>>;
  return {
    provider: isAiProvider(value.provider) ? value.provider : null,
    model: typeof value.model === "string" ? value.model : "",
    last4: typeof value.last4 === "string" ? value.last4.slice(-4) : "",
    configured: value.configured === true,
  };
}

/** The chat needs the owner's setup first: a key, or a model for it. */
export function needsSetup(code: string): boolean {
  return code === "AI_KEY_REQUIRED" || code === "AI_MODEL_REQUIRED";
}

export function lowConfidence(confidence: number | null): boolean {
  return confidence != null && confidence < LOW_CONFIDENCE;
}

export function missingPrice(pricePence: number | null): boolean {
  return pricePence == null;
}

export function attachmentAllowed(mediaType: string, filename: string): boolean {
  if ((ATTACHMENT_TYPES as readonly string[]).includes(mediaType)) return true;
  return !mediaType && /\.(png|jpe?g|webp|pdf|txt)$/i.test(filename);
}

/** The file's media type as the cloud names it, from the name when the browser gave none. */
export function attachmentType(mediaType: string, filename: string): string {
  if (mediaType) return mediaType === "image/jpg" ? "image/jpeg" : mediaType;
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const byExt: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", pdf: "application/pdf", txt: "text/plain" };
  return byExt[ext] ?? "";
}

export type AiPlan = {
  deltas: string[];
  actions: AiAction[];
  /** Set when a menu was imported. Null when this reply is not an import. */
  rows: ImportRow[] | null;
  /** What Confirm answers for the change this reply holds. Null when it holds none. */
  confirmed: AiAction | null;
};

/** The stand-in's placeholder; each held change gets its own id when it is sent. */
const PENDING = "pending";

/** What the stand-in says. The live cloud sends its own words; these are only for review. */
export function plannedReply(message: string, attachments: number, locale: "en" | "zh-Hant"): AiPlan {
  const zh = locale === "zh-Hant";
  const text = message.trim().toLowerCase();
  if (attachments > 0 || text.includes("import my menu") || text.includes("匯入餐牌")) {
    if (attachments === 0) {
      return {
        deltas: [zh ? "請附上餐牌的相片或 PDF，然後送出。" : "Attach a photo or a PDF of the menu, then send it."],
        actions: [],
        rows: null,
        confirmed: null,
      };
    }
    return {
      deltas: [zh ? "已讀取餐牌。" : "I read the menu. "],
      actions: [
        {
          tool: IMPORT_TOOL,
          ok: true,
          summary: zh
            ? "已存為草稿，共 2 項（1 項未有價錢，1 項要核對）。未有發布。"
            : "Saved a menu draft with 2 items (1 still need a price, 1 to check). Nothing was published.",
          pendingId: null,
        },
      ],
      rows: SAMPLE_IMPORT.map((row) => ({ ...row })),
      confirmed: null,
    };
  }
  if (text.includes("sold out") || text.includes("售罄")) {
    return {
      deltas: [zh ? "請按「確認」，才會標為售罄。" : "Tap Confirm to mark it sold out."],
      actions: [
        {
          tool: "set_sold_out",
          ok: true,
          summary: zh ? "將 12 椒鹽雞翼標為售罄。" : "Mark 12 Salt and pepper chicken wings sold out.",
          pendingId: PENDING,
        },
      ],
      rows: null,
      confirmed: {
        tool: "set_sold_out",
        ok: true,
        summary: zh ? "已將 12 椒鹽雞翼標為售罄。" : "Marked 12 Salt and pepper chicken wings sold out.",
        pendingId: null,
      },
    };
  }
  if (text.includes("how did we do") || text.includes("今日生意")) {
    return {
      deltas: [
        zh ? "今日 12 張單，" : "Today the shop took 12 orders, ",
        zh ? "共 £186.40。" : "£186.40 in all. ",
        zh ? "尚有 3 張要在櫃檯付款。" : "3 are still to pay at the counter.",
      ],
      actions: [],
      rows: null,
      confirmed: null,
    };
  }
  return {
    deltas: [
      zh
        ? "我可以說明今日生意、把項目標為售罄，或從相片或 PDF 匯入餐牌。"
        : "I can tell you how the shop did today, mark an item sold out, or import a menu from a photo or a PDF.",
    ],
    actions: [],
    rows: null,
    confirmed: null,
  };
}

/** A change the stand-in holds for Confirm, and what Confirm answers. */
type HeldChange = { id: string; status: "waiting" | "done" | "cancelled"; confirmed: AiAction };

type Memory = {
  settings: AiSettings;
  connections: McpConnection[];
  changes: HeldChange[];
};

/** The stand-in keeps the last 4 only. The key it was given is not stored. */
export function createAiMemory(preset: "empty" | "saved" = "empty"): Memory {
  if (preset === "saved") {
    return {
      settings: { provider: "openai", model: "model-from-your-provider", last4: "9f3a", configured: true },
      connections: [
        { id: "conn-claude", clientName: "Claude", createdAt: "2026-12-01T12:00:00.000Z", lastUsedAt: "2026-12-06T18:00:00.000Z" },
      ],
      changes: [],
    };
  }
  return { settings: { provider: null, model: "", last4: "", configured: false }, connections: [], changes: [] };
}

let memory: Memory | null = null;

function browserMemory(): Memory {
  if (!memory) {
    const preset = typeof window !== "undefined" && window.sessionStorage.getItem("dan.ai.preset") === "saved" ? "saved" : "empty";
    memory = createAiMemory(preset);
  }
  return memory;
}

type Cache = { key: string; mode: "live" | "off" };
let cache: Cache | null = null;
let inflight: Promise<AiMode | "unknown"> | null = null;
let inflightKey = "";

/** For unit tests, so one case does not leave a remembered cloud for the next. */
export function resetAiForTests(): void {
  cache = null;
  inflight = null;
  inflightKey = "";
  memory = null;
  resetMenuImportForTests();
  clearImportListeners();
}

function signInKey(base: string, token: string): string {
  return `${base}\n${token}`;
}

/**
 * Whether this sign-in's cloud has the assistant. A cloud without the field
 * is `off` and remembered. A refusal is `off` for this call only. A call that
 * was lost is `unknown` (DAN-211, text 72): nobody has said that the cloud
 * has no assistant, so the page asks again.
 */
export async function probeAi(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<AiMode | "unknown"> {
  if (!FEATURES.aiAssistant) return "off";
  if (aiMockOn()) return "mock";
  const key = signInKey(base, token);
  if (cache?.key === key) return cache.mode;
  if (inflight && inflightKey === key) return inflight;
  inflightKey = key;
  inflight = readAiSettings(base, token, fetchImpl)
    .then(() => {
      cache = { key, mode: "live" };
      return "live" as const;
    })
    .catch((error: unknown) => {
      if (aiFieldMissing(error)) cache = { key, mode: "off" };
      else if (lostCall(error)) return "unknown" as const;
      return "off" as const;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function readAiSettings(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<AiSettings> {
  if (aiMockOn()) return { ...browserMemory().settings };
  const data = await graphql<{ aiSettings: unknown }>(base, SETTINGS_QUERY, {}, { token, fetchImpl });
  return readSettings(data.aiSettings);
}

/**
 * The chat button shows only on Dan Pro with the shop's own key saved
 * (RK, 17 Dec 2026, DAN-164). Settings not read yet: no button.
 */
export function chatButtonShown(pro: boolean, settings: AiSettings | null): boolean {
  return pro && settings?.configured === true;
}

const listeners = new Set<(settings: AiSettings) => void>();

/**
 * Told when the shop's own key is saved or removed, so the chat button shows
 * or hides at once (DAN-164). Returns the way to stop listening.
 */
export function onAiSettings(listener: (settings: AiSettings) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function announce(settings: AiSettings): AiSettings {
  for (const listener of [...listeners]) listener({ ...settings });
  return settings;
}

export type KeyInput = { provider: AiProviderId; apiKey: string; model: string };

/** Saves the key with its model. Both are required: Dan has no default model. */
export async function saveAiKey(base: string, token: string, input: KeyInput, fetchImpl: typeof fetch = fetch): Promise<AiSettings> {
  const apiKey = input.apiKey.trim();
  const model = input.model.trim();
  if (aiMockOn()) {
    const next = readSettings({ provider: input.provider, model, last4: keyLast4(apiKey), configured: apiKey.length > 0 && model.length > 0 });
    browserMemory().settings = next;
    return announce({ ...next });
  }
  const data = await graphql<{ setAiKey: unknown }>(base, SET_KEY, { provider: input.provider, apiKey, model }, { token, fetchImpl });
  return announce(readSettings(data.setAiKey));
}

export async function clearAiKey(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<AiSettings> {
  const empty = readSettings({});
  if (aiMockOn()) {
    browserMemory().settings = empty;
    return announce({ ...empty });
  }
  await graphql<{ clearAiKey: unknown }>(base, CLEAR_KEY, {}, { token, fetchImpl });
  return announce(empty);
}

/**
 * Asks the provider whether a key works. With a typed key, that key is tried
 * and not saved. With `null`, the saved key and model are tried.
 */
export async function testAiKey(base: string, token: string, input: KeyInput | null, fetchImpl: typeof fetch = fetch): Promise<KeyTest> {
  if (aiMockOn()) {
    if (!input) return { ok: browserMemory().settings.configured, message: "" };
    return { ok: input.apiKey.trim().length >= 20 && input.model.trim().length > 0, message: "" };
  }
  const variables = input ? { provider: input.provider, apiKey: input.apiKey.trim(), model: input.model.trim() } : {};
  const data = await graphql<{ testAiKey: { ok?: unknown; message?: unknown; code?: unknown } }>(base, TEST_KEY, variables, { token, fetchImpl, limitMs: AI_TEST_LIMIT_MS });
  return {
    ok: data.testAiKey?.ok === true,
    message: typeof data.testAiKey?.message === "string" ? data.testAiKey.message : "",
    code: typeof data.testAiKey?.code === "string" ? data.testAiKey.code : null,
  };
}

function readConnections(raw: unknown): McpConnection[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as Partial<Record<keyof McpConnection, unknown>>;
    if (typeof row.id !== "string" || typeof row.clientName !== "string") return [];
    return [
      {
        id: row.id,
        clientName: row.clientName,
        createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
        lastUsedAt: typeof row.lastUsedAt === "string" ? row.lastUsedAt : null,
      },
    ];
  });
}

/** `unsupported` when the cloud does not list connections yet. The address can still be copied. */
export async function loadMcpConnections(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<McpConnection[] | "unsupported"> {
  if (aiMockOn()) return browserMemory().connections.map((row) => ({ ...row }));
  try {
    const data = await graphql<{ mcpConnections: unknown }>(base, CONNECTIONS_QUERY, {}, { token, fetchImpl });
    return readConnections(data.mcpConnections);
  } catch (error) {
    if (aiFieldMissing(error)) return "unsupported";
    throw error;
  }
}

export async function revokeMcpConnection(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (aiMockOn()) {
    const held = browserMemory();
    held.connections = held.connections.filter((row) => row.id !== id);
    return;
  }
  await graphql(base, REVOKE, { id }, { token, fetchImpl });
}

function heldChange(id: string): HeldChange {
  const held = browserMemory().changes.find((change) => change.id === id);
  if (!held) throw new DanError("not_found", "That change is not here.");
  return held;
}

/**
 * Makes a change the chat is holding, once. A change that no longer fits the
 * menu comes back with `ok` false and nothing changed. Asked again, a change
 * that was made or tried gives its first answer (DAN-211, text 90).
 * `AI_CHANGE_CLOSED` once cancelled, `AI_CHANGE_BUSY` while it is being
 * made, `AI_CHANGE_EXPIRED` after 15 minutes.
 */
export async function confirmAiChange(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<AiAction> {
  if (aiMockOn()) {
    const held = heldChange(id);
    // A second Confirm gets the first answer again; only a cancelled change is closed (DAN-211, text 90).
    if (held.status === "cancelled") throw new DanError("AI_CHANGE_CLOSED", "That change was cancelled.");
    held.status = "done";
    return { ...held.confirmed };
  }
  const data = await graphql<{ confirmAiChange: unknown }>(base, CONFIRM_CHANGE, { id }, { token, fetchImpl });
  const [action] = readActions([data.confirmAiChange]);
  if (!action) throw new DanError("bad_response", "The Dan cloud sent an answer it could not read.");
  return action;
}

/** Drops a change the chat is holding. Nothing on the menu changes. `AI_CHANGE_DONE` when it was already made. */
export async function cancelAiChange(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (aiMockOn()) {
    const held = heldChange(id);
    if (held.status === "done") throw new DanError("AI_CHANGE_DONE", "That change was already made.");
    held.status = "cancelled";
    return;
  }
  await graphql(base, CANCEL_CHANGE, { id }, { token, fetchImpl });
}

export type ChatHandlers = {
  onDelta: (delta: string) => void;
  onActions: (actions: AiAction[]) => void;
  onDone: (conversationId: string) => void;
  onError: (error: DanError) => void;
};

export type ChatInput = {
  conversationId: string | null;
  message: string;
  attachments: AiAttachment[];
  locale: "en" | "zh-Hant";
};

function readActions(raw: unknown): AiAction[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const action = entry as Partial<Record<keyof AiAction, unknown>>;
    if (typeof action.tool !== "string" || typeof action.summary !== "string") return [];
    const pendingId = typeof action.pendingId === "string" && action.pendingId ? action.pendingId : null;
    const text = (value: unknown) => (typeof value === "string" && value ? value : null);
    return [{ tool: action.tool, ok: action.ok === true, summary: action.summary, pendingId, summaryZh: text(action.summaryZh), code: text(action.code) }];
  });
}

/** Starts one reply. The function it returns stops the stream. */
export function streamChat(base: string, token: string, input: ChatInput, handlers: ChatHandlers): () => void {
  if (aiMockOn()) return streamMock(input, handlers);
  let conversationId = input.conversationId ?? "";
  let settled = false;
  const stop = live<{ aiChat: AiChatEvent }>({
    base,
    payload: { token },
    once: true,
    query: CHAT,
    variables: {
      conversationId: input.conversationId,
      message: input.message,
      attachments: input.attachments,
    },
    onData: ({ aiChat: event }) => {
      if (event?.conversationId) conversationId = event.conversationId;
      if (event?.delta) handlers.onDelta(event.delta);
      const actions = readActions(event?.actions);
      if (actions.length) {
        handlers.onActions(actions);
        if (actions.some((action) => action.tool === IMPORT_TOOL && action.ok)) noteImportsChanged();
      }
      if (event?.done) {
        settled = true;
        handlers.onDone(conversationId);
      }
    },
    onRefused: (code, message) => {
      if (code === "unauthorized") tellSignInEnded(token);
      if (settled && code === "unreachable") return;
      settled = true;
      handlers.onError(new DanError(code, message || code));
    },
    onDone: () => {
      if (!settled) {
        settled = true;
        handlers.onDone(conversationId);
      }
    },
  });
  return stop;
}

function streamMock(input: ChatInput, handlers: ChatHandlers): () => void {
  const plan = plannedReply(input.message, input.attachments.length, input.locale);
  let stopped = false;
  let index = 0;
  let timer: ReturnType<typeof setTimeout>;
  const step = () => {
    if (stopped) return;
    if (index < plan.deltas.length) {
      handlers.onDelta(plan.deltas[index] ?? "");
      index += 1;
      timer = setTimeout(step, 30);
      return;
    }
    if (plan.rows) holdMockImport(plan.rows, input.attachments[0]?.filename ?? "", "chat");
    const held = browserMemory().changes;
    const actions = plan.actions.map((action) => {
      if (action.pendingId !== PENDING || !plan.confirmed) return action;
      const id = `change-${held.length + 1}`;
      held.push({ id, status: "waiting", confirmed: plan.confirmed });
      return { ...action, pendingId: id };
    });
    if (actions.length) handlers.onActions(actions);
    if (plan.rows) noteImportsChanged();
    handlers.onDone(input.conversationId || "mock-conversation");
  };
  timer = setTimeout(step, 30);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
