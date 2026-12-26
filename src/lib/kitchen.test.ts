import { describe, expect, it } from "vitest";
import { lineMade, untaken } from "./kitchen";
import { delayChoices, isLate, MAX_STATIONS, minutesWaiting, newTickets, onKitchen, otherStations, pickedStations, stationProblem, tellKitchen, ticketKey, type KitchenStation, type KitchenTicket } from "./kitchen";

const wok: KitchenStation = { id: "s1", name: "Wok", categories: ["c-noodles"] };
const fryer: KitchenStation = { id: "s2", name: "Fryer", categories: ["c-snacks"] };
const pass: KitchenStation = { id: "s3", name: "Pass", categories: [] };

const ticket = (over: Partial<KitchenTicket> = {}): KitchenTicket => ({
  orderId: "o1",
  number: 12,
  stationId: "s1",
  since: "2026-12-08T12:00:00.000Z",
  source: "online",
  fulfilment: "collection",
  table: null,
  notes: "",
  changed: false,
  dishesChanged: false,
  noteChanged: false,
  tableChanged: false,
  ageCheck: false,
  lines: [],
  stations: [
    { stationId: "s1", name: "Wok", done: false },
    { stationId: "s2", name: "Fryer", done: true },
  ],
  ...over,
});

const at = (iso: string) => Date.parse(iso);

describe("a ticket's wait", () => {
  it("counts whole minutes from when the order reached the kitchen", () => {
    expect(minutesWaiting(ticket(), at("2026-12-08T12:00:30Z"))).toBe(0);
    expect(minutesWaiting(ticket(), at("2026-12-08T12:14:59Z"))).toBe(14);
    // A device clock a little behind the cloud's never shows a wait below nothing.
    expect(minutesWaiting(ticket(), at("2026-12-08T11:59:00Z"))).toBe(0);
  });

  it("is late once it has waited longer than the owner's delay", () => {
    expect(isLate(ticket(), 15, at("2026-12-08T12:15:00Z"))).toBe(false);
    expect(isLate(ticket(), 15, at("2026-12-08T12:15:01Z"))).toBe(true);
    expect(isLate(ticket(), 1, at("2026-12-08T12:01:01Z"))).toBe(true);
    expect(isLate(ticket({ since: "" }), 15, at("2026-12-08T13:00:00Z"))).toBe(false);
  });
});

describe("the stations a screen shows", () => {
  it("keeps the ones the shop still has, in the owner's order", () => {
    expect(pickedStations(["s3", "s1", "gone"], [wok, fryer, pass]).map((station) => station.id)).toEqual(["s1", "s3"]);
    expect(pickedStations([], [wok, fryer])).toEqual([]);
  });

  it("names the other stations on the order, and which are done", () => {
    expect(otherStations(ticket())).toEqual([{ stationId: "s2", name: "Fryer", done: true }]);
    expect(otherStations(ticket({ stations: [{ stationId: "s1", name: "Wok", done: false }] }))).toEqual([]);
  });
});

describe("new tickets", () => {
  it("are the ones not on the screen before, one per order and station", () => {
    const known = new Set([ticketKey(ticket())]);
    const fresh = ticket({ orderId: "o2", number: 13 });
    const sameOrderOtherStation = ticket({ stationId: "s2" });
    expect(newTickets(known, [ticket(), fresh, sameOrderOtherStation])).toEqual([fresh, sameOrderOtherStation]);
    expect(ticketKey(ticket())).toBe("o1:s1");
  });
});

describe("a station before it is saved", () => {
  it("needs a name of up to 24 characters, its own", () => {
    expect(stationProblem({ name: "  ", categories: ["c"] }, false, [])).toBe("kitchenStationNameNeeded");
    expect(stationProblem({ name: "x".repeat(25), categories: ["c"] }, false, [])).toBe("kitchenStationNameNeeded");
    expect(stationProblem({ name: "鑊".repeat(24), categories: ["c"] }, false, [])).toBeNull();
    expect(stationProblem({ name: " wok ", categories: ["c"] }, false, [wok])).toBe("errStationNameTaken");
    // Saving a station under its own name is not taking another's.
    expect(stationProblem({ id: "s1", name: "WOK", categories: ["c"] }, false, [wok])).toBeNull();
  });

  it("makes chosen categories, or whole orders for a pass", () => {
    expect(stationProblem({ name: "Grill", categories: [] }, false, [])).toBe("kitchenChooseCategory");
    expect(stationProblem({ name: "Pass", categories: [] }, true, [])).toBeNull();
  });

  it("is one of at most 8", () => {
    const eight = Array.from({ length: MAX_STATIONS }, (_, index) => ({ id: `s${index}`, name: `Station ${index}`, categories: [] }));
    expect(stationProblem({ name: "Ninth", categories: [] }, true, eight)).toBe("kitchenStationsFull");
    expect(stationProblem({ id: "s0", name: "Renamed", categories: [] }, true, eight)).toBeNull();
  });
});

describe("the delay's choices", () => {
  it("are the usual ones, with the shop's own added when it is another", () => {
    expect(delayChoices(15)).toContain(15);
    expect(delayChoices(15)).not.toContain(17);
    expect(delayChoices(17)).toEqual([5, 10, 15, 17, 20, 25, 30, 40, 45, 60, 75, 90]);
    expect(Math.max(...delayChoices(15))).toBe(90);
  });
});

describe("the live channel's settings", () => {
  it("tells every kitchen screen, until it stops listening", () => {
    let heard = 0;
    const stop = onKitchen(() => {
      heard += 1;
    });
    tellKitchen();
    stop();
    tellKitchen();
    expect(heard).toBe(1);
  });
});

describe("categories that nobody takes (DAN-211, text 37)", () => {
  const categories = [
    { id: "c-noodles", nameEn: "Noodles", nameZh: "麵", sort: 1 },
    { id: "c-snacks", nameEn: "Snacks", nameZh: "小食", sort: 2 },
    { id: "c-hotpot", nameEn: "Hotpot", nameZh: "煲仔", sort: 3 },
    { id: "c-sets", nameEn: "Sets", nameZh: "套餐", sort: 4 },
    { id: "c-empty", nameEn: "Empty", nameZh: "空", sort: 5 },
  ];
  const item = (categoryId: string, kind: "item" | "set" = "item", draft = false) => ({ categoryId, kind, draft });
  const items = [item("c-noodles"), item("c-snacks"), item("c-hotpot"), item("c-sets", "set")];

  it("names a category with dishes that no station makes", () => {
    expect(untaken([wok, fryer], categories, items).map((category) => category.id)).toEqual(["c-hotpot"]);
  });
  it("names none when a station takes whole orders, and none without stations", () => {
    expect(untaken([wok, pass], categories, items)).toEqual([]);
    expect(untaken([], categories, items)).toEqual([]);
  });
  it("leaves out a category of set meals only, an empty one, and one of drafts only", () => {
    expect(untaken([wok], categories, [item("c-noodles"), item("c-sets", "set"), item("c-hotpot", "item", true)])).toEqual([]);
  });
});

describe("a line this station has made (DAN-211, text 37)", () => {
  it("has a tick only when the whole of it was made", () => {
    expect(lineMade({ qty: 2, made: 2 })).toBe(true);
    expect(lineMade({ qty: 2, made: 1 })).toBe(false);
    expect(lineMade({ qty: 1, made: 0 })).toBe(false);
  });
});
