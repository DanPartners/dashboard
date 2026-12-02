import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "./types";

/** A browser's two stores, enough of them for the storage module. */
function fakeStore() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
}

const session = (name: string): Session => ({
  mode: "remote",
  home: "cloud",
  serverUrl: "https://cloud.example",
  token: `token-${name}`,
  shop: { id: name, name, nameZh: "", address: "", city: "", phone: "" } as Session["shop"],
  staff: { id: "o", name: "Owner", role: "owner" },
});

describe("a support session is this tab's own (DAN-62)", () => {
  let device: ReturnType<typeof fakeStore>;
  let tab: ReturnType<typeof fakeStore>;
  let storage: typeof import("./storage");

  beforeEach(async () => {
    device = fakeStore();
    tab = fakeStore();
    vi.resetModules();
    vi.stubGlobal("window", { localStorage: device, sessionStorage: tab, addEventListener: () => undefined });
    storage = await import("./storage");
  });

  it("leaves the device's own sign-in and settings untouched", () => {
    storage.writePersisted({ session: session("mine"), locale: "zh-Hant", focus: null });
    const before = device.kept.get(storage.STORAGE_KEY);

    storage.startSupport(session("theirs"), "2026-11-30T12:30:00Z");
    expect(storage.inSupport()).toBe(true);
    expect(storage.getSnapshot().session?.shop.name).toBe("theirs");
    expect(storage.getSnapshot().session?.support?.endsAt).toBe("2026-11-30T12:30:00Z");
    // What the tab saves stays in the tab: the theme it adopts, the language, the shop's details.
    storage.writePersisted({ locale: "en", lastShopName: "theirs", session: { ...session("theirs"), token: "token-again" } });
    expect(storage.getSnapshot().locale).toBe("en");
    expect(storage.getSnapshot().session?.token).toBe("token-again");
    expect(storage.getSnapshot().session?.support?.endsAt).toBe("2026-11-30T12:30:00Z");
    expect(device.kept.get(storage.STORAGE_KEY)).toBe(before);
  });

  it("ends when the tab signs out, and the tab is the device's again", () => {
    storage.writePersisted({ session: session("mine"), locale: "zh-Hant" });
    storage.startSupport(session("theirs"), "2026-11-30T12:30:00Z");
    // Signing out of a support session must not sign the device out, nor unlock its focus.
    storage.writePersisted({ session: null, focus: null });
    expect(storage.inSupport()).toBe(false);
    expect(tab.kept.has(storage.SUPPORT_KEY)).toBe(false);
    expect(storage.getSnapshot().session?.shop.name).toBe("mine");
    expect(storage.getSnapshot().locale).toBe("zh-Hant");
  });

  it("carries on after a reload of the tab, and is not there in a new one", async () => {
    storage.startSupport(session("theirs"), "2026-11-30T12:30:00Z");
    vi.resetModules();
    const reloaded = await import("./storage");
    expect(reloaded.getSnapshot().session?.shop.name).toBe("theirs");
    // Another tab has its own tab storage: empty.
    vi.resetModules();
    vi.stubGlobal("window", { localStorage: device, sessionStorage: fakeStore(), addEventListener: () => undefined });
    const other = await import("./storage");
    expect(other.inSupport()).toBe(false);
    expect(other.getSnapshot().session).toBeNull();
  });

  it("ignores anything in tab storage that is not a support session", async () => {
    tab.kept.set(storage.SUPPORT_KEY, JSON.stringify({ session: session("planted") }));
    vi.resetModules();
    const fresh = await import("./storage");
    expect(fresh.inSupport()).toBe(false);
  });
});

describe("what a device saved before DAN-93", () => {
  let device: ReturnType<typeof fakeStore>;
  let tab: ReturnType<typeof fakeStore>;

  beforeEach(() => {
    device = fakeStore();
    tab = fakeStore();
    vi.resetModules();
    vi.stubGlobal("window", { localStorage: device, sessionStorage: tab, addEventListener: () => undefined });
  });

  it("opens a tablet locked to a view as locked to the orders board, with the new-order sound on", async () => {
    device.kept.set("dan.v1", JSON.stringify({ version: 1, focus: { position: "view", view: "kitchen" }, kitchenStations: ["wok"], sounds: { counter: false, kitchen: true } }));
    const storage = await import("./storage");
    const saved = storage.getSnapshot();
    expect(saved.focus).toEqual({ position: "board" });
    expect(saved.soundMuted).toBe(false);
    expect("kitchenStations" in saved).toBe(false);
    expect("sounds" in saved).toBe(false);
  });

  it("reads a support tab's old view lock as locked to the orders board", async () => {
    tab.kept.set("dan.support", JSON.stringify({ session: { ...session("theirs"), support: { endsAt: "2026-11-30T12:30:00Z" } }, saved: { focus: { position: "pass" } } }));
    const storage = await import("./storage");
    expect(storage.getSnapshot().focus).toEqual({ position: "board" });
  });
});
