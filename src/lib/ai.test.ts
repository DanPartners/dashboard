import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aiFieldMissing,
  createAiMemory,
  keyLast4,
  LOW_CONFIDENCE,
  lowConfidence,
  mcpShopUrl,
  missingPrice,
  plannedReply,
  probeAi,
  publishImported,
  readSettings,
  resetAiForTests,
  SAMPLE_IMPORT,
} from "./ai";
import { DanError } from "./errors";
import type { MenuItem, NewMenuItem } from "./types";

afterEach(() => {
  resetAiForTests();
  vi.unstubAllGlobals();
});

describe("the assistant's address and key", () => {
  it("builds the shop MCP address on the cloud the owner is signed in to", () => {
    expect(mcpShopUrl("https://cloud.dan.partners")).toBe("https://cloud.dan.partners/mcp/shop");
    expect(mcpShopUrl("https://cloud.dan.partners/")).toBe("https://cloud.dan.partners/mcp/shop");
  });

  it("keeps only the last 4 characters of a key", () => {
    expect(keyLast4("  test-key-1234 ")).toBe("1234");
    expect(readSettings({ provider: "OPENAI", model: " ", keyLast4: "abcdWXYZ", configured: true })).toEqual({
      provider: "OPENAI",
      model: " ",
      keyLast4: "WXYZ",
      configured: true,
    });
    // A provider this dashboard does not know is not shown as one.
    expect(readSettings({ provider: "OTHER", configured: false }).provider).toBeNull();
  });

  it("does not keep the key in the stand-in, only the last 4", () => {
    const memory = createAiMemory("empty");
    const saved = readSettings({ provider: "ANTHROPIC", model: "", keyLast4: keyLast4("test-key-1234"), configured: true });
    memory.settings = saved;
    expect(memory.settings.keyLast4).toBe("1234");
    expect(JSON.stringify(memory)).not.toContain("test-key-1234");
    expect(createAiMemory("saved").settings).toMatchObject({ configured: true, keyLast4: "9f3a", provider: "OPENAI" });
  });
});

describe("imported draft flags", () => {
  it("flags a low confidence and a missing price, and leaves a sure line", () => {
    expect(lowConfidence(0.42)).toBe(true);
    expect(lowConfidence(LOW_CONFIDENCE)).toBe(false);
    expect(lowConfidence(null)).toBe(false);
    expect(missingPrice(null)).toBe(true);
    expect(missingPrice(0)).toBe(true);
    expect(missingPrice(780)).toBe(false);
    expect(SAMPLE_IMPORT.map((row) => ({ low: lowConfidence(row.confidence), missing: missingPrice(row.pricePence) }))).toEqual([
      { low: false, missing: false },
      { low: true, missing: true },
    ]);
  });
});

describe("the stand-in replies", () => {
  it("answers the three prompts, and an attached menu", () => {
    expect(plannedReply("How did we do today?", 0, "en").deltas.join("")).toContain("12 orders");
    const sold = plannedReply("Mark an item sold out", 0, "en");
    expect(sold.actions.map((action) => action.label)).toEqual(["Marked Salt and pepper chicken wings sold out"]);
    expect(plannedReply("Import my menu", 0, "en").deltas.join("")).toContain("Attach a photo");
    const imported = plannedReply("Import my menu", 1, "en");
    expect(imported.actions[0]?.label).toBe("Draft ready, review in Menu");
    expect(imported.rows).toHaveLength(2);
    expect(plannedReply("匯入餐牌", 1, "zh-Hant").actions[0]?.label).toContain("餐牌");
  });
});

describe("a cloud without the assistant", () => {
  it("tells a missing field from a real refusal", () => {
    expect(aiFieldMissing(new DanError("bad_response", "Cannot query field aiSettings"))).toBe(true);
    expect(aiFieldMissing(new DanError("GRAPHQL_VALIDATION_FAILED", "no"))).toBe(true);
    expect(aiFieldMissing(new DanError("AI_KEY_REQUIRED", "no"))).toBe(false);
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
          JSON.stringify({ data: { aiSettings: { provider: "GOOGLE", model: "", keyLast4: "1234", configured: true } } }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    expect(await probeAi("https://cloud.test", "token")).toBe("live");
  });
});

describe("publishing an imported draft", () => {
  it("updates a line the cloud already has, creates one it does not, and leaves a line with no price", async () => {
    const updated: string[] = [];
    const created: NewMenuItem[] = [];
    const client = {
      async updateMenuItem(id: string) {
        updated.push(id);
        return { id } as MenuItem;
      },
      async createMenuItem(input: NewMenuItem) {
        created.push(input);
        return { id: "new" } as MenuItem;
      },
    };
    const left = await publishImported(
      client,
      [
        { id: "item-1", nameEn: "Wings", nameZh: "雞翼", pricePence: 780, confidence: 0.91 },
        { id: null, nameEn: "Noodles", nameZh: "", pricePence: 650, confidence: 0.4 },
        { id: null, nameEn: "Soup", nameZh: "湯", pricePence: null, confidence: 0.2 },
      ],
      "mains",
      12,
    );
    expect(updated).toEqual(["item-1"]);
    expect(created).toEqual([{ number: 12, categoryId: "mains", nameEn: "Noodles", nameZh: "Noodles", pricePence: 650, draft: false }]);
    expect(left.map((row) => row.nameEn)).toEqual(["Soup"]);
  });
});
