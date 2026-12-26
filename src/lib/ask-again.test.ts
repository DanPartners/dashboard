import { describe, expect, it } from "vitest";
import { ASK_AGAIN_MS, lostCall, waitBeforeAsking } from "./ask-again";
import { DanError } from "./errors";
import { NotKnownError } from "./graphql-client";

describe("asking again by itself (DAN-211, text 72)", () => {
  it("asks again when no answer came, or a broken one, or the cloud had an error", () => {
    expect(lostCall(new DanError("unreachable", "x"))).toBe(true);
    expect(lostCall(new DanError("timeout", "x"))).toBe(true);
    expect(lostCall(new DanError("internal", "internal"))).toBe(true);
    expect(lostCall(new DanError("bad_response", "x"))).toBe(true);
    expect(lostCall(new TypeError("Failed to fetch"))).toBe(true);
  });

  it("does not go on asking when the cloud refused", () => {
    expect(lostCall(new DanError("unauthorized", "x"))).toBe(false);
    expect(lostCall(new DanError("forbidden", "x"))).toBe(false);
    expect(lostCall(new DanError("shop_stopped", "x"))).toBe(false);
    // A cloud that does not know the question says so: that is an answer.
    expect(lostCall(new NotKnownError("bad_response", "x"))).toBe(false);
  });

  it("never asks more than once in three seconds, and at once when the last question is older", () => {
    expect(waitBeforeAsking(10_000, 10_000)).toBe(ASK_AGAIN_MS);
    expect(waitBeforeAsking(10_000, 11_000)).toBe(2_000);
    expect(waitBeforeAsking(10_000, 13_000)).toBe(0);
    expect(waitBeforeAsking(10_000, 60_000)).toBe(0);
    // A clock that went back does not make the page wait longer than the pace.
    expect(waitBeforeAsking(10_000, 5_000)).toBe(ASK_AGAIN_MS);
  });
});
