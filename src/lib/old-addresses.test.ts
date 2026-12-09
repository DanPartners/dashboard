import { describe, expect, it } from "vitest";
import { getRedirectUrl, unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { matchHas, prepareDestination } from "next/dist/shared/lib/router/utils/prepare-destination";
import nextConfig from "../../next.config";

/** Where an address forwards to, through next.config.ts as Next applies it. Null: it does not. */
async function forward(path: string): Promise<{ status: number; to: string | null }> {
  const response = await unstable_getResponseFromNextConfig({ url: `https://dash.example${path}`, nextConfig });
  const to = getRedirectUrl(response);
  return { status: response.status, to: to ? to.replace("https://dash.example", "") : null };
}

describe("old addresses forward (DAN-33, DAN-93, DAN-94)", () => {
  it("opens a ticket's order on its own page", async () => {
    const redirects = await nextConfig.redirects!();
    const tickets = redirects.filter((redirect) => redirect.source === "/shop/ticket");
    // Next tries them in order: the one that reads the order first, or every ticket link would open the list.
    expect(tickets.map((redirect) => Boolean(redirect.has))).toEqual([true, false]);
    const [withOrder] = tickets;
    expect(withOrder.permanent).toBe(false);
    // What Next's router does with it: the order's id from the query, into the address.
    // (Next's own config test helper does not carry `has` captures into the destination, so this is done here.)
    const query = { order: "order-42" };
    const params = matchHas({ headers: {} } as never, query, withOrder.has);
    expect(params).toEqual({ id: "order-42" });
    expect(prepareDestination({ appendParamsToQuery: false, destination: withOrder.destination, params: params || {}, query }).newUrl).toBe("/shop/orders/order-42");
    // No order named: the plain forward.
    expect(matchHas({ headers: {} } as never, { order: "" }, withOrder.has)).toBe(false);
    expect(matchHas({ headers: {} } as never, {}, withOrder.has)).toBe(false);
  });

  it("sends the Ticket page alone to the orders", async () => {
    expect(await forward("/shop/ticket")).toEqual({ status: 307, to: "/shop/orders" });
    expect((await forward("/shop/ticket?order="))?.to?.startsWith("/shop/orders?")).toBe(true);
  });

  it("sends the pass and every view to the Orders board", async () => {
    expect(await forward("/shop/pass")).toEqual({ status: 307, to: "/shop/orders" });
    expect(await forward("/shop/view/packing")).toEqual({ status: 307, to: "/shop/orders" });
  });

  it("keeps the kitchen's address for the kitchen screen (DAN-133)", async () => {
    expect((await forward("/shop/kitchen")).to).toBeNull();
  });

  it("sends the shop server's connect page to the sign-in", async () => {
    expect(await forward("/connect")).toEqual({ status: 307, to: "/" });
    // A bookmark that carried a server's address keeps its query, which the sign-in ignores.
    expect((await forward("/connect?server=192.168.1.20"))?.to).toBe("/?server=192.168.1.20");
    expect((await forward("/connected")).to).toBeNull();
  });

  it("sends Settings, Staff and its activity log to Settings, Activity", async () => {
    expect(await forward("/shop/settings/staff")).toEqual({ status: 307, to: "/shop/settings/activity" });
    expect(await forward("/shop/settings/staff/activity")).toEqual({ status: 307, to: "/shop/settings/activity" });
    expect((await forward("/shop/settings/activity")).to).toBeNull();
  });

  it("keeps the pages that moved into Settings, and leaves today's pages alone", async () => {
    expect(await forward("/shop/tools")).toEqual({ status: 307, to: "/shop/settings/tables" });
    expect(await forward("/shop/payments?connected=1")).toEqual({ status: 307, to: "/shop/settings/integrations/stripe?connected=1" });
    expect((await forward("/shop/orders/order-42")).to).toBeNull();
    expect((await forward("/shop/orders")).to).toBeNull();
  });
});
