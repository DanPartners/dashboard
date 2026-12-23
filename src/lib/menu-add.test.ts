import { describe, expect, it } from "vitest";
import { ADD_BY_HAND, ADD_BY_IMPORT, ADD_PARAM, menuAddAsked } from "./menu-add";

describe("the Menu page opened with a way to add items up (DAN-220)", () => {
  it("reads the two ways the setup sends an owner to", () => {
    const asked = (address: string) => menuAddAsked(new URL(address, "https://online.dan.partners").searchParams.get(ADD_PARAM));
    expect(asked(ADD_BY_IMPORT)).toBe("import");
    expect(asked(ADD_BY_HAND)).toBe("type");
  });

  it("is just the menu for anything else", () => {
    for (const value of [null, undefined, "", "Import", "delete"]) expect(menuAddAsked(value)).toBeNull();
  });
});
