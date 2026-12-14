import { describe, expect, it } from "vitest";
import { linkFrom, OFFLINE_AFTER_MS } from "./cloud-light";

describe("the Dan cloud light (DAN-94, DAN-154)", () => {
  it("is connected while the shop is up", () => {
    expect(linkFrom({ up: true, everUp: true, downForMs: 0 })).toBe("connected");
  });

  it("says Reconnecting… for the first 10 seconds of a drop, then Disconnected", () => {
    expect(OFFLINE_AFTER_MS).toBe(10_000);
    expect(linkFrom({ up: false, everUp: true, downForMs: 0 })).toBe("reconnecting");
    expect(linkFrom({ up: false, everUp: true, downForMs: 1_000 })).toBe("reconnecting");
    expect(linkFrom({ up: false, everUp: true, downForMs: 9_999 })).toBe("reconnecting");
    expect(linkFrom({ up: false, everUp: true, downForMs: 10_000 })).toBe("offline");
  });

  it("says Connecting… before the first connection, and Disconnected after 10 seconds without one", () => {
    expect(linkFrom({ up: false, everUp: false, downForMs: 0 })).toBe("checking");
    expect(linkFrom({ up: false, everUp: false, downForMs: 9_999 })).toBe("checking");
    expect(linkFrom({ up: false, everUp: false, downForMs: 10_000 })).toBe("offline");
  });
});
