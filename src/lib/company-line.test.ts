import { describe, expect, it } from "vitest";
import { english } from "./i18n";

describe("who Dan is, at the foot of the signed-out pages (DAN-71)", () => {
  it("names the company, where it is registered, its number and its registered office", () => {
    const line = english("companyLine");
    expect(line).toContain("Dan Partners is a trading name of Slashie Ltd");
    expect(line).toContain("registered in England and Wales");
    expect(line).toContain("company no. 17276315");
    expect(line).toContain("Registered office: 66 Paul Street, London, EC2A 4NA");
  });
});
