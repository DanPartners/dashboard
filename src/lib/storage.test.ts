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
    storage.writePersisted({ locale: "en", session: { ...session("theirs"), token: "token-again" } });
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

  it("ends without a word on the sign-in page: that is for the device's own (DAN-256)", () => {
    storage.startSupport(session("theirs"), "2026-11-30T12:30:00Z");
    storage.writePersisted({ session: null, signedOut: "theirs" });
    expect(storage.inSupport()).toBe(false);
    expect(storage.getSnapshot().session).toBeNull();
    expect(storage.getSnapshot().signedOut).toBeNull();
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

  it("keeps the kitchen stations this screen shows, as ids, and no more than a kitchen has (DAN-133)", async () => {
    const storage = await import("./storage");
    expect(storage.getSnapshot().screenStations).toEqual([]);
    expect(storage.normalizePersisted({ screenStations: ["s1", 2, "s2"] }).screenStations).toEqual(["s1", "s2"]);
    expect(storage.normalizePersisted({ screenStations: "s1" }).screenStations).toEqual([]);
    expect(storage.normalizePersisted({ screenStations: Array.from({ length: 12 }, (_, index) => `s${index}`) }).screenStations).toHaveLength(8);
  });

  it("keeps whether this device shows the board's completed column, once someone has chosen (DAN-225)", async () => {
    const storage = await import("./storage");
    expect(storage.getSnapshot().completed).toBeNull();
    expect(storage.normalizePersisted({ completed: "hidden" }).completed).toBe("hidden");
    expect(storage.normalizePersisted({ completed: "yes" }).completed).toBeNull();
    storage.writePersisted({ completed: "shown" });
    expect(storage.normalizePersisted(JSON.parse(device.kept.get(storage.STORAGE_KEY)!)).completed).toBe("shown");
    // Before, a device saved only whether it was hidden: true was chosen, and false was also what nobody had chosen.
    expect(storage.normalizePersisted({ hideCompleted: true }).completed).toBe("hidden");
    expect(storage.normalizePersisted({ hideCompleted: false }).completed).toBeNull();
  });

  it("keeps what an owner hid of the first day on this device, and nothing that is not a name (DAN-220)", async () => {
    const storage = await import("./storage");
    expect(storage.getSnapshot().leftHidden).toBeNull();
    storage.writePersisted({ leftHidden: "shop-1:connect_card" });
    expect(storage.normalizePersisted(JSON.parse(device.kept.get(storage.STORAGE_KEY)!)).leftHidden).toBe("shop-1:connect_card");
    expect(storage.normalizePersisted({}).leftHidden).toBeNull();
    for (const wrong of [true, 3, {}, "x".repeat(201)]) expect(storage.normalizePersisted({ leftHidden: wrong }).leftHidden).toBeNull();
  });

  it("keeps which shop's sign-in ended on this device, through a reload, until somebody signs in (DAN-256)", async () => {
    const storage = await import("./storage");
    expect(storage.getSnapshot().signedOut).toBeNull();
    storage.writePersisted({ session: null, signedOut: "shop-1" });
    expect(storage.normalizePersisted(JSON.parse(device.kept.get(storage.STORAGE_KEY)!)).signedOut).toBe("shop-1");
    storage.writePersisted({ session: session("mine"), signedOut: null });
    expect(storage.normalizePersisted(JSON.parse(device.kept.get(storage.STORAGE_KEY)!)).signedOut).toBeNull();
    for (const wrong of [true, 3, {}, "x".repeat(201)]) expect(storage.normalizePersisted({ signedOut: wrong }).signedOut).toBeNull();
  });

  it("prints on accept only once this device is switched to (DAN-107)", async () => {
    const storage = await import("./storage");
    expect(storage.getSnapshot().printOnAccept).toBe(false);
    expect(storage.normalizePersisted({ printOnAccept: true }).printOnAccept).toBe(true);
    expect(storage.normalizePersisted({ printOnAccept: "yes" }).printOnAccept).toBe(false);
  });

  it("reads a support tab's old view lock as locked to the orders board", async () => {
    tab.kept.set("dan.support", JSON.stringify({ session: { ...session("theirs"), support: { endsAt: "2026-11-30T12:30:00Z" } }, saved: { focus: { position: "pass" } } }));
    const storage = await import("./storage");
    expect(storage.getSnapshot().focus).toEqual({ position: "board" });
  });
});

describe("what a device saved before DAN-94", () => {
  let device: ReturnType<typeof fakeStore>;

  beforeEach(() => {
    device = fakeStore();
    vi.resetModules();
    vi.stubGlobal("window", { localStorage: device, sessionStorage: fakeStore(), addEventListener: () => undefined });
  });

  /** An old `dan.v1` with this sign-in, and what came with it then. */
  async function savedBefore(saved: Record<string, unknown> | null) {
    device.kept.set(
      "dan.v1",
      JSON.stringify({
        version: 1,
        session: saved,
        recentServers: ["http://192.168.1.20:2283"],
        lastCloudUrl: "https://cloud.dan.partners",
        lastShopName: "goldendragon",
        lastWay: "server",
        locale: "zh-Hant",
      }),
    );
    return import("./storage");
  }

  it("reads a sign-in to a shop server by its address as signed out", async () => {
    const storage = await savedBefore({ ...session("machine"), home: undefined, serverUrl: "http://192.168.1.20:2283", cloudUrl: "https://cloud.dan.partners" });
    expect(storage.getSnapshot().session).toBeNull();
    // The rest of what the device saved stays.
    expect(storage.getSnapshot().locale).toBe("zh-Hant");
  });

  it("reads a staff member's PIN sign-in as signed out, at a shop server or in the cloud", async () => {
    const counter = { id: "staff_amy", name: "Amy", role: "counter" };
    expect((await savedBefore({ ...session("cloud"), staff: counter })).getSnapshot().session).toBeNull();
    vi.resetModules();
    expect((await savedBefore({ ...session("machine"), home: undefined, staff: counter })).getSnapshot().session).toBeNull();
  });

  it("keeps the owner's sign-in in the cloud, and a demo shop's visitor's (DAN-111)", async () => {
    expect((await savedBefore(session("mine"))).getSnapshot().session?.shop.name).toBe("mine");
    vi.resetModules();
    const visitor = { ...session("Takoyaki Party"), staff: { id: "demo", name: "Demo visitor", role: "demo" } };
    expect((await savedBefore(visitor)).getSnapshot().session?.staff.role).toBe("demo");
  });

  it("reads the demo that ran in this browser as signed out, and forgets its shop (DAN-111)", async () => {
    const demo = { mode: "demo", serverUrl: null, token: "dan-demo-token", shop: session("demo").shop, staff: { id: "owner", name: "Mei", role: "owner" } };
    device.kept.set("dan.v1", JSON.stringify({ version: 1, session: demo, demoState: { version: 1, items: [] }, locale: "zh-Hant" }));
    const storage = await import("./storage");
    expect(storage.getSnapshot().session).toBeNull();
    expect("demoState" in storage.getSnapshot()).toBe(false);
    expect(storage.getSnapshot().locale).toBe("zh-Hant");
  });

  it("drops the shop server's addresses and how the device last signed in, for good with the next save", async () => {
    const storage = await savedBefore(session("mine"));
    const saved = storage.getSnapshot();
    for (const gone of ["recentServers", "lastCloudUrl", "lastShopName", "lastWay"]) expect(gone in saved).toBe(false);
    storage.writePersisted({ locale: "en" });
    const written = JSON.parse(device.kept.get(storage.STORAGE_KEY)!) as Record<string, unknown>;
    for (const gone of ["recentServers", "lastCloudUrl", "lastShopName", "lastWay"]) expect(gone in written).toBe(false);
    expect(written.session).toMatchObject({ home: "cloud", shop: { name: "mine" } });
  });

  it("reads storage it cannot use as nothing saved", async () => {
    const storage = await import("./storage");
    expect(storage.normalizePersisted(null)).toEqual(storage.EMPTY_PERSISTED);
    expect(storage.normalizePersisted({ session: { mode: "remote", home: "cloud" } }).session).toBeNull();
  });
});

describe("the side menu on a tablet or desktop", () => {
  let device: ReturnType<typeof fakeStore>;

  beforeEach(() => {
    device = fakeStore();
    vi.resetModules();
    vi.stubGlobal("window", { localStorage: device, sessionStorage: fakeStore(), addEventListener: () => undefined });
  });

  it("keeps the side menu as this device left it across a reload, once someone has chosen (DAN-225)", async () => {
    let storage = await import("./storage");
    expect(storage.getSnapshot().menu).toBeNull();
    expect(storage.normalizePersisted({ menu: "yes" }).menu).toBeNull();
    // Before, a device saved only whether it was collapsed: true was chosen, and false was also what nobody had chosen.
    expect(storage.normalizePersisted({ menuCollapsed: true }).menu).toBe("folded");
    expect(storage.normalizePersisted({ menuCollapsed: false }).menu).toBeNull();

    storage.writePersisted({ menu: "folded" });
    expect(JSON.parse(device.kept.get(storage.STORAGE_KEY) ?? "{}").menu).toBe("folded");
    // A reload reads the device's storage afresh.
    vi.resetModules();
    storage = await import("./storage");
    expect(storage.getSnapshot().menu).toBe("folded");

    storage.writePersisted({ menu: "open" });
    vi.resetModules();
    storage = await import("./storage");
    expect(storage.getSnapshot().menu).toBe("open");
  });
});

describe("the dashboard's first language (DAN-231)", () => {
  let storage: typeof import("./storage");
  beforeEach(async () => {
    vi.resetModules();
    vi.unstubAllGlobals();
    storage = await import("./storage");
  });

  it("is Traditional Chinese on a device whose first language is any kind of Chinese", () => {
    for (const tag of ["zh", "zh-HK", "zh-Hant-TW", "zh-CN", "zh_Hans", "yue", "yue-Hant-HK", "ZH-hk"]) expect(storage.deviceLocale(tag)).toBe("zh-Hant");
    for (const tag of ["en-GB", "ja", "zhx", "", undefined, null]) expect(storage.deviceLocale(tag)).toBe("en");
  });

  it("reads the website's mark, and ignores any other value", () => {
    expect(storage.langInLink("?lang=zh")).toBe("zh-Hant");
    expect(storage.langInLink("?demo=1&lang=en")).toBe("en");
    for (const search of ["", "?lang=zh-Hant", "?lang=fr", "?lang="]) expect(storage.langInLink(search)).toBeNull();
  });

  it("a choice always wins; an English nobody chose follows the device", () => {
    expect(storage.normalizePersisted({ locale: "en", localeChosen: true }, "zh-Hant").locale).toBe("en");
    expect(storage.normalizePersisted({ locale: "zh-Hant" }, "en")).toMatchObject({ locale: "zh-Hant", localeChosen: true });
    expect(storage.normalizePersisted({ locale: "en" }, "zh-Hant")).toMatchObject({ locale: "zh-Hant", localeChosen: false });
    expect(storage.normalizePersisted(null, "zh-Hant").locale).toBe("zh-Hant");
    expect(storage.normalizePersisted({}).locale).toBe("en");
  });
});

describe("a device that opens the dashboard for the first time (DAN-231)", () => {
  const open = async (search: string, languages: string[], saved?: object) => {
    const device = fakeStore();
    if (saved) device.kept.set("dan.v1", JSON.stringify(saved));
    vi.resetModules();
    const replaced: string[] = [];
    vi.stubGlobal("window", {
      localStorage: device,
      sessionStorage: fakeStore(),
      addEventListener: () => undefined,
      location: { search, pathname: "/shop/orders", hash: "" },
      navigator: { languages, language: languages[0] },
      history: { state: null, replaceState: (_state: unknown, _title: string, url: string) => void replaced.push(url) },
    });
    const storage = await import("./storage");
    return { storage, device, replaced };
  };

  it("starts in the device's Chinese without saving it as a choice", async () => {
    const { storage, device } = await open("", ["zh-HK", "en-GB"]);
    expect(storage.getSnapshot()).toMatchObject({ locale: "zh-Hant", localeChosen: false });
    expect(device.kept.size).toBe(0);
    // Only the first language counts.
    expect((await open("", ["en-GB", "zh-HK"])).storage.getSnapshot().locale).toBe("en");
  });

  it("starts in the website's language, keeps it as the choice, and takes the mark out of the address", async () => {
    const { storage, replaced } = await open("?demo=1&lang=zh", ["en-GB"]);
    expect(storage.getSnapshot().locale).toBe("zh-Hant");
    storage.adoptLinkLanguage();
    expect(storage.getSnapshot()).toMatchObject({ locale: "zh-Hant", localeChosen: true });
    expect(replaced).toEqual(["/shop/orders?demo=1"]);
  });

  it("a choice made by hand wins over the link, whose mark still goes", async () => {
    const { storage, replaced } = await open("?lang=zh", ["zh-HK"], { version: 1, locale: "en", localeChosen: true });
    expect(storage.getSnapshot().locale).toBe("en");
    storage.adoptLinkLanguage();
    expect(storage.getSnapshot().locale).toBe("en");
    expect(replaced).toEqual(["/shop/orders"]);
  });
});
