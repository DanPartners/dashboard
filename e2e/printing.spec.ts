import { expect, test, type Page } from "@playwright/test";
import { addDish, backToOrders, openTill, placeOrder } from "./create-order";

/*
 * Printing an order through the browser, in the demo (DAN-107). The browser's
 * print dialog cannot be driven from a test, so each page's window.print
 * writes down what was on the paper instead: the ticket alone, as it was
 * when the dialog would have opened.
 */

type Printed = {
  order: string | null;
  /** Only the ticket on the paper: the rest of the page hidden for print. */
  alone: boolean;
  number: string | null;
  fulfilment: string | null;
  name: string | null;
  address: string | null;
  phone: string | null;
  lines: (string | null)[];
  note: string | null;
  total: string | null;
  paid: string | null;
};

function recordPrints() {
  const printed: unknown[] = [];
  Object.defineProperty(window, "__printed", { value: printed });
  window.print = () => {
    const ticket = document.getElementById("print-ticket");
    const text = (id: string) => ticket?.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
    printed.push({
      order: ticket?.dataset.order ?? null,
      alone: document.documentElement.classList.contains("printing-ticket"),
      number: text("ticket-number"),
      fulfilment: text("ticket-fulfilment"),
      name: text("ticket-name"),
      address: text("ticket-address"),
      phone: text("ticket-phone"),
      lines: Array.from(ticket?.querySelectorAll('[data-testid="ticket-line"]') ?? [], (line) => line.textContent),
      note: text("ticket-note"),
      total: text("ticket-total"),
      paid: text("ticket-paid"),
    });
  };
}

test.beforeEach(async ({ context }) => {
  await context.addInitScript(recordPrints);
});

/** What this page has printed since it was loaded. */
const printed = (page: Page) => page.evaluate(() => ((window as unknown as { __printed: Printed[] }).__printed ?? []).slice());

/** Another tab on the same device puts an online order on the board, as the demo's own timer would. */
async function arrive(page: Page, number: number, more: Record<string, unknown> = {}) {
  await page.evaluate(
    ([n, extra]) => {
      const state = JSON.parse(localStorage.getItem("dan.v1")!);
      const now = new Date().toISOString();
      state.demoState.orders.unshift({
        id: `e2e-${n}`, number: n, createdAt: now, source: "online", fulfilment: "collection", status: "new",
        customerName: "Test", phone: "07700 900123", address: "", notes: "", table: null, totalPence: 390, payment: { method: "card", status: "paid" },
        lines: [{ itemId: "item-81", number: 81, nameEn: "Egg fried rice", nameZh: "蛋炒飯", qty: 1, unitPricePence: 390, kind: "item", components: [] }],
        column: "new", columnAt: now,
        ...extra,
      });
      localStorage.setItem("dan.v1", JSON.stringify(state));
    },
    [number, more] as const,
  );
}

async function openOrders(page: Page) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

const docket = (page: Page, number: number) => page.locator(`article[data-order-id="e2e-${number}"]`);
const inColumn = (page: Page, column: string, number: number) => page.locator(`section[data-column="${column}"] article[data-order-id="e2e-${number}"]`);

test("Print on an order prints its ticket alone, with prices, and a phone number and address only for a delivery", async ({ context }) => {
  const orders = await context.newPage();
  await openOrders(orders);
  const writer = await context.newPage();
  await writer.goto("/shop/menu");
  await arrive(writer, 9101, { notes: "No spring onion" });
  await arrive(writer, 9102, {
    fulfilment: "delivery",
    address: "1 High Street, Leeds",
    deliveryFeePence: 250,
    totalPence: 640,
    payment: { method: "at_shop", status: "due" },
  });

  await docket(orders, 9101).getByTestId("docket-print").click();
  expect(await printed(orders)).toEqual([
    {
      order: "e2e-9101",
      alone: true,
      number: "#9101",
      fulfilment: "Collection",
      name: "Test",
      address: null,
      phone: null,
      lines: [expect.stringContaining("Egg fried rice")],
      note: "Note: No spring onion",
      total: "£3.90",
      paid: "Paid by card",
    },
  ]);
  // Never on screen; out of the page with the next tap.
  await expect(orders.locator("#print-ticket")).toHaveCount(1);
  await expect(orders.locator("#print-ticket")).toBeHidden();
  await orders.getByRole("heading", { name: "Orders" }).click();
  await expect(orders.locator("#print-ticket")).toHaveCount(0);
  expect(await orders.evaluate(() => document.documentElement.classList.contains("printing-ticket"))).toBe(false);

  await docket(orders, 9102).getByTestId("docket-print").click();
  expect((await printed(orders))[1]).toMatchObject({
    order: "e2e-9102",
    alone: true,
    fulfilment: "Delivery",
    address: "1 High Street, Leeds",
    phone: "07700 900123",
    total: "£6.40",
    paid: "Not paid yet · Cash on delivery",
  });
});

test("a device set to print what it accepts prints an order accepted on the board or moved on from its page, and a manual order as it is placed", async ({ context }) => {
  test.setTimeout(90_000);
  const orders = await context.newPage();
  await openOrders(orders);
  const writer = await context.newPage();
  await writer.goto("/shop/menu");

  // Off until this device is switched on: accepting prints nothing.
  const toggle = orders.getByTestId("print-on-accept").filter({ visible: true });
  await expect(toggle).toHaveAttribute("data-on", "false");
  await expect(toggle).toHaveAccessibleName("Print the orders you accept on this device");
  await arrive(writer, 9201);
  await docket(orders, 9201).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(inColumn(orders, "preparing", 9201)).toBeVisible();
  expect(await printed(orders)).toEqual([]);

  // Switched on, and still on after a reload: it is kept on the device.
  await toggle.click();
  await expect(toggle).toHaveAttribute("data-on", "true");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveAccessibleName("Stop printing the orders you accept on this device");
  await orders.reload();
  await expect(toggle).toHaveAttribute("data-on", "true");

  // Accept on the board: once the order has moved, its ticket prints.
  await arrive(writer, 9202);
  await docket(orders, 9202).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(inColumn(orders, "preparing", 9202)).toBeVisible();
  await expect(async () => expect((await printed(orders)).map((ticket) => [ticket.order, ticket.alone])).toEqual([["e2e-9202", true]])).toPass();
  // Moving it on again is not accepting it.
  await docket(orders, 9202).getByRole("button", { name: "Ready", exact: true }).click();
  await expect(inColumn(orders, "ready", 9202)).toBeVisible();
  expect(await printed(orders)).toHaveLength(1);

  // Moving a New order on from its own page accepts it too. Print is on that page as well.
  await arrive(writer, 9203);
  await docket(orders, 9203).getByTestId("docket-edit").click();
  const screen = orders.getByTestId("order-screen").filter({ visible: true });
  await expect(screen.getByTestId("docket-print")).toBeVisible();
  await screen.getByTestId("order-open-move").click();
  const move = screen.getByTestId("order-move");
  await move.getByTestId("move-column").selectOption("preparing");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await expect(move.getByTestId("move-status")).toHaveText("Moved. It is in the record of changes.");
  expect((await printed(orders)).map((ticket) => ticket.order)).toEqual(["e2e-9202", "e2e-9203"]);

  // A manual order prints as it is placed.
  await openTill(orders);
  await addDish(orders, 81);
  await placeOrder(orders);
  const tickets = await printed(orders);
  expect(tickets).toHaveLength(3);
  expect(tickets[2].order).not.toMatch(/^e2e-/);
  expect(tickets[2].lines).toEqual([expect.stringContaining("Egg fried rice")]);
  expect(tickets[2].paid).toBe("Paid");

  // Switched off again: nothing more prints.
  await backToOrders(orders);
  await toggle.click();
  await expect(toggle).toHaveAttribute("data-on", "false");
  await openTill(orders);
  await addDish(orders, 81);
  await placeOrder(orders);
  await arrive(writer, 9204);
  await backToOrders(orders);
  await docket(orders, 9204).getByRole("button", { name: "Accept", exact: true }).click();
  await expect(inColumn(orders, "preparing", 9204)).toBeVisible();
  expect(await printed(orders)).toHaveLength(3);
});
