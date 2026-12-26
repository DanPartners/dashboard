import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { caller, cloud, cloudGraphql, cloudShopOn, cloudShopSkip, counterOrder, makeCloudShop, openAsOwner } from "./cloud-shop";
import { changeShopType, openSettings } from "./settings";
import { orderLabel } from "../src/lib/format";

/*
 * Kitchen printers that print by themselves (DAN-129): the owner adds one in
 * Settings, Printers, and a stand-in Star printer asks the shop's local Dan
 * cloud for work at the address shown there, as CloudPRNT does. Nothing is
 * bought: the stand-in is this spec's own calls. When the printer is in
 * trouble, every device shows it under the support band, with Try again,
 * Print here (this device's own printing, DAN-107) and Dismiss.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const MAC = "00%3A11%3A62%3Aaa%3Abb%3Acc";

/** A Star printer with CloudPRNT, at the address the owner put in it. */
class StandIn {
  constructor(
    private readonly request: APIRequestContext,
    readonly address: string,
  ) {}

  /** Asks for work, saying how it is ("200%20OK", as printers send it). */
  async poll(status = "200%20OK"): Promise<{ jobReady: boolean; jobToken?: string; mediaTypes?: string[] }> {
    const answer = await this.request.post(this.address, {
      headers: { "do-connecting-ip": caller() },
      data: { status: "23 6 0 0 0 0 0 0 0", printerMAC: "00:11:62:aa:bb:cc", statusCode: status, printingInProgress: false, clientAction: null },
    });
    expect(answer.status()).toBe(200);
    return answer.json();
  }

  async offered(): Promise<string | null> {
    const answer = await this.poll();
    if (!answer.jobReady) return null;
    expect(answer.mediaTypes).toEqual(["image/png"]);
    return answer.jobToken!;
  }

  async fetch(token: string) {
    const answer = await this.request.get(`${this.address}?uid=1&type=image%2Fpng&mac=${MAC}&token=${encodeURIComponent(token)}`);
    expect(answer.status(), token).toBe(200);
    expect(answer.headers()["content-type"]).toBe("image/png");
    return { drawer: answer.headers()["x-star-cashdrawer"], cut: answer.headers()["x-star-cut"], png: await answer.body() };
  }

  async confirm(token: string, code = "200%20OK") {
    const answer = await this.request.delete(`${this.address}?code=${code}&token=${encodeURIComponent(token)}&mac=${MAC}`);
    expect(answer.status()).toBe(200);
  }

  /** Fetches the ticket offered and cannot print it, three times: the cloud gives it up, and offers the next. */
  async failThrice(): Promise<string> {
    const token = await this.offered();
    expect(token).not.toBeNull();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect(await this.offered(), `attempt ${attempt}`).toBe(token);
      await this.fetch(token!);
      await this.confirm(token!, "520%20Download%20Timeout");
    }
    expect(await this.offered()).not.toBe(token);
    return token!;
  }
}

/** What this page has printed through the browser since it was loaded: each ticket's order. */
function recordPrints() {
  const printed: (string | null)[] = [];
  Object.defineProperty(window, "__printed", { value: printed });
  window.print = () => {
    printed.push(document.getElementById("print-ticket")?.dataset.order ?? null);
  };
}
const printed = (page: Page) => page.evaluate(() => ((window as unknown as { __printed: (string | null)[] }).__printed ?? []).slice());

test("the owner adds a kitchen printer, which prints the orders the shop takes; trouble shows on every device with Try again, Print here and Dismiss", async ({ context }) => {
  test.setTimeout(180_000);
  await context.addInitScript(recordPrints);
  const page = await context.newPage();
  const shop = await makeCloudShop(page.request, "printers");
  await openAsOwner(page, shop);

  // Settings lists Printers; none yet.
  await page.goto("/shop/settings");
  await page.locator('[data-testid="settings-section"][data-section="printers"]').click();
  await expect(page.getByTestId("settings-page")).toHaveAttribute("data-section", "printers");
  await expect(page.getByTestId("printers-none")).toBeVisible();

  // Added: a name, 58 mm, only the rice, in Chinese, two copies, the drawer.
  await page.getByTestId("printer-add").click();
  const form = page.getByTestId("printer-form");
  await form.getByTestId("printer-save").click();
  await expect(form.getByTestId("printer-error")).toHaveText("Give the printer a name of up to 40 characters.");
  await form.getByTestId("printer-name-field").fill("Kitchen");
  await form.locator('[data-testid="printer-paper"][data-paper="mm58"]').click();
  await form.getByTestId("printer-chosen").click();
  await form.getByTestId("printer-save").click();
  await expect(form.getByTestId("printer-error")).toHaveText("Choose at least one category.");
  await form.getByTestId("printer-category").filter({ hasText: "Rice" }).click();
  await form.locator('[data-testid="printer-language"][data-language="chinese"]').click();
  await form.locator('[data-testid="printer-copies"][data-copies="2"]').click();
  await expect(form.getByTestId("printer-drawer")).toHaveAttribute("aria-checked", "false");
  await form.getByTestId("printer-drawer").click();
  await form.getByTestId("printer-save").click();
  await expect(form.getByTestId("printer-note")).toHaveText("Saved.");

  // Saved, it shows the private address to put in the printer.
  const address = (await page.getByTestId("printer-address").textContent())!;
  expect(address).toMatch(new RegExp(`^${cloud}/shops/[^/]+/cloudprnt/[0-9a-f]+$`));
  await page.keyboard.press("Escape");
  const row = page.getByTestId("printer-row");
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId("printer-name")).toHaveText("Kitchen");
  await expect(row).toContainText("58 mm · Rice · 中文 · 2 copies · Opens the drawer");
  await expect(row).toHaveAttribute("data-state", "not_connected");

  // The printer asks: Online, on this page without reloading it.
  const printer = new StandIn(page.request, address);
  expect(await printer.offered()).toBeNull();
  await expect(row).toHaveAttribute("data-state", "online");
  await expect(row.getByTestId("printer-state")).toHaveText("Online");

  // A test print, from the page.
  await row.getByTestId("printer-test").click();
  await expect(row.getByTestId("printer-test-sent")).toBeVisible();
  const testTicket = await printer.offered();
  expect(testTicket).toMatch(/^test:/);
  await printer.fetch(testTicket!);
  await printer.confirm(testTicket!);

  // An order taken at the counter and paid: two copies, the drawer opening with the first.
  const first = await counterOrder(page.request, shop, { pay: "paid" });
  const copies: { token: string; drawer: string }[] = [];
  for (let token = await printer.offered(); token; token = await printer.offered()) {
    const ticket = await printer.fetch(token);
    expect(ticket.cut).toBe("full; feed=true");
    expect(ticket.png.subarray(1, 4).toString()).toBe("PNG");
    copies.push({ token, drawer: ticket.drawer });
    await printer.confirm(token);
  }
  expect(copies.map((copy) => copy.token).sort()).toEqual([expect.stringMatching(new RegExp(`^order:${first.id}:.+:1$`)), expect.stringMatching(new RegExp(`^order:${first.id}:.+:2$`))]);
  expect(copies.find((copy) => copy.token.endsWith(":1"))!.drawer).toBe("end");
  expect(copies.find((copy) => copy.token.endsWith(":2"))!.drawer).toBe("none");

  // Out of paper: every device shows it, with what is waiting.
  const orders = await context.newPage();
  await orders.goto("/shop/orders");
  await expect(orders.getByTestId("printing-strip")).toHaveCount(0);
  await printer.poll("410%20Paper%20Out");
  const strip = orders.getByTestId("printing-strip");
  await expect(strip.getByTestId("printing-down")).toHaveText("Kitchen · Out of paper");
  await expect(page.getByTestId("printing-strip").getByTestId("printing-down")).toHaveAttribute("data-state", "paper_out");
  await expect(row).toHaveAttribute("data-state", "paper_out");
  const second = await counterOrder(page.request, shop, { pay: "paid" });
  await printer.poll("410%20Paper%20Out");
  await expect(strip.getByTestId("printing-down")).toHaveText("Kitchen · Out of paper · 2 waiting");

  // Paper in, but the ticket cannot print: given up, with why. Try again prints it.
  const lost = await printer.failThrice();
  expect(lost).toMatch(new RegExp(`^order:${second.id}:.+:1$`));
  await expect(strip.getByTestId("printing-down")).toHaveCount(0);
  const failed = strip.getByTestId("printing-failed");
  await expect(failed).toHaveCount(1);
  await expect(failed).toContainText(`${orderLabel(second.number)} did not print on Kitchen.`);
  await expect(failed).toContainText("The ticket took too long to reach the printer.");
  await failed.getByTestId("printing-retry").click();
  await expect(strip).toHaveCount(0);
  const again = await printer.offered();
  expect(again).toBe(lost);
  await printer.fetch(again!);
  await printer.confirm(again!);
  // The second copy, which had waited behind it.
  const copy = await printer.offered();
  expect(copy).toMatch(new RegExp(`^order:${second.id}:.+:2$`));
  await printer.fetch(copy!);
  await printer.confirm(copy!);
  expect(await printer.offered()).toBeNull();

  // Given up again: Print here prints it on this device instead. The line stays until somebody dismisses it (DAN-211, text 38).
  const third = await counterOrder(page.request, shop, { pay: "paid" });
  await printer.failThrice();
  await expect(failed).toContainText(`${orderLabel(third.number)} did not print on Kitchen.`);
  await failed.getByTestId("printing-here").click();
  expect(await printed(orders)).toEqual([third.id]);
  await expect(failed).toContainText(`${orderLabel(third.number)} did not print on Kitchen.`);
  await failed.getByTestId("printing-dismiss").click();
  await expect(strip).toHaveCount(0);

  // And Dismiss, once someone has seen to it.
  const copyThree = await printer.offered();
  await printer.fetch(copyThree!);
  await printer.confirm(copyThree!);
  const fourth = await counterOrder(page.request, shop, { pay: "paid" });
  await printer.failThrice();
  await expect(failed).toContainText(`${orderLabel(fourth.number)} did not print on Kitchen.`);
  await failed.getByTestId("printing-dismiss").click();
  await expect(strip).toHaveCount(0);
  await expect(page.getByTestId("printing-strip")).toHaveCount(0);

  // On a tablet held upright with the words enlarged, its two buttons stay together (DAN-190: Edit stood alone under the name).
  await page.setViewportSize({ width: 768, height: 1024 });
  const larger = page.getByTestId("corner-tools").getByTestId("reading-larger");
  await larger.click();
  await larger.click();
  const top = async (testId: string) => (await row.getByTestId(testId).boundingBox())!.y;
  await expect.poll(async () => Math.abs((await top("printer-edit")) - (await top("printer-test")))).toBeLessThanOrEqual(1);

  // Removed: the address stops working.
  await row.getByTestId("printer-edit").click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByTestId("printer-remove").click();
  await expect(page.getByTestId("printers-none")).toBeVisible();
  const gone = await page.request.post(address, { data: { statusCode: "200%20OK" } });
  expect(gone.status()).toBe(404);
});

test("a shop with a printer that becomes an e-commerce shop keeps Printers in Settings until the last one is removed, and has it again once one is added (DAN-201)", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await makeCloudShop(page.request, "parcels");
  const addPrinter = () =>
    cloudGraphql(
      page.request,
      "mutation($p: PrinterInput!) { savePrinter(input: $p) { id } }",
      { p: { name: "Packing table", paper: "mm80", categories: [], language: "both", copies: 1, drawer: false, enabled: true } },
      shop.token,
    );
  const listed = (section: string) => page.locator(`[data-testid="settings-section"][data-section="${section}"]`).filter({ visible: true });
  const toSettings = async () => {
    await page.getByRole("link", { name: /^Settings/ }).first().click();
    await expect(listed("shop")).toBeVisible();
  };
  await addPrinter();
  await openAsOwner(page, shop);
  await changeShopType(page, "retail");

  // The printer goes on printing, so its page stays. No kitchen screen is set up: that one goes.
  await toSettings();
  await expect(listed("printers")).toBeVisible();
  await expect(listed("kitchen")).toHaveCount(0);

  // The last printer is removed there: nothing is left to look after.
  await openSettings(page, "printers");
  await page.getByTestId("printer-edit").click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByTestId("printer-remove").click();
  await expect(page.getByTestId("printers-none")).toBeVisible();
  await toSettings();
  await expect(listed("printers")).toHaveCount(0);

  // One added on another device: Settings, still open here, lists Printers again.
  await addPrinter();
  await expect(listed("printers")).toBeVisible({ timeout: 15_000 });
});
