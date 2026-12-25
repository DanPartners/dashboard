import { describe, expect, it } from "vitest";
import { addonNotes, amountLabel, billCharges, categoryExtras, checkAddons, checkOptions, checkTargets, itemExtras, percentText, plusPence, pruneAddons, signedPence } from "./addons";
import { draftKey, mergeDraft, priceSlip } from "./create-order";
import { MockDanServer } from "./testing/mock-server";
import { applyEdit, lineChanges } from "./order-edit";
import { lineDetail, lineSignature, lineTotal, price, promoAgain, promoOff, share, type Channel } from "./pricing";
import { createSeedState } from "./testing/seed";
import { billLines, lineDetails } from "./ticket";
import type { Addon, CreateOrderLine, MenuItem, OptionGroup } from "./types";

/**
 * The same cases, with the same figures, as the shop's rules' own tests in
 * `src/pricing.rs` (the dan-server crate). The cloud decides every bill;
 * these prove the demo and the previews work it out the same way.
 */

const choice = (id: string, name: string, pricePence: number) => ({ id, nameEn: name, nameZh: name, pricePence, allergens: [] });
const RICE_OPTIONS: OptionGroup[] = [
  { id: "size", nameEn: "Size", nameZh: "大小", kind: "one", choices: [choice("regular", "Regular", 0), choice("large", "Large", 150)] },
  { id: "extras", nameEn: "Extras", nameZh: "加料", kind: "any", choices: [choice("chilli", "Extra chilli", 0), choice("egg", "Extra egg", 80), choice("no-peas", "No peas", -20)] },
];
/** The demo menu, where egg fried rice (81, £3.90) comes in two sizes and takes extras. */
function menu(): MenuItem[] {
  return createSeedState(new Date("2026-11-27T12:00:00Z")).items.map((item) => (item.number === 81 ? { ...item, options: RICE_OPTIONS } : item));
}
const addon = (id: string, scope: Addon["scope"], kind: Addon["kind"], value: number, more: Partial<Addon> = {}): Addon => ({
  id,
  nameEn: id,
  nameZh: id,
  scope,
  level: scope === "bill" ? "bill" : "category",
  targets: [],
  kind,
  value,
  auto: false,
  required: false,
  channels: "both",
  ...more,
});
const wanted = (number: number, qty: number, options: string[], addons?: string[]): CreateOrderLine => ({ number, qty, options, ...(addons ? { addons } : {}) });
const code = (run: () => unknown) => {
  try {
    run();
    return "ok";
  } catch (error) {
    return (error as { code?: string }).code ?? "?";
  }
};

describe("what an order comes to, by the server's rule", () => {
  it("rounds a percentage to the nearest penny, half away from nothing", () => {
    expect(share(1_000, 1_000)).toBe(100);
    // 10% of £3.95 is 39.5p: 40p on, 40p off.
    expect(share(395, 1_000)).toBe(40);
    expect(share(395, -1_000)).toBe(-40);
    // 12.5% of £10.03 is 125.375p.
    expect(share(1_003, 1_250)).toBe(125);
    expect(share(1_004, 1_250)).toBe(126);
    expect(share(0, 1_000)).toBe(0);
    expect(share(1, 4_999)).toBe(0);
    expect(share(1, 5_000)).toBe(1);
    expect(share(2_147_483_647, 10_000)).toBe(2_147_483_647);
  });

  it("adds options to the dish, and a choose-one group takes its first when none is named", () => {
    const items = menu();
    expect(items.find((item) => item.number === 81)!.pricePence).toBe(390);
    const plain = price([wanted(81, 2, [])], undefined, items, [], "local");
    expect(plain.lines[0].unitPricePence).toBe(390);
    expect(plain.lines[0].options!.map((option) => option.choiceId)).toEqual(["regular"]);
    expect(plain.totalPence).toBe(780);
    // Large, with an extra egg and no peas: 390 + 150 + 80 - 20, each.
    const dressed = price([wanted(81, 2, ["no-peas", "large", "egg"])], undefined, items, [], "local");
    const line = dressed.lines[0];
    expect(line.unitPricePence).toBe(600);
    expect(dressed.totalPence).toBe(1_200);
    // Recorded in the dish's own order, with what each added.
    expect(line.options!.map((option) => [option.choiceId, option.pricePence])).toEqual([
      ["large", 150],
      ["egg", 80],
      ["no-peas", -20],
    ]);
    expect(line.options![0].groupEn).toBe("Size");
    expect(lineDetail(line)).toBe("Large, Extra egg, No peas");
    expect(lineSignature(line)).toBe("81|egg,large,no-peas|");
    expect(lineSignature(line)).not.toBe(lineSignature(plain.lines[0]));

    const refused = (options: string[], number: number, from = items) => code(() => price([wanted(number, 1, options)], undefined, from, [], "local"));
    expect(refused(["regular", "large"], 81)).toBe("bad_options");
    expect(refused(["extra-large"], 81)).toBe("bad_options");
    // A dish with no options takes none.
    expect(refused(["large"], 1)).toBe("bad_options");
    // A choice cannot take a dish below nothing.
    const cheap = items.map((item) => (item.number === 81 ? { ...item, pricePence: 10 } : item));
    expect(refused(["no-peas"], 81, cheap)).toBe("invalid");
  });

  it("charges an add-on on a dish for each of the dish, or as a share of the line", () => {
    const all = [addon("box", "item", "fixed", 10), addon("half", "item", "percent", -5_000)];
    const priced = price([wanted(81, 3, ["large"], ["box", "half"])], undefined, menu(), all, "local");
    const sold = priced.lines[0];
    // Three large rice at £5.40: a box each (30p), and half off the dishes (£8.10).
    expect(sold.unitPricePence).toBe(540);
    expect(sold.addons!.map((applied) => [applied.id, applied.amountPence])).toEqual([
      ["box", 30],
      ["half", -810],
    ]);
    expect(lineTotal(sold)).toBe(1_620 + 30 - 810);
    expect(priced.totalPence).toBe(840);
    expect(lineDetail(sold)).toBe("Large, box, half");
  });

  it("works add-ons on the bill out on the lines, not on each other", () => {
    const all = [addon("service", "bill", "percent", 1_000), addon("offer", "bill", "percent", -1_000), addon("bag", "bill", "fixed", 10)];
    // Duck (1180) and two rice with egg (470 each) is 2120.
    const priced = price([wanted(1, 1, []), wanted(81, 2, ["egg"])], ["service", "offer", "bag"], menu(), all, "local");
    expect(priced.addons.map((applied) => [applied.id, applied.amountPence])).toEqual([
      ["service", 212],
      ["offer", -212],
      ["bag", 10],
    ]);
    expect(priced.totalPence).toBe(2_130);
    expect(priced.addons[0]).toMatchObject({ kind: "percent", value: 1_000 });
  });

  it("never takes a bill, or a dish, below nothing", () => {
    const all = [addon("five-off", "bill", "fixed", -500), addon("all-off", "bill", "percent", -10_000), addon("bag", "bill", "fixed", 10), addon("free", "item", "fixed", -1_000)];
    // One rice at £3.90: £5 off stops at £3.90 off; 100% off then has nothing left; the bag still costs.
    const priced = price([wanted(81, 1, [], [])], ["five-off", "all-off", "bag"], menu(), all, "local");
    expect(priced.addons.map((applied) => applied.amountPence)).toEqual([-390, 0, 10]);
    expect(priced.totalPence).toBe(10);
    const dish = price([wanted(81, 1, [], ["free"])], [], menu(), all, "local");
    expect(dish.lines[0].addons![0].amountPence).toBe(-390);
    expect(lineTotal(dish.lines[0])).toBe(0);
    expect(dish.totalPence).toBe(0);
  });

  it("always applies required add-ons, and of the rest the ticked ones, or the defaults", () => {
    const all = [
      addon("service", "bill", "percent", 1_000, { required: true, auto: true }),
      addon("bag", "bill", "fixed", 10, { auto: true }),
      addon("tip", "bill", "fixed", 100),
      addon("staff", "bill", "percent", -2_000, { channels: "local" }),
      addon("web-fee", "bill", "fixed", 25, { channels: "online", required: true, auto: true }),
    ];
    const applied = (ticked: string[] | undefined, channel: Channel) => price([wanted(81, 1, [])], ticked, menu(), all, channel).addons.map((entry) => entry.id);
    // Nothing named: the required one and the ones ticked by default, for that kind of order.
    expect(applied(undefined, "local")).toEqual(["service", "bag"]);
    expect(applied(undefined, "online")).toEqual(["service", "bag", "web-fee"]);
    // Named: exactly those, and the required ones whatever was named.
    expect(applied(["tip"], "local")).toEqual(["service", "tip"]);
    expect(applied([], "local")).toEqual(["service"]);
    expect(applied([], "online")).toEqual(["service", "web-fee"]);
    expect(applied(["staff", "bag"], "local")).toEqual(["service", "bag", "staff"]);
    // A customer cannot give themselves the staff discount, and nobody can name one that is not there.
    expect(code(() => applied(["staff"], "online"))).toBe("bad_addon");
    expect(code(() => applied(["web-fee"], "local"))).toBe("bad_addon");
    expect(code(() => applied(["nothing"], "local"))).toBe("bad_addon");
  });

  it("needs a dish that is on sale, in a sensible quantity", () => {
    const items = menu();
    const refused = (lines: CreateOrderLine[], from = items) => code(() => price(lines, undefined, from, [], "local"));
    expect(refused([])).toBe("invalid");
    expect(refused([wanted(81, 0, [])])).toBe("invalid");
    expect(refused([wanted(81, 100, [])])).toBe("invalid");
    expect(refused([wanted(9_999, 1, [])])).toBe("unknown_item");
    expect(refused([wanted(81, 1, [])], items.map((item) => ({ ...item, soldOut: true })))).toBe("sold_out");
    expect(refused(Array.from({ length: 201 }, () => wanted(81, 1, [])))).toBe("invalid");
  });
});

describe("the owner's add-ons and a dish's options, checked as the server checks them", () => {
  it("tidies add-ons, and refuses one with no name, no amount or a borrowed id", () => {
    const tidy = checkAddons([addon(" service ", "bill", "percent", 1_000, { nameEn: " Service charge ", nameZh: "", required: true }), addon("bag", "bill", "fixed", 10, { nameEn: "", nameZh: "膠袋" })]);
    expect(tidy[0]).toMatchObject({ id: "service", nameEn: "Service charge", nameZh: "Service charge", auto: true, required: true });
    expect(tidy[1].nameEn).toBe("膠袋");
    const refused = (list: Addon[]) => code(() => checkAddons(list));
    expect(refused([addon("a", "bill", "fixed", 0)])).toBe("addons_amount");
    expect(refused([addon("a", "bill", "fixed", 100_001)])).toBe("addons_amount");
    expect(refused([addon("a", "bill", "percent", -10_001)])).toBe("addons_amount");
    expect(refused([addon("a", "bill", "percent", -10_000)])).toBe("ok");
    expect(refused([addon("A b", "bill", "fixed", 10)])).toBe("addons_ids");
    expect(refused([addon("a", "bill", "fixed", 10), addon("a", "bill", "fixed", 20)])).toBe("addons_ids");
    expect(refused([addon("a", "bill", "fixed", 10, { nameEn: " ", nameZh: "" })])).toBe("addons_name");
    expect(refused([addon("a", "bill", "fixed", 10, { nameEn: "x".repeat(41) })])).toBe("addons_name");
    expect(refused(Array.from({ length: 101 }, (_, n) => addon(`a${n}`, "bill", "fixed", 10)))).toBe("addons_size");
  });

  it("ticks a discount by default when the owner says so, and a charge only when it is required (DAN-288)", () => {
    const [bag, tip, offer, service] = checkAddons([
      addon("bag", "bill", "fixed", 10, { auto: true }),
      addon("tip", "bill", "percent", 1_250, { auto: true }),
      addon("offer", "bill", "percent", -500, { auto: true }),
      addon("service", "bill", "percent", 1_000, { required: true }),
    ]);
    expect([bag.auto, tip.auto]).toEqual([false, false]);
    expect([offer.auto, service.auto]).toEqual([true, true]);
  });

  it("refuses options that could take a dish below nothing, and any on a set meal", () => {
    const dish = { kind: "item" as const, pricePence: 390 };
    expect(checkOptions(dish, RICE_OPTIONS)).toHaveLength(2);
    expect(checkOptions(dish, [])).toEqual([]);
    const refused = (item: { kind: "item" | "set"; pricePence: number }, groups: OptionGroup[]) => code(() => checkOptions(item, groups));
    expect(refused({ kind: "set", pricePence: 1_240 }, RICE_OPTIONS)).toBe("bad_options");
    // The cheapest size and every choice that takes off: 10 + 0 - 20 is below nothing.
    expect(refused({ kind: "item", pricePence: 10 }, RICE_OPTIONS)).toBe("bad_options");
    expect(refused(dish, [{ ...RICE_OPTIONS[0], choices: [] }])).toBe("bad_options");
    expect(refused(dish, [RICE_OPTIONS[0], { ...RICE_OPTIONS[1], id: "size" }])).toBe("bad_options");
    // A choice's id is its own within the dish, across groups too.
    expect(refused(dish, [RICE_OPTIONS[0], { ...RICE_OPTIONS[1], choices: [choice("large", "Large again", 0)] }])).toBe("bad_options");
    expect(refused(dish, [{ ...RICE_OPTIONS[0], nameEn: "", nameZh: "" }])).toBe("bad_options");
  });

  it("writes amounts the way people read them", () => {
    expect(signedPence(-200)).toBe("−£2.00");
    expect(plusPence(150)).toBe("+£1.50");
    expect(plusPence(0)).toBe("");
    expect(percentText(1_250)).toBe("12.5%");
    expect(amountLabel({ kind: "percent", value: -1_000 })).toBe("−10%");
    expect(amountLabel({ kind: "fixed", value: 10 })).toBe("+£0.10");
  });

  it("says in a word or two how a charge is used, for the Menu page's card (RK, 20 Dec 2026, DAN-177)", () => {
    // Nothing to say about one that is ticked by hand on every order.
    expect(addonNotes({ required: false, auto: false, channels: "both" })).toEqual([]);
    // Required says it once: it is always ticked by default too.
    expect(addonNotes({ required: true, auto: true, channels: "both" })).toEqual(["required"]);
    expect(addonNotes({ required: false, auto: true, channels: "online" })).toEqual(["auto", "online"]);
    expect(addonNotes({ required: false, auto: false, channels: "local" })).toEqual(["local"]);
  });
});

describe("an add-on on the bill, on a category, or on an item (DAN-86)", () => {
  const items = menu();
  const rice = items.find((item) => item.number === 81)!;
  const duck = items.find((item) => item.number === 1)!;
  const all = checkAddons([
    addon("egg", "item", "fixed", 100, { level: "item", targets: [rice.id] }),
    addon("dip", "item", "fixed", 50, { level: "category", targets: [duck.categoryId], auto: true }),
    addon("box", "item", "fixed", 10, { auto: true }),
    addon("bag", "bill", "fixed", 10),
  ]);

  it("offers an item its own extras and its category's, and no other item's", () => {
    expect(rice.categoryId).not.toBe(duck.categoryId);
    const priced = price([wanted(81, 1, [], ["box"]), wanted(1, 2, [], ["dip", "box"])], undefined, items, all, "online");
    expect(priced.lines.map((line) => line.addons?.map((entry) => [entry.id, entry.amountPence]))).toEqual([
      [["box", 10]],
      [
        ["dip", 100],
        ["box", 20],
      ],
    ]);
    expect(price([wanted(81, 1, [], ["egg", "box"])], undefined, items, all, "online").lines[0].addons?.map((entry) => entry.id)).toEqual(["egg", "box"]);
    expect(code(() => price([wanted(1, 1, [], ["egg"])], undefined, items, all, "online"))).toBe("bad_addon");
    expect(code(() => price([wanted(81, 1, [], ["dip"])], undefined, items, all, "online"))).toBe("bad_addon");
  });

  it("puts one that adds money on nothing by itself, whatever was saved before (DAN-288)", () => {
    expect(price([wanted(81, 1, []), wanted(1, 2, [])], undefined, items, all, "online").lines.map((line) => line.addons ?? [])).toEqual([[], []]);
  });

  it("sorts them by what they belong to", () => {
    expect(itemExtras(all, rice.id).map((entry) => entry.id)).toEqual(["egg"]);
    expect(itemExtras(all, duck.id)).toEqual([]);
    expect(categoryExtras(all, duck.categoryId).map((entry) => entry.id)).toEqual(["dip", "box"]);
    expect(categoryExtras(all, rice.categoryId).map((entry) => entry.id)).toEqual(["box"]);
    expect(billCharges(all).map((entry) => entry.id)).toEqual(["bag"]);
  });

  it("reads one saved before levels as an extra on every category, and the level decides the scope", () => {
    const old = checkAddons([{ ...addon("sauce", "item", "fixed", 50), level: undefined, targets: undefined } as unknown as Addon]);
    expect([old[0].level, old[0].targets]).toEqual(["category", []]);
    const tidy = checkAddons([addon("egg", "bill", "fixed", 100, { level: "item", targets: [" i-1 ", "i-1", "", "i-2"] }), addon("bag", "bill", "fixed", 10, { targets: ["c-1"] })]);
    expect([tidy[0].scope, tidy[0].targets]).toEqual(["item", ["i-1", "i-2"]]);
    expect(tidy[1].targets).toEqual([]);
    expect(code(() => checkAddons([addon("egg", "item", "fixed", 100, { level: "item" })]))).toBe("addons_targets");
  });

  it("refuses what is not in the catalog, and lets an extra go with the last thing it named", () => {
    const categories = [...new Set(items.map((item) => item.categoryId))].map((id) => ({ id }));
    expect(() => checkTargets(all, categories, items)).not.toThrow();
    expect(code(() => checkTargets(checkAddons([addon("x", "item", "fixed", 10, { level: "item", targets: [rice.categoryId] })]), categories, items))).toBe("addons_targets");
    expect(code(() => checkTargets(checkAddons([addon("x", "item", "fixed", 10, { level: "category", targets: ["nowhere"] })]), categories, items))).toBe("addons_targets");
    expect(pruneAddons(all, categories, items)).toEqual(all);
    const left = pruneAddons(
      all,
      categories.filter((category) => category.id !== duck.categoryId),
      items.filter((item) => item.id !== rice.id),
    );
    // The egg went with the rice, the dip with its category; the box is still on every category.
    expect(left.map((entry) => [entry.id, entry.targets])).toEqual([
      ["box", []],
      ["bag", []],
    ]);
  });

  it("is the same in the demo shop: saved, priced, and gone with its item", async () => {
    const server = new MockDanServer();
    const menuNow = await server.getMenu();
    const one = menuNow.items.find((item) => item.number === 81)!;
    await expect(server.updateAddons([addon("x", "item", "fixed", 10, { level: "item", targets: ["nothing"] })])).rejects.toMatchObject({ code: "addons_targets" });
    await server.updateAddons([addon("egg", "item", "fixed", 100, { level: "item", targets: [one.id] }), addon("bag", "bill", "fixed", 10)]);
    const placed = await server.createOrder({ source: "phone", fulfilment: "collection", lines: [wanted(81, 1, [], ["egg"])] });
    expect(placed.lines[0].addons?.map((entry) => entry.id)).toEqual(["egg"]);
    await expect(server.createOrder({ source: "phone", fulfilment: "collection", lines: [wanted(1, 1, [], ["egg"])] })).rejects.toMatchObject({ code: "bad_addon" });
  });
});

describe("the slip the shop builds, priced before it is sent", () => {
  const all = [
    addon("service", "bill", "percent", 1_000, { nameEn: "Service charge", required: true, auto: true }),
    addon("bag", "bill", "fixed", 10, { nameEn: "Carrier bag" }),
    addon("web", "bill", "percent", -500, { channels: "online", auto: true }),
    addon("sauce", "item", "fixed", 50, { nameEn: "Extra sauce" }),
  ];

  it("keeps the same dish taken two ways as two lines, and adds up like the server", () => {
    let slip = mergeDraft([], { number: 81, qty: 1, options: ["large", "egg"], addons: ["sauce"] });
    slip = mergeDraft(slip, { number: 81, qty: 1, options: ["egg", "large"], addons: ["sauce"] });
    slip = mergeDraft(slip, { number: 81, qty: 1, options: ["regular"], addons: [] });
    expect(slip.map((line) => line.qty)).toEqual([2, 1]);
    expect(draftKey(slip[0])).toBe("81|egg,large|sauce");

    const priced = priceSlip(slip, null, menu(), all);
    // Two large with egg at £6.20 and a sauce each, one regular; 10% service on £17.30; the online offer is not for a manual order.
    expect(priced.rows.map((row) => lineTotal(row.line!))).toEqual([1_340, 390]);
    expect(priced.addons.map((applied) => [applied.id, applied.amountPence])).toEqual([["service", 173]]);
    expect(priced.totalPence).toBe(1_903);
    expect(priced.input).toEqual({
      lines: [
        { number: 81, qty: 2, options: ["large", "egg"], addons: ["sauce"] },
        { number: 81, qty: 1, options: ["regular"], addons: [] },
      ],
      addons: ["service"],
    });
    // Ticking the bag; the required charge cannot be unticked.
    expect(priceSlip(slip, ["bag"], menu(), all).totalPence).toBe(1_913);
    expect(priceSlip(slip, [], menu(), all).billIds).toEqual(["service"]);
  });

  it("does not blank the bill when one dish has sold out since", () => {
    const items = menu().map((item) => (item.number === 1 ? { ...item, soldOut: true } : item));
    const priced = priceSlip(
      [
        { number: 1, qty: 1, options: [], addons: [] },
        { number: 81, qty: 1, options: ["regular"], addons: [] },
      ],
      [],
      items,
      [],
    );
    expect(priced.rows[0].problem?.code).toBe("sold_out");
    expect(priced.rows[1].line?.unitPricePence).toBe(390);
    expect(priced.totalPence).toBe(390);
  });

  it("sends plain lines from a shop with no options and no add-ons, as the cloud has always understood", () => {
    const plain = createSeedState(new Date("2026-11-27T12:00:00Z")).items;
    const priced = priceSlip([{ number: 81, qty: 2, options: [], addons: [] }], null, plain, []);
    expect(priced.input).toEqual({ lines: [{ number: 81, qty: 2 }] });
    expect(priced.totalPence).toBe(780);
  });
});

describe("the demo shop, with options and add-ons", () => {
  async function shop() {
    const server = new MockDanServer();
    const rice = (await server.getMenu()).items.find((item) => item.number === 81)!;
    await server.updateMenuItem(rice.id, { options: RICE_OPTIONS });
    await server.updateAddons([
      addon("service", "bill", "percent", 1_000, { nameEn: "Service charge", required: true }),
      addon("bag", "bill", "fixed", 10, { nameEn: "Carrier bag" }),
      addon("web", "bill", "percent", -500, { nameEn: "Web offer", channels: "online", auto: true }),
      addon("sauce", "item", "fixed", 50, { nameEn: "Extra sauce" }),
    ]);
    return { server, rice };
  }
  const order = { source: "phone" as const, fulfilment: "collection" as const };

  it("prices an order like the cloud, and keeps it as sold when the menu changes", async () => {
    const { server, rice } = await shop();
    expect((await server.getAddons())[0].auto).toBe(true);
    const placed = await server.createOrder({ ...order, lines: [wanted(81, 2, ["large", "egg"], ["sauce"]), { number: 81, qty: 1 }] });
    expect(placed.lines.map((line) => [line.unitPricePence, lineTotal(line)])).toEqual([
      [620, 1_340],
      [390, 390],
    ]);
    expect(placed.addons).toEqual([{ id: "service", nameEn: "Service charge", nameZh: "service", kind: "percent", value: 1_000, amountPence: 173 }]);
    expect(placed.totalPence).toBe(1_903);
    // An online order gets the web offer by default; a manual order cannot have it.
    const online = await server.createOrder({ source: "online", fulfilment: "collection", lines: [{ number: 81, qty: 1 }] });
    expect(online.addons!.map((applied) => [applied.id, applied.amountPence])).toEqual([
      ["service", 39],
      ["web", -20],
    ]);
    await expect(server.createOrder({ ...order, lines: [{ number: 81, qty: 1 }], addons: ["web"] })).rejects.toMatchObject({ code: "bad_addon" });
    await expect(server.createOrder({ ...order, lines: [wanted(81, 1, ["jumbo"])] })).rejects.toMatchObject({ code: "bad_options" });
    await expect(server.updateMenuItem((await server.getMenu()).items.find((item) => item.number === 201)!.id, { options: RICE_OPTIONS })).rejects.toMatchObject({ code: "bad_options" });

    // The owner puts the service charge and the large size up: the order already taken keeps what it was sold at.
    await server.updateAddons((await server.getAddons()).map((entry) => (entry.id === "service" ? { ...entry, value: 1_250 } : entry)));
    await server.updateMenuItem(rice.id, { options: [{ ...RICE_OPTIONS[0], choices: [choice("regular", "Regular", 0), choice("large", "Large", 200)] }, RICE_OPTIONS[1]] });
    const edited = await server.editOrder(placed.id, {
      lines: [wanted(81, 3, ["large", "egg"], ["sauce"]), wanted(81, 1, ["regular"], []), wanted(81, 1, ["large"], [])],
    });
    expect(edited.lines.map((line) => [line.unitPricePence, lineTotal(line)])).toEqual([
      [620, 2_010],
      [390, 390],
      [590, 590],
    ]);
    // 10% as it was applied, on the new dishes (2990).
    expect(edited.addons!.map((applied) => applied.amountPence)).toEqual([299]);
    expect(edited.totalPence).toBe(2_990 + 299);

    // Only afterwards, the owner takes the required charge off and puts the bag on. It is recorded.
    const swapped = await server.editOrder(placed.id, { addons: ["bag"] });
    expect(swapped.addons!.map((applied) => [applied.id, applied.amountPence])).toEqual([["bag", 10]]);
    expect(swapped.totalPence).toBe(3_000);
    expect(swapped.editCount).toBe(2);
    expect((await server.editOrder(placed.id, { addons: ["bag"] })).editCount).toBe(2);
    await expect(server.editOrder(placed.id, { addons: ["sauce"] })).rejects.toMatchObject({ code: "bad_addon" });
    const record = await server.getOrderEdits(placed.id);
    expect(record[0].lines).toEqual([
      { number: 81, nameEn: "Egg fried rice", nameZh: "蛋炒飯", detail: "Large, Extra egg, Extra sauce", beforeQty: 2, afterQty: 3 },
      { number: 81, nameEn: "Egg fried rice", nameZh: "蛋炒飯", detail: "Large", beforeQty: 0, afterQty: 1 },
    ]);
    expect(record[1].changes).toEqual([{ field: "addons", before: "Service charge", after: "Carrier bag" }]);
    expect([record[1].totalBeforePence, record[1].totalAfterPence]).toEqual([3_289, 3_000]);
  });

  it("shows what was chosen on each line, a set meal's parts, and the bill's add-ons above the total", async () => {
    const { server } = await shop();
    const placed = await server.createOrder({ ...order, lines: [wanted(81, 1, ["large"], ["sauce"]), wanted(81, 1, ["large"], ["sauce"]), wanted(81, 1, [], []), wanted(201, 1, [], ["sauce"])] });
    expect(placed.lines.map((line) => [line.number, line.qty, lineDetails(line).map((detail) => `${detail.addon ? "+ " : ""}${detail.nameEn}`)])).toEqual([
      [81, 1, ["Large", "+ Extra sauce"]],
      [81, 1, ["Large", "+ Extra sauce"]],
      [81, 1, ["Regular"]],
      // The set meal, with what was put on the set.
      [201, 1, ["+ Extra sauce"]],
    ]);
    // The set meal's parts, as the docket's quiet line under the set shows them.
    expect(placed.lines.find((line) => line.number === 201)!.components.map((part) => [part.number, part.qty])).toEqual([
      [25, 1],
      [81, 1],
      [2, 1],
      [90, 1],
    ]);
    expect(billLines(placed)).toEqual([{ id: "service", nameEn: "Service charge", nameZh: "service", rate: "10%", amount: "£2.86" }]);
  });

  it("tells one line of a dish from another in the record", () => {
    const [plain] = price([wanted(81, 1, [])], undefined, menu(), [], "local").lines;
    const [large] = price([wanted(81, 2, ["large"])], undefined, menu(), [], "local").lines;
    expect(lineChanges([plain], [plain, large]).map((change) => [change.detail, change.beforeQty, change.afterQty])).toEqual([["Large", 0, 2]]);
    expect(lineChanges([plain, large], [large])).toMatchObject([{ detail: "Regular", beforeQty: 1, afterQty: 0 }]);
    // An order from before options has no detail, and is still told apart by its dish.
    const old = { ...plain, options: undefined, addons: undefined };
    expect(applyEdit({ id: "o", number: 1, createdAt: "", source: "counter", fulfilment: "collection", status: "new", customerName: "", phone: "", address: "", notes: "", lines: [old], totalPence: 390 }, { lines: [{ number: 81, qty: 2 }] }, menu(), [], false).order.totalPence).toBe(780);
  });
});

describe("a promo code on the bill (DAN-67)", () => {
  const promo = { codeId: "c1", code: "LUNCH10", kind: "percent" as const, value: 1000, amountPence: -78 };
  it("takes its share or its amount, never more than the bill, rounded as the cloud rounds", () => {
    expect(promoOff(promo, 780)).toBe(78);
    expect(promoOff(promo, 785)).toBe(79);
    expect(promoOff({ kind: "fixed", value: 500 }, 300)).toBe(300);
    expect(promoOff({ kind: "fixed", value: 500 }, 0)).toBe(0);
    expect(promoAgain(promo, 1560)).toEqual({ ...promo, amountPence: -156 });
    expect(promoAgain(promo, 0).amountPence).toBe(0);
  });

  it("is a line after the add-ons, named Code with the code, and with its rate when it is a percentage", () => {
    const addons = [{ id: "service", nameEn: "Service charge", nameZh: "服務費", kind: "percent" as const, value: 1000, amountPence: 78 }];
    expect(billLines({ addons, promo })).toEqual([
      { id: "service", nameEn: "Service charge", nameZh: "服務費", rate: "10%", amount: "£0.78" },
      { id: "code:LUNCH10", nameEn: "Code LUNCH10", nameZh: "優惠碼 LUNCH10", rate: "10%", amount: "−£0.78" },
    ]);
    expect(billLines({ promo: { ...promo, kind: "fixed", value: 200, amountPence: -200 } })).toEqual([
      { id: "code:LUNCH10", nameEn: "Code LUNCH10", nameZh: "優惠碼 LUNCH10", rate: "", amount: "−£2.00" },
    ]);
    expect(billLines({ addons, promo: null })).toHaveLength(1);
  });
});
