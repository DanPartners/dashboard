import { expect, test } from "@playwright/test";
import { addDish, openTill, placeOrder } from "./create-order";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
});

test("the first page is the owner's sign-in, and the demo takes an order", async ({ page }) => {
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  // The first page signs in to the shop in the Dan cloud. Only the owner signs in:
  // there is no staff PIN and no shop server to connect to (RK, 1 Dec 2026, DAN-94).
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Staff PIN" })).toHaveCount(0);
  // The page that connected to a shop server by its address forwards here.
  await page.goto("/connect");
  await expect(page).toHaveURL(/localhost:3000\/$/);
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  // (The page a link left behind can stay in the document, hidden: take the button on show.)
  await page.getByTestId("demo-button").filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(page.getByText("Golden Dragon").first()).toBeVisible();
  await expect(page.getByText("金龍").first()).toBeVisible();

  await openTill(page);
  await addDish(page, 81);
  await expect(page.getByTestId("slip-line").filter({ visible: true })).toContainText("Egg fried rice");
  // Saying whether it is paid sends it (DAN-75, DAN-91).
  await placeOrder(page, "paid");
  await expect(page.getByText(/Order placed/)).toBeVisible();
  // View ticket opens the order's own page (DAN-93).
  await page.getByRole("link", { name: "View ticket" }).click();
  const own = page.getByTestId("order-screen");
  await expect(own).toContainText("Egg fried rice");
  await expect(own).toContainText("蛋炒飯");

  // Leaving the demo is signing out, as everywhere (DAN-94).
  const signOut = page.getByTestId("sign-out").filter({ visible: true });
  await expect(signOut).toHaveText("Sign out");
  await signOut.click();
  await expect(page.getByTestId("sign-in").filter({ visible: true })).toBeVisible();
});

test("a link with ?demo=1 opens the demo straight on the orders board", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(page.getByTestId("connection-status")).toContainText("Demo");
  // Without it, nobody signed in is sent to the sign-in page.
  await page.evaluate(() => localStorage.clear());
  await page.goto("/shop/orders");
  await expect(page.getByTestId("sign-in")).toBeVisible();
});
