import { describe, expect, it } from "vitest";
import { DanError } from "./errors";
import { pressOnce, TRIES_AGAIN } from "./press-again";

const now = () => Promise.resolve();

describe("one press, sent until it is answered (DAN-211, text 38)", () => {
  it("sends the same key again when the cloud could not be reached, and answers with what came back", async () => {
    const keys: string[] = [];
    let calls = 0;
    const answer = await pressOnce(
      async (key) => {
        keys.push(key);
        calls += 1;
        if (calls < 3) throw new DanError(calls === 1 ? "unreachable" : "timeout", "lost");
        return "moved";
      },
      now,
      () => "key-1",
    );
    expect(answer).toBe("moved");
    expect(keys).toEqual(["key-1", "key-1", "key-1"]);
  });

  it("does not try a refusal again", async () => {
    let calls = 0;
    await expect(
      pressOnce(async () => {
        calls += 1;
        throw new DanError("already_moved", "This order has already moved.");
      }, now),
    ).rejects.toMatchObject({ code: "already_moved" });
    expect(calls).toBe(1);
  });

  it("gives up after a while, with the last error", async () => {
    let calls = 0;
    await expect(
      pressOnce(async () => {
        calls += 1;
        throw new DanError("unreachable", "lost");
      }, now),
    ).rejects.toMatchObject({ code: "unreachable" });
    expect(calls).toBe(TRIES_AGAIN + 1);
  });
});
