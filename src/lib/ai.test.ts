import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aiFieldMissing,
  attachmentAllowed,
  attachmentType,
  createAiMemory,
  IMPORT_TOOL,
  keyLast4,
  loadDraftImport,
  LOW_CONFIDENCE,
  lowConfidence,
  mcpShopUrl,
  missingPrice,
  needsSetup,
  plannedReply,
  probeAi,
  readImport,
  readSettings,
  resetAiForTests,
  saveAiKey,
  SAMPLE_IMPORT,
  testAiKey,
} from "./ai";
import { DanError } from "./errors";

afterEach(() => {
  resetAiForTests();
  vi.unstubAllGlobals();
});

/** A cloud that answers every GraphQL call with `data`, and keeps what was sent. */
function cloudAnswering(data: unknown) {
  const sent: { query: string; variables: Record<string, unknown> }[] = [];
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(JSON.stringify({ data }), { status: 200, headers: { "content-type": "application/json" } });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, sent };
}

describe("the assistant's address and key", () => {
  it("builds the shop MCP address on the cloud the owner is signed in to", () => {
    expect(mcpShopUrl("https://cloud.dan.partners")).toBe("https://cloud.dan.partners/mcp/shop");
    expect(mcpShopUrl("https://cloud.dan.partners/")).toBe("https://cloud.dan.partners/mcp/shop");
  });

  it("reads the cloud's settings: lower-case providers and the last 4 only", () => {
    expect(keyLast4("  test-key-1234 ")).toBe("1234");
    expect(readSettings({ provider: "openai", model: "a-model", last4: "abcdWXYZ", configured: true })).toEqual({
      provider: "openai",
      model: "a-model",
      last4: "WXYZ",
      configured: true,
    });
    // A provider this dashboard does not know is not shown as one, nor is the old upper case.
    expect(readSettings({ provider: "OTHER", configured: false }).provider).toBeNull();
    expect(readSettings({ provider: "OPENAI" }).provider).toBeNull();
  });

  it("does not keep the key in the stand-in, only the last 4", () => {
    const memory = createAiMemory("empty");
    memory.settings = readSettings({ provider: "anthropic", model: "a-model", last4: keyLast4("test-key-1234"), configured: true });
    expect(memory.settings.last4).toBe("1234");
    expect(JSON.stringify(memory)).not.toContain("test-key-1234");
    expect(createAiMemory("saved").settings).toMatchObject({ configured: true, last4: "9f3a", provider: "openai" });
  });

  it("saves the key with its model, and the model is sent as typed", async () => {
    const cloud = cloudAnswering({ setAiKey: { provider: "google", model: "a-model", last4: "WXYZ", configured: true } });
    const saved = await saveAiKey("https://cloud.test", "token", { provider: "google", apiKey: " key-abcdWXYZ ", model: " a-model " }, cloud.fetchImpl);
    expect(saved).toEqual({ provider: "google", model: "a-model", last4: "WXYZ", configured: true });
    expect(cloud.sent[0]?.query).toContain("$model: String!");
    expect(cloud.sent[0]?.variables).toEqual({ provider: "google", apiKey: "key-abcdWXYZ", model: "a-model" });
  });

  it("tests a typed key as typed, and the saved one when none is typed", async () => {
    const cloud = cloudAnswering({ testAiKey: { ok: false, message: "The provider refused that key." } });
    const typed = await testAiKey("https://cloud.test", "token", { provider: "openai", apiKey: "typed-key-0000", model: "m" }, cloud.fetchImpl);
    expect(typed).toEqual({ ok: false, message: "The provider refused that key." });
    expect(cloud.sent[0]?.variables).toEqual({ provider: "openai", apiKey: "typed-key-0000", model: "m" });
    await testAiKey("https://cloud.test", "token", null, cloud.fetchImpl);
    expect(cloud.sent[1]?.variables).toEqual({});
  });

  it("knows the chat needs setup for a missing key or model", () => {
    expect(needsSetup("AI_KEY_REQUIRED")).toBe(true);
    expect(needsSetup("AI_MODEL_REQUIRED")).toBe(true);
    expect(needsSetup("provider")).toBe(false);
  });
});

describe("attachments", () => {
  it("takes what the cloud reads, and names a type the browser left out", () => {
    expect(attachmentAllowed("image/jpeg", "menu.jpg")).toBe(true);
    expect(attachmentAllowed("application/pdf", "menu.pdf")).toBe(true);
    expect(attachmentAllowed("text/plain", "menu.txt")).toBe(true);
    expect(attachmentAllowed("image/gif", "menu.gif")).toBe(false);
    expect(attachmentAllowed("image/heic", "menu.heic")).toBe(false);
    expect(attachmentType("", "MENU.JPG")).toBe("image/jpeg");
    expect(attachmentType("image/jpg", "menu.jpg")).toBe("image/jpeg");
    expect(attachmentType("", "menu.heic")).toBe("");
  });
});

describe("imported draft flags", () => {
  it("flags a low confidence and a missing price, and leaves a sure line", () => {
    expect(lowConfidence(0.42)).toBe(true);
    expect(lowConfidence(LOW_CONFIDENCE)).toBe(false);
    expect(lowConfidence(null)).toBe(false);
    expect(missingPrice(null)).toBe(true);
    // A free dish is a price the owner chose, not a missing one.
    expect(missingPrice(0)).toBe(false);
    expect(missingPrice(780)).toBe(false);
    expect(SAMPLE_IMPORT.map((row) => ({ low: lowConfidence(row.confidence), missing: missingPrice(row.pricePence) }))).toEqual([
      { low: false, missing: false },
      { low: true, missing: true },
    ]);
  });

  it("reads a cloud import and keeps a missing price missing", () => {
    const read = readImport({
      id: "import-1",
      createdAt: "2026-12-07T10:00:00Z",
      sourceName: "menu.jpg",
      status: "draft",
      items: [
        { id: "row-1", categoryEn: "Soups", categoryZh: "湯", number: 4, nameEn: "Wonton soup", nameZh: "雲吞湯", description: "", pricePence: null, confidence: 0.5 },
        { nameEn: "No id, dropped" },
      ],
    });
    expect(read?.items).toHaveLength(1);
    expect(read?.items[0]).toMatchObject({ pricePence: null, confidence: 0.5, number: 4 });
  });

  it("shows the newest draft, not a published or discarded one", async () => {
    const cloud = cloudAnswering({
      menuImports: [
        { id: "import-3", status: "published", items: [] },
        { id: "import-2", status: "draft", items: [{ id: "row-1", nameEn: "Wings", pricePence: 780 }] },
        { id: "import-1", status: "draft", items: [] },
      ],
    });
    const found = await loadDraftImport("https://cloud.test", "token", cloud.fetchImpl);
    expect(found).not.toBe("unsupported");
    expect(found && found !== "unsupported" ? found.id : null).toBe("import-2");
  });
});

describe("the stand-in replies", () => {
  it("answers the three prompts, and an attached menu, with the cloud's tool names", () => {
    expect(plannedReply("How did we do today?", 0, "en").deltas.join("")).toContain("12 orders");
    const sold = plannedReply("Mark an item sold out", 0, "en");
    expect(sold.actions).toEqual([{ tool: "set_sold_out", ok: true, summary: "Marked Salt and pepper chicken wings sold out" }]);
    expect(plannedReply("Import my menu", 0, "en").deltas.join("")).toContain("Attach a photo");
    const imported = plannedReply("Import my menu", 1, "en");
    expect(imported.actions[0]).toMatchObject({ tool: IMPORT_TOOL, ok: true });
    expect(imported.actions[0]?.summary).toContain("Nothing was published");
    expect(imported.rows).toHaveLength(2);
    expect(plannedReply("匯入餐牌", 1, "zh-Hant").actions[0]?.summary).toContain("草稿");
  });
});

describe("a cloud without the assistant", () => {
  it("tells a missing field from a real refusal", () => {
    expect(aiFieldMissing(new DanError("bad_response", "Cannot query field aiSettings"))).toBe(true);
    expect(aiFieldMissing(new DanError("GRAPHQL_VALIDATION_FAILED", "no"))).toBe(true);
    expect(aiFieldMissing(new DanError("AI_KEY_REQUIRED", "no"))).toBe(false);
    expect(aiFieldMissing(new DanError("AI_MODEL_REQUIRED", "no"))).toBe(false);
    expect(aiFieldMissing(new DanError("not_in_plan", "no"))).toBe(false);
    expect(aiFieldMissing(new DanError("unauthorized", "no"))).toBe(false);
    expect(aiFieldMissing(new DanError("unreachable", "no"))).toBe(false);
  });

  it("hides the assistant when the cloud cannot read aiSettings, and shows it when the cloud answers", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: "Cannot query field aiSettings" }] }), { status: 400 }));
    vi.stubGlobal("fetch", fetchImpl);
    expect(await probeAi("https://cloud.test", "token")).toBe("off");
    expect(await probeAi("https://cloud.test", "token")).toBe("off");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    resetAiForTests();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ data: { aiSettings: { provider: "google", model: "a-model", last4: "1234", configured: true } } }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    expect(await probeAi("https://cloud.test", "token")).toBe("live");
  });
});
