import { describe, expect, it } from "vitest";
import { BASIC_PLAN, featureState, PRO_FEATURES, readPlan } from "./plans";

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
