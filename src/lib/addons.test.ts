import { describe, expect, it } from "vitest";
import type { Addon } from "./types";

describe("what an extra brings to an item (DAN-310)", () => {
  const cheese: Addon = { id: "cheese", nameEn: "Extra cheese", nameZh: "加芝士", scope: "item", level: "item", targets: ["item-81"], kind: "fixed", value: 120, auto: false, required: false, channels: "both" };

  it("keeps what is ticked on it, with its allergens among it, and the owner's word that there are none", async () => {
    const { checkAddons } = await import("./addons");
    const [saved] = checkAddons([{ ...cheese, constraints: ["allergens/milk", "age/18", "allergens/milk"], allergens: [], noAllergens: false }]);
    expect(saved).toMatchObject({ constraints: ["allergens/milk", "age/18"], allergens: ["milk"], noAllergens: false });
    const [none] = checkAddons([{ ...cheese, constraints: [], allergens: [], noAllergens: true }]);
    expect(none).toMatchObject({ constraints: [], allergens: [], noAllergens: true });
  });

  it("says nothing where the cloud said nothing: nothing filled in never turns into none", async () => {
    const { checkAddons } = await import("./addons");
    const [saved] = checkAddons([cheese]);
    expect(saved).not.toHaveProperty("noAllergens");
    expect(saved).not.toHaveProperty("constraints");
  });

  it("money off and a charge on the bill bring nothing", async () => {
    const { bringsSomething, checkAddons } = await import("./addons");
    const ticked = { constraints: ["allergens/milk"], allergens: ["milk" as const], noAllergens: false };
    const off: Addon = { ...cheese, ...ticked, id: "no-egg", value: -50 };
    const bag: Addon = { ...cheese, ...ticked, id: "bag", scope: "bill", level: "bill", targets: [], value: 10 };
    expect([cheese, off, bag].map(bringsSomething)).toEqual([true, false, false]);
    for (const saved of checkAddons([off, bag])) expect(saved).toMatchObject({ constraints: [], allergens: [], noAllergens: false });
  });

  it("names the extras with nothing filled in, and leaves out what brings nothing", async () => {
    const { blankExtras } = await import("./addons");
    const filled: Addon = { ...cheese, id: "sauce", constraints: ["allergens/soya"], allergens: ["soya"], noAllergens: false };
    const none: Addon = { ...cheese, id: "lemon", constraints: [], allergens: [], noAllergens: true };
    const blank: Addon = { ...cheese, id: "dip", constraints: ["age/18"], allergens: [], noAllergens: false };
    const off: Addon = { ...cheese, id: "no-egg", value: -50 };
    const bag: Addon = { ...cheese, id: "bag", scope: "bill", level: "bill", targets: [] };
    // A shop's own orders alone: no customer reads it.
    const counter: Addon = { ...cheese, id: "staff", channels: "local" };
    expect(blankExtras([cheese, filled, none, blank, off, bag, counter]).map((addon) => addon.id)).toEqual(["cheese", "dip"]);
  });

  it("names the choices with nothing filled in too, each with the item it is on", async () => {
    const { blankChoices } = await import("./addons");
    const choice = (id: string, more: object = {}) => ({ id, nameEn: id, nameZh: id, pricePence: 0, allergens: [], ...more });
    const size = { id: "size", nameEn: "Size", nameZh: "份量", kind: "one" as const, choices: [choice("regular", { noAllergens: true }), choice("large")] };
    const top = { id: "top", nameEn: "Topping", nameZh: "配料", kind: "any" as const, choices: [choice("egg", { constraints: ["allergens/eggs"], allergens: ["eggs"] }), choice("chilli")] };
    const rice = { nameEn: "Egg fried rice", options: [size, top] };
    const plain = { nameEn: "Boiled rice", options: [] };
    const older = { nameEn: "Tea", options: undefined };
    // Customers do not see a draft yet.
    const draft = { nameEn: "New rice", options: [size, top], draft: true };
    expect(blankChoices([plain, rice, older, draft]).map(({ choice, item }) => `${choice.nameEn} (${item.nameEn})`)).toEqual(["large (Egg fried rice)", "chilli (Egg fried rice)"]);
  });
});

describe("an amount as the owner types it (DAN-211, text 88)", () => {
  it("lets the sign say the kind, whatever the box above says", async () => {
    const { typedAmount } = await import("./addons");
    for (const chosen of ["fixed", "percent"] as const) {
      expect(typedAmount("10%", chosen)).toEqual({ kind: "percent", signed: true, value: 1000 });
      expect(typedAmount("10 %", chosen)).toEqual({ kind: "percent", signed: true, value: 1000 });
      expect(typedAmount("１０％", chosen)).toEqual({ kind: "percent", signed: true, value: 1000 });
      expect(typedAmount("£1.50", chosen)).toEqual({ kind: "fixed", signed: true, value: 150 });
      // Never £10, and never more than the whole bill.
      expect(typedAmount("10p", chosen).value).toBeNull();
      expect(typedAmount("150%", chosen)).toEqual({ kind: "percent", signed: true, value: null });
    }
    expect(typedAmount("10", "fixed")).toEqual({ kind: "fixed", signed: false, value: 1000 });
    expect(typedAmount("10", "percent")).toEqual({ kind: "percent", signed: false, value: 1000 });
    expect(typedAmount("0", "fixed").value).toBeNull();
    expect(typedAmount("1000.01", "fixed").value).toBeNull();
  });

  it("says who meets a charge", async () => {
    const { reachOf } = await import("./addons");
    expect(reachOf({ required: true, auto: true, channels: "both" })).toBe("required");
    expect(reachOf({ required: false, auto: true, channels: "online" })).toBe("auto");
    expect(reachOf({ required: false, auto: false, channels: "both" })).toBe("choice");
    expect(reachOf({ required: true, auto: true, channels: "local" })).toBe("local");
  });
});
