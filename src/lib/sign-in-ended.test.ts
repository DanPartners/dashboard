import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { confirmAiChange } from "./ai";
import { cloudLogin } from "./cloud";
import { GraphQLDanClient, graphql, pingServer, uploadLogo, uploadMenuPhoto } from "./graphql-client";
import { onShopStopped, onSignInEnded, SHOP_STOPPED, tellSignInEnded } from "./sign-in-ended";

const CLOUD = "https://cloud.example";

/** A cloud that answers everything the same way. */
const answers = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const refuses = (code: string) => answers({ data: null, errors: [{ message: "No.", extensions: { code } }] });

let told: string[] = [];
let stop = () => {};
beforeEach(() => {
  told = [];
  stop = onSignInEnded((token) => told.push(token));
});
afterEach(() => stop());

describe("a call refused because its sign-in has ended (DAN-256)", () => {
  it("is told once, with the sign-in it was asked with, and still fails for whoever asked", async () => {
    const client = new GraphQLDanClient(CLOUD, "dst_mine", refuses("unauthorized"));
    await expect(client.setOpen(true)).rejects.toMatchObject({ code: "unauthorized" });
    expect(told).toEqual(["dst_mine"]);
    await expect(client.markOrderPaid("o1")).rejects.toMatchObject({ code: "unauthorized" });
    await expect(client.getOrder("o1")).rejects.toMatchObject({ code: "unauthorized" });
    await expect(confirmAiChange(CLOUD, "dst_mine", "c1", refuses("unauthorized"))).rejects.toMatchObject({ code: "unauthorized" });
    expect(told).toHaveLength(4);
  });

  it("is told by the ping too, so a tablet nobody touches is told within seconds", async () => {
    await expect(pingServer(CLOUD, refuses("unauthorized"), "dst_mine")).rejects.toMatchObject({ code: "not_dan" });
    expect(told).toEqual(["dst_mine"]);
  });

  it("is told by a photo and the logo, which go another way", async () => {
    const refused = answers({ code: "unauthorized", message: "Sign in again." }, 401);
    await expect(uploadMenuPhoto(CLOUD, "dst_mine", "i1", new Blob(["x"]), refused)).rejects.toMatchObject({ code: "unauthorized" });
    await expect(uploadLogo(CLOUD, "dst_mine", new Blob(["x"]), refused)).rejects.toMatchObject({ code: "unauthorized" });
    expect(told).toEqual(["dst_mine", "dst_mine"]);
  });

  it("is nothing else: not a wrong password, a cloud with a fault, a lost connection or another refusal", async () => {
    // Signing in has no sign-in of its own to end.
    await expect(cloudLogin("owner@shop.example", "wrong", { base: CLOUD, fetchImpl: refuses("unauthorized") })).rejects.toMatchObject({ code: "unauthorized" });
    for (const code of ["internal", "wrong_password", "forbidden", "demo_read_only", "not_found"]) {
      await expect(graphql(CLOUD, "{ x }", {}, { token: "dst_mine", fetchImpl: refuses(code) })).rejects.toMatchObject({ code });
    }
    const gone = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(graphql(CLOUD, "{ x }", {}, { token: "dst_mine", fetchImpl: gone })).rejects.toMatchObject({ code: "unreachable" });
    await expect(graphql(CLOUD, "{ x }", {}, { token: "dst_mine", fetchImpl: answers("Bad gateway", 502) })).rejects.toMatchObject({ code: "unreachable" });
    await expect(uploadLogo(CLOUD, "dst_mine", new Blob(["x"]), answers({ code: "photo_too_big", message: "Too big." }, 413))).rejects.toMatchObject({ code: "photo_too_big" });
    expect(told).toEqual([]);
  });

  it("is not a shop that Dan has stopped: that is told apart, and signs nobody out (DAN-211, text 64)", async () => {
    const stoppedFor: string[] = [];
    const off = onShopStopped((token) => stoppedFor.push(token));
    await expect(graphql(CLOUD, "{ x }", {}, { token: "dst_mine", fetchImpl: refuses(SHOP_STOPPED) })).rejects.toMatchObject({ code: "shop_stopped" });
    // At the sign-in page there is no sign-in yet to tell.
    await expect(cloudLogin("owner@shop.example", "right", { base: CLOUD, fetchImpl: refuses(SHOP_STOPPED) })).rejects.toMatchObject({ code: "shop_stopped" });
    off();
    expect(stoppedFor).toEqual(["dst_mine"]);
    expect(told).toEqual([]);
  });

  it("is told to nobody once nobody listens", () => {
    stop();
    tellSignInEnded("dst_mine");
    expect(told).toEqual([]);
  });
});
