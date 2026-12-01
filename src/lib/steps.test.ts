import { describe, expect, it } from "vitest";
import { needsDetails, orderSteps } from "./create-order";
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

describe("the steps of a new order (DAN-77)", () => {
  it("takes a walk-in in two: the items, then the bill", () => {
    expect(orderSteps("counter", "collection")).toEqual(["items", "pay"]);
    expect(needsDetails("counter", "collection")).toBe(false);
  });

  it("asks for details only when the order needs them", () => {
    // A delivery needs an address, a phone order a name and number, eating in a table.
    expect(orderSteps("counter", "delivery")).toEqual(["items", "details", "pay"]);
    expect(orderSteps("phone", "collection")).toEqual(["items", "details", "pay"]);
    expect(orderSteps("counter", "eat_in")).toEqual(["items", "details", "pay"]);
  });
});
