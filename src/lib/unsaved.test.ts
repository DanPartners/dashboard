import { beforeEach, describe, expect, it } from "vitest";
import { answerLeave, anyUnsaved, asking, askLeave, backCloses, claim, holdsBack, resetUnsaved, saveHeld, type Held } from "./unsaved";

describe("leaving something unsaved (DAN-211, text 25)", () => {
  beforeEach(resetUnsaved);

  it("nothing was changed: nothing asks", async () => {
    const release = claim({ dirty: false });
    expect(anyUnsaved()).toBe(false);
    expect(holdsBack()).toBe(false);
    await expect(askLeave()).resolves.toBe(true);
    expect(asking()).toBe(false);
    release();
  });

  it("something unsaved asks, and the answer decides", async () => {
    const release = claim({ dirty: true });
    const kept = askLeave();
    expect(asking()).toBe(true);
    answerLeave(false);
    await expect(kept).resolves.toBe(false);
    const left = askLeave();
    answerLeave(true);
    await expect(left).resolves.toBe(true);
    release();
    expect(anyUnsaved()).toBe(false);
  });

  it("one question answers everyone who asked", async () => {
    claim({ dirty: true });
    const both = Promise.all([askLeave(), askLeave()]);
    answerLeave(true);
    await expect(both).resolves.toEqual([true, true]);
  });

  it("an open form holds the browser's Back even with nothing typed, and the last one opened closes", () => {
    const first = () => undefined;
    const second = () => undefined;
    claim({ dirty: false, onBack: first });
    const release = claim({ dirty: false, onBack: second });
    expect(holdsBack()).toBe(true);
    expect(anyUnsaved()).toBe(false);
    expect(backCloses()).toBe(second);
    release();
    expect(backCloses()).toBe(first);
  });
});

describe("the big Save saves the parts first (DAN-211, text 25)", () => {
  it("saves each part in turn, and stops at the first that is refused", async () => {
    const done: string[] = [];
    const held: Held = new Map<string, () => Promise<boolean>>([
      ["extras", async () => (done.push("extras"), true)],
      ["name", async () => (done.push("name"), false)],
      ["other", async () => (done.push("other"), true)],
    ]);
    await expect(saveHeld(held)).resolves.toBe(false);
    expect(done).toEqual(["extras", "name"]);
    await expect(saveHeld(new Map())).resolves.toBe(true);
  });
});
