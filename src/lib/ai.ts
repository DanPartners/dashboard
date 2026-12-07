import { FEATURES } from "./features";
import { DanError } from "./errors";
import { graphql } from "./graphql-client";
import { live } from "./live";
import type { DanClient, MenuItemPatch } from "./types";

/**
 * Dan Pro's assistant, on the dashboard (the chat button and Settings, AI
 * assistant). The Dan cloud is the same GraphQL the rest of the dashboard
 * uses, including the live channel (`graphql-transport-ws`) for a reply
 * that arrives in pieces.
 *
 * A cloud that does not know these fields yet answers with a query it
 * cannot read. That is remembered for the sign-in and the assistant stays
 * hidden, so today's cloud is unchanged. `NEXT_PUBLIC_DAN_AI_MOCK=1`, or
 * `sessionStorage` `dan.ai.mock` set to `1` outside a production build,
 * answers in this browser instead. Do not set the variable on the live
 * dashboard. The preset `dan.ai.preset` `saved` starts that stand-in with
 * a key already stored (last 4 only).
 *
 * Wire, when the cloud has it:
 *
 *     aiSettings { provider model keyLast4 configured }
 *     setAiKey(provider, apiKey, model)
 *     clearAiKey
 *     testAiKey(provider, apiKey, model) { ok }
 *     mcpConnections { id appName createdAt lastUsedAt }
 *     revokeMcpConnection(id)
 *     subscription aiChat(conversationId, message, attachments) {
 *       conversationId delta done actions { id label }
 *     }
 *     importDrafts { id nameEn nameZh pricePence confidence }
 *
 * Chat with no key is the error `AI_KEY_REQUIRED`. Provider is OPENAI,
 * ANTHROPIC or GOOGLE. The MCP address shown to the owner is
 * `https://<cloud host>/mcp/shop`. No branch in DanPartners/cloud carried
 * `docs/ai-assistant.md` when this was written; this is the contract the
 * screen is built to.
 */

export const AI_PROVIDERS = ["OPENAI", "ANTHROPIC", "GOOGLE"] as const;
export type AiProviderId = (typeof AI_PROVIDERS)[number];

export type AiSettings = {
  provider: AiProviderId | null;
  model: string;
  /** The last 4 characters of the saved key. Empty when none is saved. The key itself is never kept here. */
  keyLast4: string;
  configured: boolean;
};

export type McpConnection = {
  id: string;
  appName: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export type AiAttachment = {
  name: string;
  mediaType: string;
  dataBase64: string;
};

export type AiAction = { id: string; label: string };

/** A line the assistant read off a menu, still a draft until the owner publishes it. */
export type ImportRow = {
  id: string | null;
  nameEn: string;
  nameZh: string;
  /** Null when the photo had no price. */
  pricePence: number | null;
  /** Null when the cloud did not say. Below {@link LOW_CONFIDENCE} the row is flagged. */
  confidence: number | null;
};

/** The assistant was not sure of a line at or below this. */
export const LOW_CONFIDENCE = 0.7;

export type AiMode = "off" | "live" | "mock";

const SETTINGS_QUERY = "query AiSettings { aiSettings { provider model keyLast4 configured } }";
const SET_KEY = `mutation SetAiKey($provider: AiProvider!, $apiKey: String!, $model: String) {
  setAiKey(provider: $provider, apiKey: $apiKey, model: $model) { provider model keyLast4 configured }
}`;
const CLEAR_KEY = "mutation ClearAiKey { clearAiKey { provider model keyLast4 configured } }";
const TEST_KEY = `mutation TestAiKey($provider: AiProvider!, $apiKey: String!, $model: String) {
  testAiKey(provider: $provider, apiKey: $apiKey, model: $model) { ok }
}`;
const CONNECTIONS_QUERY = "query McpConnections { mcpConnections { id appName createdAt lastUsedAt } }";
const REVOKE = "mutation RevokeMcp($id: ID!) { revokeMcpConnection(id: $id) }";
const IMPORT_QUERY = "query ImportDrafts { importDrafts { id nameEn nameZh pricePence confidence } }";
const CHAT = `subscription AiChat($conversationId: ID, $message: String!, $attachments: [AiAttachmentInput!]) {
  aiChat(conversationId: $conversationId, message: $message, attachments: $attachments) {
    conversationId
    delta
    done
    actions { id label }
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
  return value === "OPENAI" || value === "ANTHROPIC" || value === "GOOGLE";
}

/** The last 4 characters the screen may show. The rest of the key is not kept. */
export function keyLast4(apiKey: string): string {
  return apiKey.trim().slice(-4);
}

export function readSettings(raw: unknown): AiSettings {
  const value = (raw ?? {}) as Partial<AiSettings>;
  return {
    provider: isAiProvider(value.provider) ? value.provider : null,
    model: typeof value.model === "string" ? value.model : "",
    keyLast4: typeof value.keyLast4 === "string" ? value.keyLast4.slice(-4) : "",
    configured: value.configured === true,
  };
}

/**
 * The cloud does not have this field yet (a query it cannot read). A refused
 * sign-in, a plan limit and a missing key are real answers, not this.
 */
export function aiFieldMissing(error: unknown): boolean {
  if (!(error instanceof DanError)) return false;
  if (["unauthorized", "unreachable", "timeout", "forbidden", "not_in_plan", "AI_KEY_REQUIRED"].includes(error.code)) return false;
  if (error.code === "bad_response" || error.code === "GRAPHQL_VALIDATION_FAILED") return true;
  return /cannot query field|unknown field|is not defined/i.test(error.message);
}

export function lowConfidence(confidence: number | null): boolean {
  return confidence != null && confidence < LOW_CONFIDENCE;
}

export function missingPrice(pricePence: number | null): boolean {
  return pricePence == null || pricePence <= 0;
}

/** The lines the stand-in reads off a menu photo, so the review can be seen before the cloud imports. */
export const SAMPLE_IMPORT: ImportRow[] = [
  { id: null, nameEn: "Salt and pepper chicken wings", nameZh: "椒鹽雞翼", pricePence: 780, confidence: 0.91 },
  { id: null, nameEn: "House special noodles", nameZh: "招牌麵", pricePence: null, confidence: 0.42 },
];

export type AiPlan = {
  deltas: string[];
  actions: AiAction[];
  /** Set when a menu was imported. Null when this reply is not an import. */
  rows: ImportRow[] | null;
};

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
      };
    }
    return {
      deltas: [zh ? "已讀取餐牌。" : "I read the menu. "],
      actions: [{ id: "import", label: zh ? "草稿已備妥，請到餐牌覆核" : "Draft ready, review in Menu" }],
      rows: SAMPLE_IMPORT.map((row) => ({ ...row })),
    };
  }
  if (text.includes("sold out") || text.includes("售罄")) {
    return {
      deltas: [zh ? "已處理。" : "Done. "],
      actions: [{ id: "sold-out", label: zh ? "已將椒鹽雞翼標為售罄" : "Marked Salt and pepper chicken wings sold out" }],
      rows: null,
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
  };
}

const importListeners = new Set<() => void>();
let importState: ImportRow[] = [];

export function getImportRows(): ImportRow[] {
  return importState;
}

export function subscribeImport(listener: () => void): () => void {
  importListeners.add(listener);
  return () => importListeners.delete(listener);
}

export function rememberImport(rows: ImportRow[]): void {
  importState = rows;
  importListeners.forEach((listener) => listener());
}

type Memory = {
  settings: AiSettings;
  connections: McpConnection[];
};

/** The stand-in keeps the last 4 only. The key it was given is not stored. */
export function createAiMemory(preset: "empty" | "saved" = "empty"): Memory {
  if (preset === "saved") {
    return {
      settings: { provider: "OPENAI", model: "", keyLast4: "9f3a", configured: true },
      connections: [
        { id: "conn-claude", appName: "Claude", createdAt: "2026-12-01T12:00:00.000Z", lastUsedAt: "2026-12-06T18:00:00.000Z" },
      ],
    };
  }
  return { settings: { provider: null, model: "", keyLast4: "", configured: false }, connections: [] };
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
  rememberImport([]);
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

export async function saveAiKey(
  base: string,
  token: string,
  input: { provider: AiProviderId; apiKey: string; model: string },
  fetchImpl: typeof fetch = fetch,
): Promise<AiSettings> {
  const apiKey = input.apiKey.trim();
  const model = input.model.trim();
  if (aiMockOn()) {
    const next = readSettings({ provider: input.provider, model, keyLast4: keyLast4(apiKey), configured: apiKey.length > 0 });
    browserMemory().settings = next;
    return { ...next };
  }
  const data = await graphql<{ setAiKey: unknown }>(base, SET_KEY, { provider: input.provider, apiKey, model: model || null }, { token, fetchImpl });
  return readSettings(data.setAiKey);
}

export async function clearAiKey(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<AiSettings> {
  if (aiMockOn()) {
    const next = readSettings({});
    browserMemory().settings = next;
    return { ...next };
  }
  const data = await graphql<{ clearAiKey: unknown }>(base, CLEAR_KEY, {}, { token, fetchImpl });
  return readSettings(data.clearAiKey);
}

export async function testAiKey(
  base: string,
  token: string,
  input: { provider: AiProviderId; apiKey: string; model: string },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const apiKey = input.apiKey.trim();
  const model = input.model.trim();
  if (aiMockOn()) {
    if (!apiKey) return browserMemory().settings.configured;
    return apiKey.length >= 8;
  }
  const data = await graphql<{ testAiKey: { ok?: boolean } }>(
    base,
    TEST_KEY,
    { provider: input.provider, apiKey, model: model || null },
    { token, fetchImpl },
  );
  return data.testAiKey?.ok === true;
}

function readConnections(raw: unknown): McpConnection[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as Partial<McpConnection>;
    if (typeof row.id !== "string" || typeof row.appName !== "string") return [];
    return [
      {
        id: row.id,
        appName: row.appName,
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
  const row = raw as Partial<ImportRow>;
  if (typeof row.nameEn !== "string" || !row.nameEn) return null;
  const price = typeof row.pricePence === "number" ? row.pricePence : null;
  const confidence = typeof row.confidence === "number" ? row.confidence : null;
  return {
    id: typeof row.id === "string" ? row.id : null,
    nameEn: row.nameEn,
    nameZh: typeof row.nameZh === "string" ? row.nameZh : "",
    pricePence: price,
    confidence,
  };
}

/** The cloud's imported drafts, when it has them. A cloud without the field leaves the stand-in's rows as they are. */
export async function refreshImportDrafts(base: string, token: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  if (aiMockOn()) return;
  try {
    const data = await graphql<{ importDrafts: unknown }>(base, IMPORT_QUERY, {}, { token, fetchImpl });
    const rows = Array.isArray(data.importDrafts) ? data.importDrafts.flatMap((entry) => {
      const row = rowOf(entry);
      return row ? [row] : [];
    }) : [];
    rememberImport(rows);
  } catch (error) {
    if (aiFieldMissing(error)) return;
    throw error;
  }
}

/**
 * Publishes the rows that have a price, through the menu's own save.
 * A row the cloud already created is updated. One that exists only in this
 * review is created into `categoryId`. Rows with no price are returned, still open.
 */
export async function publishImported(
  client: Pick<DanClient, "createMenuItem" | "updateMenuItem">,
  rows: ImportRow[],
  categoryId: string,
  firstNumber: number,
): Promise<ImportRow[]> {
  const left: ImportRow[] = [];
  let number = firstNumber;
  for (const row of rows) {
    if (missingPrice(row.pricePence)) {
      left.push(row);
      continue;
    }
    const pricePence = row.pricePence as number;
    if (row.id) {
      const patch: MenuItemPatch = { draft: false, pricePence };
      await client.updateMenuItem(row.id, patch);
    } else {
      await client.createMenuItem({
        number,
        categoryId,
        nameEn: row.nameEn,
        nameZh: row.nameZh || row.nameEn,
        pricePence,
        draft: false,
      });
      number += 1;
    }
  }
  return left;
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
      if (event?.actions?.length) handlers.onActions(event.actions);
      if (event?.done) {
        settled = true;
        handlers.onDone(conversationId);
      }
    },
    onRefused: (code) => {
      if (settled && code === "unreachable") return;
      handlers.onError(new DanError(code, code));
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
    if (plan.actions.length) handlers.onActions(plan.actions);
    if (plan.rows) rememberImport(plan.rows);
    handlers.onDone(input.conversationId || "mock-conversation");
  };
  timer = setTimeout(step, 30);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
