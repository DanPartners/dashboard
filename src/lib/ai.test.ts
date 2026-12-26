import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aiFieldMissing,
  attachmentAllowed,
  attachmentType,
  cancelAiChange,
  chatButtonShown,
  clearAiKey,
  confirmAiChange,
  createAiMemory,
  IMPORT_TOOL,
  keyLast4,
  loadDraftImport,
  LOW_CONFIDENCE,
  lowConfidence,
  mcpShopUrl,
  missingPrice,
  needsSetup,
  onAiSettings,
  plannedReply,
  probeAi,
  readImport,
  readSettings,
  resetAiForTests,
  saveAiKey,
  SAMPLE_IMPORT,
  streamChat,
  testAiKey,
  type AiAction, actionWords } from "./ai";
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
    const cloud = cloudAnswering({ testAiKey: { ok: false, message: "The provider refused that key.", code: "key_refused" } });
    const typed = await testAiKey("https://cloud.test", "token", { provider: "openai", apiKey: "typed-key-0000", model: "m" }, cloud.fetchImpl);
    expect(typed).toEqual({ ok: false, message: "The provider refused that key.", code: "key_refused" });
    expect(cloud.sent[0]?.variables).toEqual({ provider: "openai", apiKey: "typed-key-0000", model: "m" });
    await testAiKey("https://cloud.test", "token", null, cloud.fetchImpl);
    expect(cloud.sent[1]?.variables).toEqual({});
  });

  it("shows the chat button only on Dan Pro with the shop's own key saved (DAN-164)", () => {
    const saved = readSettings({ provider: "openai", model: "a-model", last4: "WXYZ", configured: true });
    const none = readSettings({});
    expect(chatButtonShown(true, saved)).toBe(true);
    expect(chatButtonShown(true, none)).toBe(false);
    expect(chatButtonShown(false, saved)).toBe(false);
    // Not read yet: no button until the settings say there is a key.
    expect(chatButtonShown(true, null)).toBe(false);
  });

  it("tells the chat button when the key is saved or removed (DAN-164)", async () => {
    const heard: boolean[] = [];
    const stop = onAiSettings((settings) => heard.push(settings.configured));
    const saving = cloudAnswering({ setAiKey: { provider: "openai", model: "a-model", last4: "WXYZ", configured: true } });
    await saveAiKey("https://cloud.test", "token", { provider: "openai", apiKey: "key-WXYZ", model: "a-model" }, saving.fetchImpl);
    const clearing = cloudAnswering({ clearAiKey: true });
    await clearAiKey("https://cloud.test", "token", clearing.fetchImpl);
    expect(heard).toEqual([true, false]);
    // Stopped listening: nothing more is heard.
    stop();
    await clearAiKey("https://cloud.test", "token", clearing.fetchImpl);
    expect(heard).toEqual([true, false]);
  });

  it("tells nobody when the cloud refuses the key (DAN-164)", async () => {
    const heard: boolean[] = [];
    const stop = onAiSettings((settings) => heard.push(settings.configured));
    const refusing = vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: "no", extensions: { code: "invalid" } }] }), { status: 200, headers: { "content-type": "application/json" } }));
    await expect(saveAiKey("https://cloud.test", "token", { provider: "openai", apiKey: "key-WXYZ", model: "a-model" }, refusing)).rejects.toBeTruthy();
    expect(heard).toEqual([]);
    stop();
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
    // A change waits for Confirm: the reply says what Confirm would do.
    expect(sold.actions).toEqual([
      { tool: "set_sold_out", ok: true, summary: "Mark 12 Salt and pepper chicken wings sold out.", pendingId: "pending" },
    ]);
    expect(sold.deltas.join("")).toContain("Tap Confirm");
    expect(sold.confirmed).toMatchObject({ ok: true, summary: "Marked 12 Salt and pepper chicken wings sold out.", pendingId: null });
    expect(plannedReply("Import my menu", 0, "en").deltas.join("")).toContain("Attach a photo");
    const imported = plannedReply("Import my menu", 1, "en");
    expect(imported.actions[0]).toMatchObject({ tool: IMPORT_TOOL, ok: true });
    expect(imported.actions[0]?.summary).toContain("Nothing was published");
    expect(imported.rows).toHaveLength(2);
    expect(plannedReply("匯入餐牌", 1, "zh-Hant").actions[0]?.summary).toContain("草稿");
  });
});

describe("a change the chat holds", () => {
  it("confirms it with the cloud and reads what was done", async () => {
    const cloud = cloudAnswering({
      confirmAiChange: { tool: "set_sold_out", ok: true, summary: "Marked 81 Egg fried rice sold out.", pendingId: null },
    });
    const done = await confirmAiChange("https://cloud.test", "token", "chg-1", cloud.fetchImpl);
    expect(done).toEqual({ tool: "set_sold_out", ok: true, summary: "Marked 81 Egg fried rice sold out.", pendingId: null, summaryZh: null, code: null });
    expect(cloud.sent[0]?.query).toContain("confirmAiChange(id: $id) { tool ok summary summaryZh code pendingId }");
    expect(cloud.sent[0]?.variables).toEqual({ id: "chg-1" });
  });

  it("keeps a change that no longer fits as not done", async () => {
    const cloud = cloudAnswering({
      confirmAiChange: { tool: "add_item", ok: false, summary: "That number is already taken.", pendingId: null },
    });
    const done = await confirmAiChange("https://cloud.test", "token", "chg-2", cloud.fetchImpl);
    expect(done.ok).toBe(false);
    expect(done.summary).toBe("That number is already taken.");
  });

  it("cancels it with the cloud", async () => {
    const cloud = cloudAnswering({ cancelAiChange: true });
    await cancelAiChange("https://cloud.test", "token", "chg-3", cloud.fetchImpl);
    expect(cloud.sent[0]?.query).toContain("cancelAiChange(id: $id)");
    expect(cloud.sent[0]?.variables).toEqual({ id: "chg-3" });
  });

  it("in the stand-in, gives each held change an id that confirms once", async () => {
    vi.stubEnv("NEXT_PUBLIC_DAN_AI_MOCK", "1");
    vi.useFakeTimers();
    try {
      const actions: AiAction[] = [];
      let finished = false;
      streamChat(
        "https://cloud.test",
        "token",
        { conversationId: null, message: "Mark an item sold out", attachments: [], locale: "en" },
        {
          onDelta: () => undefined,
          onActions: (next) => actions.push(...next),
          onDone: () => {
            finished = true;
          },
          onError: () => undefined,
        },
      );
      await vi.runAllTimersAsync();
      expect(finished).toBe(true);
      expect(actions[0]?.pendingId).toBe("change-1");
      const done = await confirmAiChange("https://cloud.test", "token", "change-1");
      expect(done.summary).toBe("Marked 12 Salt and pepper chicken wings sold out.");
      // Asked again, it says what was done, and cancelling a change that was made is refused as made (DAN-211, text 90).
      expect((await confirmAiChange("https://cloud.test", "token", "change-1")).summary).toBe(done.summary);
      await expect(cancelAiChange("https://cloud.test", "token", "change-1")).rejects.toMatchObject({ code: "AI_CHANGE_DONE" });
      await expect(confirmAiChange("https://cloud.test", "token", "change-9")).rejects.toMatchObject({ code: "not_found" });
    } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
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

  it("does not say that the cloud has no assistant when the question was lost, and asks anew (DAN-211, text 72)", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    vi.stubGlobal("fetch", fetchImpl);
    expect(await probeAi("https://cloud.test", "token")).toBe("unknown");
    expect(await probeAi("https://cloud.test", "token")).toBe("unknown");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    // The cloud's own error is not "no assistant" either.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ errors: [{ message: "internal", extensions: { code: "internal" } }] }), { status: 200, headers: { "content-type": "application/json" } })));
    expect(await probeAi("https://cloud.test", "token")).toBe("unknown");
  });
});

describe("what a card of the assistant says, in the language on the screen (DAN-211, text 90)", () => {
  const refusal = (code: string) => `[${code}]`;
  const action = { tool: "set_sold_out", ok: true, summary: "Mark 81 Egg fried rice sold out.", pendingId: "c1" };
  it("shows the Chinese sentence on a Chinese page, and the English one where there is none", () => {
    expect(actionWords({ ...action, summaryZh: "\u5C07 81 \u86CB\u7092\u98EF\u6A19\u70BA\u552E\u7F44\u3002" }, "zh-Hant", refusal)).toBe("\u5C07 81 \u86CB\u7092\u98EF\u6A19\u70BA\u552E\u7F44\u3002");
    expect(actionWords({ ...action, summaryZh: "\u5C07" }, "en", refusal)).toBe(action.summary);
    expect(actionWords(action, "zh-Hant", refusal)).toBe(action.summary);
  });
  it("says a refusal without a Chinese sentence by its code", () => {
    expect(actionWords({ ...action, ok: false, summary: "Item 25 has no price.", code: "bad_item" }, "zh-Hant", refusal)).toBe("[bad_item]");
    expect(actionWords({ ...action, ok: false, summary: "Item 25 has no price.", code: "bad_item" }, "en", refusal)).toBe("Item 25 has no price.");
  });
});
