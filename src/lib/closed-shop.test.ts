import { describe, expect, it } from "vitest";
import { DEFAULT_BOARD } from "./board";
import { closedWords, ordersToFinish } from "./closed-shop";
import { copyFor, english, type CopyKey } from "./i18n";
import type { Order } from "./types";

const order = (status: Order["status"], column: string | null = null) => ({ status, column }) as Order;
const chinese = (key: CopyKey) => copyFor("zh-Hant", key);

describe("the closed shop's orders (DAN-264)", () => {
  it("counts what is in New, Preparing and Ready, and nothing that is done or cancelled", () => {
    expect(ordersToFinish(DEFAULT_BOARD, [order("new"), order("preparing"), order("ready"), order("completed"), order("cancelled")])).toBe(3);
    expect(ordersToFinish(DEFAULT_BOARD, [order("completed"), order("cancelled")])).toBe(0);
    // Where the ticket sits is what counts.
    expect(ordersToFinish(DEFAULT_BOARD, [order("ready", "completed")])).toBe(0);
  });

  it("says how many orders are still to finish", () => {
    expect(closedWords(english, "en", 2, 0)).toBe("Closed to new orders. 2 orders still to finish.");
    expect(closedWords(english, "en", 1, 0)).toBe("Closed to new orders. 1 order still to finish.");
    expect(closedWords(chinese, "zh-Hant", 2, 0)).toBe("已停止接單。還有 2 張單未完成。");
    expect(closedWords(chinese, "zh-Hant", 1, 0)).toBe("已停止接單。還有 1 張單未完成。");
  });

  it("names the bank transfers that wait, alone or beside the orders", () => {
    expect(closedWords(english, "en", 0, 1)).toBe("Closed to new orders. 1 bank transfer still to check.");
    expect(closedWords(english, "en", 0, 3)).toBe("Closed to new orders. 3 bank transfers still to check.");
    expect(closedWords(english, "en", 2, 1)).toBe("Closed to new orders. 2 orders still to finish. 1 bank transfer still to check.");
    expect(closedWords(chinese, "zh-Hant", 0, 1)).toBe("已停止接單。還有 1 筆銀行轉賬待核對。");
    expect(closedWords(chinese, "zh-Hant", 2, 1)).toBe("已停止接單。還有 2 張單未完成。還有 1 筆銀行轉賬待核對。");
  });

  it("says only that it is closed when nothing is left", () => {
    expect(closedWords(english, "en", 0, 0)).toBe("Closed to new orders.");
    expect(closedWords(chinese, "zh-Hant", 0, 0)).toBe("已停止接單。");
  });
});
