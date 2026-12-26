import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followPlan, onPlan, PLAN_RETRY_MS, planNow, tellPlan } from "./plan-store";
import { BASIC_PLAN, readPlan } from "./plans";

const PRO = readPlan({ plan: "PRO", features: [{ feature: "BOOKINGS", unlocked: true, built: true }] });

describe("the plan every part of the page reads (DAN-211, text 47)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stays unknown when it cannot be read, and is asked for again every half minute until it is", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("no line")).mockRejectedValueOnce(new Error("no line")).mockResolvedValue(PRO);
    const heard = vi.fn();
    const stop = onPlan(heard);
    followPlan("a", load);
    followPlan("a", load);
    expect(planNow("a").unknown).toBe("loading");
    await vi.advanceTimersByTimeAsync(0);
    expect(load).toHaveBeenCalledTimes(1);
    expect(planNow("a").unknown).toBe("failed");
    await vi.advanceTimersByTimeAsync(PLAN_RETRY_MS);
    expect(planNow("a").unknown).toBe("failed");
    await vi.advanceTimersByTimeAsync(PLAN_RETRY_MS);
    expect(load).toHaveBeenCalledTimes(3);
    expect(planNow("a")).toEqual(PRO);
    expect(heard).toHaveBeenCalled();
    stop();
  });

  it("reads again when Dan changes it, keeps a plan it knows through a bad line, and forgets it for another sign-in", async () => {
    const load = vi.fn().mockResolvedValueOnce(PRO).mockRejectedValueOnce(new Error("no line")).mockResolvedValue(BASIC_PLAN);
    followPlan("b", load);
    await vi.advanceTimersByTimeAsync(0);
    expect(planNow("b").plan).toBe("PRO");
    tellPlan();
    await vi.advanceTimersByTimeAsync(0);
    expect(planNow("b")).toEqual(PRO);
    await vi.advanceTimersByTimeAsync(PLAN_RETRY_MS);
    expect(planNow("b")).toEqual(BASIC_PLAN);
    expect(planNow("c").unknown).toBe("loading");
  });
});
