import { describe, expect, it } from "vitest";
import { BASIC_PLAN, FAILED_PLAN, featureState, LOADING_PLAN, planNoticeWords, PRO_FEATURES, readPlan } from "./plans";

describe("plans (DAN-109)", () => {
  it("locks every Pro feature on Dan Basic, the demo's plan and a cloud from before plans", () => {
    for (const feature of PRO_FEATURES) expect(featureState(BASIC_PLAN, feature)).toBe("locked");
    expect(featureState(null, "BOOKINGS")).toBe("locked");
    expect(BASIC_PLAN.bannerLimit).toBe(1);
    expect(BASIC_PLAN.videoBanners).toBe(false);
  });

  it("unlocks every feature on Dan Pro, each Coming soon until it is built", () => {
    const pro = readPlan({ plan: "PRO", bannerLimit: null, videoBanners: true, features: PRO_FEATURES.map((feature) => ({ feature, unlocked: true, built: false })) });
    for (const feature of PRO_FEATURES) expect(featureState(pro, feature)).toBe("soon");
    const built = readPlan({ plan: "PRO", features: [{ feature: "REPORTS", unlocked: true, built: true }] });
    expect(featureState(built, "REPORTS")).toBe("open");
    expect(featureState(built, "BOOKINGS")).toBe("locked");
  });

  it("reads only what it knows from the cloud, and Basic from anything odd", () => {
    const odd = readPlan({ plan: "GOLD", features: [{ feature: "TELEPORT", unlocked: true, built: true }, null] });
    expect(odd.plan).toBe("BASIC");
    expect(odd.features.map((entry) => entry.feature)).toEqual([...PRO_FEATURES]);
    expect(odd.features.every((entry) => !entry.unlocked)).toBe(true);
    expect(readPlan(undefined)).toEqual(BASIC_PLAN);
  });
});

describe("the shop's own address (DAN-121)", () => {
  it("is open on Dan Pro once built, and locked on Basic", () => {
    const pro = readPlan({ plan: "PRO", features: [{ feature: "OWN_ADDRESS", unlocked: true, built: true }] });
    expect(featureState(pro, "OWN_ADDRESS")).toBe("open");
    const basic = readPlan({ plan: "BASIC", features: [{ feature: "OWN_ADDRESS", unlocked: false, built: true }] });
    expect(featureState(basic, "OWN_ADDRESS")).toBe("locked");
  });
});

describe("the assistant (DAN-140, DAN-144)", () => {
  it("is one of Dan Pro's fifteen features, by the cloud's name", () => {
    expect(PRO_FEATURES).toContain("SHOP_ASSISTANT");
    expect(PRO_FEATURES).toHaveLength(15);
  });

  it("is open on Dan Pro and locked on Basic", () => {
    const pro = readPlan({ plan: "PRO", features: [{ feature: "SHOP_ASSISTANT", unlocked: true, built: true }] });
    expect(featureState(pro, "SHOP_ASSISTANT")).toBe("open");
    const basic = readPlan({ plan: "BASIC", features: [{ feature: "SHOP_ASSISTANT", unlocked: false, built: true }] });
    expect(featureState(basic, "SHOP_ASSISTANT")).toBe("locked");
  });

  it("follows the feature, not the plan's name: switched off for one Pro shop, it is locked there", () => {
    const off = readPlan({ plan: "PRO", features: [{ feature: "SHOP_ASSISTANT", unlocked: false, built: true }] });
    expect(featureState(off, "SHOP_ASSISTANT")).toBe("locked");
  });
});

describe("menus by time of day (DAN-166)", () => {
  it("is one of Dan Pro's features, by the cloud's name", () => {
    expect(PRO_FEATURES).toContain("TIMED_MENUS");
  });

  it("is open on Dan Pro and locked on Basic", () => {
    const pro = readPlan({ plan: "PRO", features: [{ feature: "TIMED_MENUS", unlocked: true, built: true }] });
    expect(featureState(pro, "TIMED_MENUS")).toBe("open");
    const basic = readPlan({ plan: "BASIC", features: [{ feature: "TIMED_MENUS", unlocked: false, built: true }] });
    expect(featureState(basic, "TIMED_MENUS")).toBe("locked");
  });

  it("is not built on a cloud from before it, which says nothing of it", () => {
    const before = readPlan({ plan: "PRO", features: [{ feature: "STOCK_COUNTS", unlocked: true, built: true }] });
    expect(before.features.find((entry) => entry.feature === "TIMED_MENUS")).toEqual({ feature: "TIMED_MENUS", unlocked: false, built: false });
  });
});

describe("a change of plan and a plan that is not known (DAN-211, text 47)", () => {
  it("locks nothing until the plan is known", () => {
    for (const plan of [LOADING_PLAN, FAILED_PLAN]) for (const feature of PRO_FEATURES) expect(featureState(plan, feature)).toBe("open");
    expect(LOADING_PLAN.unknown).toBe("loading");
    expect(FAILED_PLAN.unknown).toBe("failed");
    expect(readPlan({ plan: "PRO" }).unknown).toBeUndefined();
  });

  it("reads the notice, and none from a cloud that sends none", () => {
    expect(readPlan({ plan: "BASIC" }).notice).toBeNull();
    expect(readPlan({ plan: "BASIC", planNotice: { at: "2026-12-26", to: "BASIC", timedMenus: true, stockCounts: false, tableCalls: false } }).notice).toEqual({ to: "BASIC", timedMenus: true, stockCounts: false, tableCalls: false });
    expect(readPlan({ plan: "BASIC", planNotice: { to: "GOLD" } }).notice).toBeNull();
  });

  it("says only what is true for the shop", () => {
    const notice = (to: "BASIC" | "PRO", timedMenus: boolean, stockCounts: boolean, tableCalls = false) => planNoticeWords({ to, timedMenus, stockCounts, tableCalls });
    expect(notice("BASIC", true, true)).toBe("planNowBasicBoth");
    expect(notice("BASIC", true, false)).toBe("planNowBasicTimed");
    expect(notice("BASIC", false, true)).toBe("planNowBasicCounts");
    expect(notice("BASIC", false, false, true)).toBe("planNowBasic");
    expect(notice("PRO", true, true, true)).toBe("planNowProCalls");
    expect(notice("PRO", true, true, false)).toBe("planNowPro");
  });
});
