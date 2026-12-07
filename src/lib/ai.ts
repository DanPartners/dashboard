import { FEATURES } from "./features";
import { DanError } from "./errors";
import { graphql } from "./graphql-client";
import { live } from "./live";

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
export type AiAction = { tool: string; ok: boolean; summary: string; pendingId: string | null };

/** The tool that saves a menu import draft. Its action links to the review. */
export const IMPORT_TOOL = "import_menu_draft";

/** A line the assistant read off a menu, still a draft until the owner publishes it. */
export type ImportRow = {
  id: string;
  categoryEn: string;
  categoryZh: string;
  number: number | null;
  nameEn: string;
  nameZh: string;
  description: string;
  /** Null when the menu had no price. Dan never guesses one. */
  pricePence: number | null;
  /** How sure the assistant was, 0 to 1. Null when it did not say. */
  confidence: number | null;
};

export type MenuImport = {
  id: string;
  createdAt: string;
  sourceName: string;
  /** `draft`, `published` or `discarded`. */
  status: string;
  items: ImportRow[];
};

/** A fix the owner makes to one line before publishing. */
export type ImportPatch = { nameEn?: string; nameZh?: string; pricePence?: number };

export type KeyTest = { ok: boolean; message: string };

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
  testAiKey(provider: $provider, apiKey: $apiKey, model: $model) { ok message }
}`;
const CONNECTIONS_QUERY = "query McpConnections { mcpConnections { id clientName createdAt lastUsedAt } }";
const REVOKE = "mutation RevokeMcp($id: ID!) { revokeMcpConnection(id: $id) }";
const IMPORT_FIELDS =
  "id createdAt sourceName status items { id categoryEn categoryZh number nameEn nameZh description pricePence confidence }";
const IMPORTS_QUERY = `query MenuImports { menuImports { ${IMPORT_FIELDS} } }`;
const UPDATE_ROW = `mutation UpdateImportRow($importId: ID!, $itemId: ID!, $patch: MenuImportItemPatch!) {
  updateMenuImportItem(importId: $importId, itemId: $itemId, patch: $patch) { ${IMPORT_FIELDS} }
}`;
const PUBLISH = `mutation PublishImport($id: ID!) { publishMenuImport(id: $id) { ${IMPORT_FIELDS} } }`;
const DISCARD = "mutation DiscardImport($id: ID!) { discardMenuImport(id: $id) }";
const ACTION_FIELDS = "tool ok summary pendingId";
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

/**
 * The cloud does not have this field yet (a query it cannot read). A refused
 * sign-in, a plan limit and a missing key are real answers, not this.
 */
export function aiFieldMissing(error: unknown): boolean {
  if (!(error instanceof DanError)) return false;
  if (["unauthorized", "unreachable", "timeout", "forbidden", "not_in_plan", "AI_KEY_REQUIRED", "AI_MODEL_REQUIRED"].includes(error.code)) {
    return false;
  }
  if (error.code === "bad_response" || error.code === "GRAPHQL_VALIDATION_FAILED") return true;
  return /cannot query field|unknown field|is not defined/i.test(error.message);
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

/** The lines the stand-in reads off a menu photo, so the review can be seen without a model. */
export const SAMPLE_IMPORT: ImportRow[] = [
  {
    id: "row-wings",
    categoryEn: "Starters",
    categoryZh: "小食",
    number: 12,
    nameEn: "Salt and pepper chicken wings",
    nameZh: "椒鹽雞翼",
    description: "",
    pricePence: 780,
    confidence: 0.91,
  },
  {
    id: "row-noodles",
    categoryEn: "Noodles",
    categoryZh: "麵",
    number: 31,
    nameEn: "House special noodles",
    nameZh: "招牌麵",
    description: "",
    pricePence: null,
    confidence: 0.42,
  },
];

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

/** Anyone showing the import review hears when the chat saved a new draft. */
const importListeners = new Set<() => void>();

export function subscribeImports(listener: () => void): () => void {
  importListeners.add(listener);
  return () => importListeners.delete(listener);
}

export function noteImportsChanged(): void {
  importListeners.forEach((listener) => listener());
}

/** A change the stand-in holds for Confirm, and what Confirm answers. */
type HeldChange = { id: string; status: "waiting" | "done" | "cancelled"; confirmed: AiAction };

type Memory = {
  settings: AiSettings;
  connections: McpConnection[];
  imports: MenuImport[];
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
      imports: [],
      changes: [],
    };
  }
  return { settings: { provider: null, model: "", last4: "", configured: false }, connections: [], imports: [], changes: [] };
}

let memory: Memory | null = null;

function browserMemory(): Memory {
  if (!memory) {
    const preset = typeof window !== "undefined" && window.sessionStorage.getItem("dan.ai.preset") === "saved" ? "saved" : "empty";
    memory = createAiMemory(preset);
  }
  return memory;
}

/** True when this browser should answer the assistant itself. Never from sessionStorage in a production build. */
export function aiMockOn(): boolean {
  if (!FEATURES.aiAssistant) return false;
  if (process.env.NEXT_PUBLIC_DAN_AI_MOCK === "1") return true;
  if (process.env.NODE_ENV === "production") return false;
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem("dan.ai.mock") === "1";
  } catch {
    return false;
  }
}

type Cache = { key: string; mode: "live" | "off" };
let cache: Cache | null = null;
let inflight: Promise<AiMode> | null = null;
let inflightKey = "";

/** For unit tests, so one case does not leave a remembered cloud for the next. */
export function resetAiForTests(): void {
  cache = null;
  inflight = null;
  inflightKey = "";
  memory = null;
  importListeners.clear();
}

function signInKey(base: string, token: string): string {
  return `${base}\n${token}`;
}

/**
 * Whether this sign-in's cloud has the assistant. A cloud without the field
 * is `off` and remembered. A network failure is `off` for this call only,
 * so the next mount can ask again.
 */
export async function probeAi(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<AiMode> {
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

export type KeyInput = { provider: AiProviderId; apiKey: string; model: string };

/** Saves the key with its model. Both are required: Dan has no default model. */
export async function saveAiKey(base: string, token: string, input: KeyInput, fetchImpl: typeof fetch = fetch): Promise<AiSettings> {
  const apiKey = input.apiKey.trim();
  const model = input.model.trim();
  if (aiMockOn()) {
    const next = readSettings({ provider: input.provider, model, last4: keyLast4(apiKey), configured: apiKey.length > 0 && model.length > 0 });
    browserMemory().settings = next;
    return { ...next };
  }
  const data = await graphql<{ setAiKey: unknown }>(base, SET_KEY, { provider: input.provider, apiKey, model }, { token, fetchImpl });
  return readSettings(data.setAiKey);
}

export async function clearAiKey(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<AiSettings> {
  const empty = readSettings({});
  if (aiMockOn()) {
    browserMemory().settings = empty;
    return { ...empty };
  }
  await graphql<{ clearAiKey: unknown }>(base, CLEAR_KEY, {}, { token, fetchImpl });
  return empty;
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
  const data = await graphql<{ testAiKey: { ok?: unknown; message?: unknown } }>(base, TEST_KEY, variables, { token, fetchImpl });
  return {
    ok: data.testAiKey?.ok === true,
    message: typeof data.testAiKey?.message === "string" ? data.testAiKey.message : "",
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

function rowOf(raw: unknown): ImportRow | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<Record<keyof ImportRow, unknown>>;
  if (typeof row.id !== "string" || typeof row.nameEn !== "string") return null;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    id: row.id,
    categoryEn: text(row.categoryEn),
    categoryZh: text(row.categoryZh),
    number: typeof row.number === "number" ? row.number : null,
    nameEn: row.nameEn,
    nameZh: text(row.nameZh),
    description: text(row.description),
    pricePence: typeof row.pricePence === "number" ? row.pricePence : null,
    confidence: typeof row.confidence === "number" ? row.confidence : null,
  };
}

export function readImport(raw: unknown): MenuImport | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Partial<Record<keyof MenuImport, unknown>>;
  if (typeof value.id !== "string") return null;
  const items = Array.isArray(value.items)
    ? value.items.flatMap((entry) => {
        const row = rowOf(entry);
        return row ? [row] : [];
      })
    : [];
  return {
    id: value.id,
    createdAt: typeof value.createdAt === "string" ? value.createdAt : "",
    sourceName: typeof value.sourceName === "string" ? value.sourceName : "",
    status: typeof value.status === "string" ? value.status : "draft",
    items,
  };
}

/** The newest draft still waiting for the owner, or null. `unsupported` when the cloud has no imports. */
export async function loadDraftImport(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<MenuImport | null | "unsupported"> {
  if (aiMockOn()) {
    const draft = browserMemory().imports.find((entry) => entry.status === "draft");
    return draft ? { ...draft, items: draft.items.map((row) => ({ ...row })) } : null;
  }
  try {
    const data = await graphql<{ menuImports: unknown }>(base, IMPORTS_QUERY, {}, { token, fetchImpl });
    const list = Array.isArray(data.menuImports) ? data.menuImports : [];
    for (const entry of list) {
      const found = readImport(entry);
      if (found?.status === "draft") return found;
    }
    return null;
  } catch (error) {
    if (aiFieldMissing(error)) return "unsupported";
    throw error;
  }
}

export async function updateImportRow(
  base: string,
  token: string,
  importId: string,
  itemId: string,
  patch: ImportPatch,
  fetchImpl: typeof fetch = fetch,
): Promise<MenuImport> {
  if (aiMockOn()) {
    const held = browserMemory().imports.find((entry) => entry.id === importId);
    if (!held) throw new DanError("not_found", "That menu import is not here.");
    held.items = held.items.map((row) => (row.id === itemId ? { ...row, ...patch } : row));
    return { ...held, items: held.items.map((row) => ({ ...row })) };
  }
  const data = await graphql<{ updateMenuImportItem: unknown }>(base, UPDATE_ROW, { importId, itemId, patch }, { token, fetchImpl });
  const read = readImport(data.updateMenuImportItem);
  if (!read) throw new DanError("bad_response", "The Dan cloud sent an import it could not read.");
  return read;
}

/** Puts a draft on the live menu. The cloud refuses while any price is missing (`price_missing`). */
export async function publishImport(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (aiMockOn()) {
    const held = browserMemory().imports.find((entry) => entry.id === id);
    if (!held) throw new DanError("not_found", "That menu import is not here.");
    if (held.items.some((row) => missingPrice(row.pricePence))) {
      throw new DanError("price_missing", "Fill in every price before publishing. Dan does not guess a price.");
    }
    held.status = "published";
    return;
  }
  await graphql(base, PUBLISH, { id }, { token, fetchImpl });
}

export async function discardImport(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (aiMockOn()) {
    const held = browserMemory().imports.find((entry) => entry.id === id);
    if (held) held.status = "discarded";
    return;
  }
  await graphql(base, DISCARD, { id }, { token, fetchImpl });
}

function heldChange(id: string): HeldChange {
  const held = browserMemory().changes.find((change) => change.id === id);
  if (!held) throw new DanError("not_found", "That change is not here.");
  return held;
}

/**
 * Makes a change the chat is holding, once. A change that no longer fits the
 * menu comes back with `ok` false and nothing changed. `AI_CHANGE_CLOSED`
 * once made or cancelled, `AI_CHANGE_EXPIRED` after 15 minutes.
 */
export async function confirmAiChange(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<AiAction> {
  if (aiMockOn()) {
    const held = heldChange(id);
    if (held.status !== "waiting") throw new DanError("AI_CHANGE_CLOSED", "That change was already made or cancelled.");
    held.status = "done";
    return { ...held.confirmed };
  }
  const data = await graphql<{ confirmAiChange: unknown }>(base, CONFIRM_CHANGE, { id }, { token, fetchImpl });
  const [action] = readActions([data.confirmAiChange]);
  if (!action) throw new DanError("bad_response", "The Dan cloud sent an answer it could not read.");
  return action;
}

/** Drops a change the chat is holding. Nothing on the menu changes. */
export async function cancelAiChange(base: string, token: string, id: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (aiMockOn()) {
    const held = heldChange(id);
    if (held.status === "done") throw new DanError("AI_CHANGE_CLOSED", "That change was already made.");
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
    return [{ tool: action.tool, ok: action.ok === true, summary: action.summary, pendingId }];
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
    if (plan.rows) {
      browserMemory().imports.unshift({
        id: `import-${browserMemory().imports.length + 1}`,
        createdAt: new Date().toISOString(),
        sourceName: input.attachments[0]?.filename ?? "",
        status: "draft",
        items: plan.rows,
      });
    }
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
