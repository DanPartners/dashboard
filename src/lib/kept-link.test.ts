import { describe, expect, it } from "vitest";
import { forgetLink, joinedAs, keepTyped, linkToUse, noteJoined, typedFor } from "./kept-link";

const A = "a".repeat(64);
const B = "b".repeat(64);

function tab() {
  const kept = new Map<string, string>();
  return { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key), kept };
}

describe("a link kept for the tab (DAN-269)", () => {
  it("goes on with the link after a refresh, when the address carries none", () => {
    const store = tab();
    expect(linkToUse("join", A, store)).toBe(A);
    expect(linkToUse("join", null, store)).toBe(A);
  });

  it("has nothing in another tab, or before any link was opened", () => {
    expect(linkToUse("join", null, tab())).toBeNull();
    expect(linkToUse("join", null, null)).toBeNull();
  });

  it("lets a link opened anew win, and does not give it the names typed for the old one", () => {
    const store = tab();
    linkToUse("join", A, store);
    keepTyped("join", A, { ownerName: "Mrs Ho", shopName: "Ho Kee", addressName: null }, store);
    expect(linkToUse("join", B, store)).toBe(B);
    expect(typedFor("join", B, store)).toBeNull();
    expect(typedFor("join", A, store)).toBeNull();
  });

  it("puts the names back after a refresh, and never keeps a password", () => {
    const store = tab();
    linkToUse("join", A, store);
    keepTyped("join", A, { ownerName: "Mrs Ho", shopName: "Ho Kee", addressName: "ho-kee", password: "a long password" } as never, store);
    linkToUse("join", A, store);
    expect(typedFor("join", A, store)).toEqual({ ownerName: "Mrs Ho", shopName: "Ho Kee", addressName: "ho-kee" });
    expect([...store.kept.values()].join()).not.toContain("a long password");
  });

  it("forgets a link that was used or refused, and keeps the two pages apart", () => {
    const store = tab();
    linkToUse("join", A, store);
    linkToUse("reset", B, store);
    forgetLink("join", store);
    expect(linkToUse("join", null, store)).toBeNull();
    expect(linkToUse("reset", null, store)).toBe(B);
    // Names typed after the link is gone are not kept.
    keepTyped("join", A, { ownerName: "x", shopName: "y", addressName: null }, store);
    expect(typedFor("join", A, store)).toBeNull();
  });

  it("does not go on with something that is not a token", () => {
    const store = tab();
    store.setItem("dan.link.join", JSON.stringify({ token: "shop" }));
    expect(linkToUse("join", null, store)).toBeNull();
  });
});

describe("the sign-in that joining made (DAN-211, text 74)", () => {
  it("counts only that very sign-in, not a demo's or another shop's", () => {
    const store = tab();
    expect(joinedAs("new-shop-token", store)).toBe(false);
    noteJoined("new-shop-token", store);
    expect(joinedAs("new-shop-token", store)).toBe(true);
    expect(joinedAs("demo-token", store)).toBe(false);
    expect(joinedAs(null, store)).toBe(false);
    expect(joinedAs("", store)).toBe(false);
  });
});
