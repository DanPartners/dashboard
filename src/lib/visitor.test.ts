import { describe, expect, it } from "vitest";
import { demoInLink, isVisitor, VISITOR_SECTIONS, withoutDemo } from "./visitor";
import type { Session } from "./types";

describe("a demo shop's visitor (DAN-111)", () => {
  it("is a sign-in with the demo role", () => {
    const base = { mode: "remote", serverUrl: "https://cloud.test", token: "t", shop: { id: "s", name: "S", nameZh: "", address: "", city: "", phone: "" } } as const;
    expect(isVisitor({ ...base, staff: { id: "demo", name: "Demo visitor", role: "demo" } } as Session)).toBe(true);
    expect(isVisitor({ ...base, staff: { id: "owner", name: "Mei", role: "owner" } } as Session)).toBe(false);
    expect(isVisitor(null)).toBe(false);
  });

  it("reads the demo a link names, Takoyaki Party for ?demo=1, and nothing that is not an address", () => {
    expect(demoInLink("?demo=pearl-party")).toBe("pearl-party");
    expect(demoInLink("?demo=Golden-Dragon")).toBe("golden-dragon");
    expect(demoInLink("?demo=1")).toBe("demo");
    expect(demoInLink("?demo=true")).toBe("demo");
    expect(demoInLink("")).toBeNull();
    expect(demoInLink("?demo=")).toBeNull();
    expect(demoInLink("?demo=../admin")).toBeNull();
    expect(demoInLink("?demo=-x")).toBeNull();
  });

  it("may open Account, where Leave the demo is, besides the settings to look at (DAN-161)", () => {
    expect(VISITOR_SECTIONS).toEqual(["shop", "ordering", "tables", "account"]);
  });
});

describe("a demo link counts once (DAN-211, text 73)", () => {
  it("takes the demo out of the address and keeps the rest", () => {
    expect(withoutDemo("?demo=pearl-party")).toBe("");
    expect(withoutDemo("?demo=1&tab=open")).toBe("?tab=open");
    expect(withoutDemo("?tab=open")).toBe("?tab=open");
    expect(withoutDemo("")).toBe("");
    expect(demoInLink(withoutDemo("?demo=pearl-party"))).toBeNull();
  });
});
