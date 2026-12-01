import { describe, expect, it } from "vitest";
import { staffPins } from "./staff-pins";

describe("where staff PINs work (DAN-79)", () => {
  const cloud = { mode: "remote", home: "cloud" } as const;

  it("needs the shop server for a shop that lives in the cloud", () => {
    expect(staffPins(cloud, { on: false, ownMachine: false })).toBe("needs_server");
    expect(staffPins(cloud, { on: true, ownMachine: false })).toBe("works");
  });

  it("counts a shop set up on its own machine as having one", () => {
    expect(staffPins(cloud, { on: false, ownMachine: true })).toBe("works");
  });

  it("says nothing until the cloud has answered", () => {
    expect(staffPins(cloud, null)).toBe("unknown");
    expect(staffPins(null, null)).toBe("unknown");
  });

  it("works on a tablet at the shop's own machine, and in the demo", () => {
    expect(staffPins({ mode: "remote" }, null)).toBe("works");
    expect(staffPins({ mode: "demo" }, null)).toBe("works");
  });
});
