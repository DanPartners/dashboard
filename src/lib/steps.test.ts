import { describe, expect, it } from "vitest";
import { orderKinds } from "./create-order";
import { stepAfter, stepBefore, stepInHash, stepPlace } from "./steps";

describe("a flow one section at a time (DAN-77)", () => {
  const steps = ["items", "details", "pay"] as const;

  it("goes on and back one step at a time", () => {
    expect(stepAfter(steps, "items")).toBe("details");
    expect(stepAfter(steps, "pay")).toBeNull();
    expect(stepBefore(steps, "pay")).toBe("details");
    expect(stepBefore(steps, "items")).toBeNull();
  });

  it("says where a step stands", () => {
    expect(stepPlace(steps, "details")).toEqual({ n: 2, total: 3 });
    expect(stepPlace(["items", "pay"], "pay")).toEqual({ n: 2, total: 2 });
  });

  it("reads the step from the page's address, and only a step of this flow", () => {
    expect(stepInHash(steps, "#pay")).toBe("pay");
    expect(stepInHash(steps, "")).toBeNull();
    expect(stepInHash(steps, "#settings")).toBeNull();
  });
});

describe("the kinds of a manual order (DAN-78, DAN-91)", () => {
  it("follow the shop's way of service: Eat in or Takeaway for table service, Collection otherwise, and never delivery", () => {
    // Eat in first: it is what a new order starts on.
    expect(orderKinds(true)).toEqual(["eat_in", "collection"]);
    expect(orderKinds(false)).toEqual(["collection"]);
  });
});
