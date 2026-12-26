import { describe, expect, it } from "vitest";
import { supportStep } from "./support";

const visit = { token: null, ending: false, used: null, busy: false, inSupport: false };

describe("the support page acts on every visit, by what its address says (DAN-211, text 94)", () => {
  it("ends the session whenever the address says so, also on a page that has run before", () => {
    expect(supportStep({ ...visit, ending: true, used: "first", inSupport: true })).toBe("end");
    // The line is gone, or the half hour is over: the tab says that it has ended all the same.
    expect(supportStep({ ...visit, ending: true })).toBe("end");
  });

  it("opens a session with a link once, and a second link opens its own shop", () => {
    expect(supportStep({ ...visit, token: "first" })).toBe("open");
    expect(supportStep({ ...visit, token: "first", used: "first", busy: true })).toBe("leave");
    expect(supportStep({ ...visit, token: "second", used: "first", inSupport: true })).toBe("open");
  });

  it("leaves a page alone that is opening a session or has said why it could not", () => {
    expect(supportStep({ ...visit, used: "first", busy: true })).toBe("leave");
  });

  it("with nothing in the address, goes on with an open session or says that there is none", () => {
    expect(supportStep({ ...visit, used: "first", inSupport: true })).toBe("orders");
    expect(supportStep({ ...visit, used: "first" })).toBe("ended");
  });
});
