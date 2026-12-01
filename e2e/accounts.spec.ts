import { execFileSync } from "node:child_process";
import { expectPinCannotSee, openSettings } from "./settings";
import { expect, test, type Page } from "@playwright/test";
import { backToOrders, openTill, placeOrder } from "./create-order";
import { chooseKindAndSkipSetup, finishJoining } from "./cloud-join";

/**
 * Accounts in the Dan cloud, end to end: the waiting list, an invite link made
 * by command, joining, building a menu, taking an order, signing in again with
 * an email and with the counter PIN, and a password-reset link.
 *
 * Needs a running Dan cloud that allows this dashboard's address, the
 * dashboard built with NEXT_PUBLIC_DAN_CLOUD_URL pointing at it, and the
 * cloud's command to make links with:
 *
 *   DAN_E2E_ACCOUNTS=1 DAN_E2E_CLOUD=http://localhost:2290 \
 *   DAN_E2E_CLOUD_BIN=../cloud/target/debug/dan-cloud \
 *   DAN_E2E_CLOUD_MONGODB_URI=mongodb://127.0.0.1:27017 DAN_E2E_CLOUD_DATABASE=dan_c9 \
 *   npx playwright test accounts
 */
const cloud = process.env.DAN_E2E_CLOUD;
const bin = process.env.DAN_E2E_CLOUD_BIN;
/** The customer site the cloud lets order from its shops (DAN_SHOP_SITE). */
const customerSite = process.env.DAN_E2E_CUSTOMER_ORIGIN ?? "http://localhost:3001";
const on = Boolean(process.env.DAN_E2E_ACCOUNTS && cloud && bin);

/** Runs the cloud's command, as Dan would. */
function danCloud(...args: string[]): string {
  return execFileSync(bin!, args, {
    encoding: "utf8",
    env: {
      ...process.env,
      DAN_MONGODB_URI: process.env.DAN_E2E_CLOUD_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
      DAN_DATABASE: process.env.DAN_E2E_CLOUD_DATABASE ?? "dan_cloud",
      DAN_DASHBOARD_ORIGINS: "http://localhost:3000",
    },
  });
}

/** The link in a command's output. */
function linkIn(output: string, page: "join" | "reset"): string {
  const found = output.match(new RegExp(`http://localhost:3000/${page}#[0-9a-f]{64}`));
  expect(found, output).not.toBeNull();
  return found![0];
}

async function ready(page: Page) {
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
}

async function signOut(page: Page) {
  await page.getByTestId("sign-out").click();
  await expect(page.getByTestId("sign-in")).toBeVisible();
}

test("a business joins from the waiting list, builds its menu, takes an order and signs in again", async ({ page, browser, request }) => {
  test.skip(!on, "Needs a running Dan cloud and its command; see the comment at the top.");
  test.setTimeout(240_000);
  const stamp = Date.now().toString(36);
  const email = `owner-${stamp}@e2e.example`;
  const shopName = `E2E Bakery ${stamp}`;
  const address = `e2e-bakery-${stamp}`;
  const password = "three small words";
  await page.setViewportSize({ width: 1280, height: 900 });

  // Anyone can leave an email.
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await ready(page);
  // The waiting list has a page of its own, one tap from the sign-in (DAN-77).
  await page.getByTestId("open-waitlist").click();
  const waitlist = page.getByTestId("waitlist");
  await waitlist.getByLabel("Your email").fill("someone@nodot");
  await waitlist.getByRole("button", { name: "Join the waiting list" }).click();
  await expect(waitlist.getByRole("alert")).toContainText("does not look like an email");
  await waitlist.getByLabel("Your email").fill(email);
  await waitlist.getByRole("button", { name: "Join the waiting list" }).click();
  await expect(page.getByTestId("waitlist-done")).toContainText("You are on the list");
  await page.getByTestId("waitlist-back").click();

  // Nobody can sign in with it yet.
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("sign-in-error")).toContainText("email or password is not right");

  // Dan sees the list and makes an invite link for the email.
  expect(danCloud("waitlist", "list")).toMatch(new RegExp(`${email}\\s+asked \\S+\\s+waiting`));
  const invite = linkIn(danCloud("waitlist", "invite", email), "join");
  expect(danCloud("waitlist", "list")).toMatch(new RegExp(`${email}.*invited`));

  // The invited person sets up the shop.
  await page.goto(invite);
  await expect(page.getByTestId("join-email")).toHaveText(email);
  // The token is taken out of the address bar.
  expect(new URL(page.url()).hash).toBe("");
  // Joining is a page a step (DAN-77): who you are, then your shop.
  await page.getByLabel("Your name").fill("Mei Chan");
  // A password too short to be one is caught here, before the shop is asked about.
  await page.getByLabel("Choose a password").fill("short");
  await page.getByTestId("step-next").click();
  await expect(page.getByTestId("join-error")).toContainText("at least 10 characters");
  await page.getByLabel("Choose a password").fill(password);
  await page.getByTestId("step-next").click();
  await expect(page.getByTestId("join")).toHaveAttribute("data-step", "shop");
  await page.getByLabel("Shop name").fill(shopName);
  await expect(page.getByLabel("Address name")).toHaveValue(address);
  await expect(page.getByTestId("join-address")).toHaveAttribute("data-available", "true");
  await expect(page.getByTestId("join-address")).toContainText("is free.");
  // A name Dan keeps is not available. (One another shop has is tried further down, once this shop has its name.)
  await page.getByLabel("Address name").fill("support");
  await expect(page.getByTestId("join-address")).toHaveAttribute("data-available", "false");
  await page.getByLabel("Address name").fill(address);
  await expect(page.getByTestId("join-address")).toHaveAttribute("data-available", "true");
  // Back keeps what was typed.
  await page.getByTestId("step-back").click();
  await expect(page.getByLabel("Your name")).toHaveValue("Mei Chan");
  await page.getByTestId("step-next").click();
  await expect(page.getByLabel("Shop name")).toHaveValue(shopName);
  await finishJoining(page);

  // A new shop opens on the guided setup, in the cloud. The business type is chosen there (not on the invite page).
  await expect(page.getByLabel("Restaurant")).toHaveCount(0);
  await chooseKindAndSkipSetup(page, "Restaurant");
  // The restaurant's starter dishes are drafts on the menu, which the owner can delete.
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await expect(page.getByRole("heading", { name: "Menu" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("draft-badge").first()).toBeVisible();
  await expect(page.getByTestId("connection-status").first()).toHaveAttribute("data-home", "cloud");
  await expect(page.getByTestId("signed-in-as").first()).toContainText("Owner");
  await expect(page.getByText(shopName).first()).toBeVisible();

  // Categories, then dishes. The restaurant's starter menu is already there, so counts are from what it has.
  await page.getByTestId("menu-tools").getByRole("button", { name: /^(Add category|Edit categories)$/ }).click();
  const newCategory = page.getByTestId("category-new");
  const categoryRows = page.getByTestId("category-row");
  const had = await categoryRows.count();
  await newCategory.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByTestId("category-error")).toContainText("needs a name");
  await newCategory.getByLabel("Name", { exact: true }).fill("Bread");
  await newCategory.getByRole("button", { name: "Add category" }).click();
  await expect(categoryRows).toHaveCount(had + 1);
  await newCategory.getByLabel("Name", { exact: true }).fill("Drinks");
  await newCategory.getByLabel("Chinese name (optional)").fill("飲品");
  await newCategory.getByRole("button", { name: "Add category" }).click();
  await expect(categoryRows).toHaveCount(had + 2);
  // Drinks moves above Bread, then goes: it is empty.
  await page.getByRole("button", { name: "Move up: Drinks" }).click();
  await expect(categoryRows.nth(had)).toHaveAttribute("data-category", "Drinks");
  await expect(categoryRows.nth(had + 1)).toHaveAttribute("data-category", "Bread");
  await categoryRows.nth(had).getByRole("button", { name: "Remove" }).click();
  await expect(categoryRows).toHaveCount(had + 1);
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: /^Bread/ }).filter({ visible: true }).click();
  await expect(page.getByTestId("category-empty")).toBeVisible();

  await page.getByRole("button", { name: "Add dish" }).click();
  const dish = page.getByTestId("dish-form");
  // The form offers the next free number, after the starter dishes.
  const loaf = Number(await dish.locator('input[name="dish-number"]').inputValue());
  expect(loaf).toBeGreaterThan(0);
  await dish.getByRole("button", { name: "Add to menu" }).click();
  await expect(page.getByTestId("dish-error")).toContainText("Check the number, names and price");
  await dish.locator('input[name="dish-name"]').fill("Sourdough loaf");
  await dish.locator('input[name="dish-price"]').fill("4.50");
  // Allergens are their own section of the item editor; Add works from any of them (DAN-77).
  await page.getByTestId("dish-section-carries").click();
  await dish.getByLabel("Gluten").check();
  await dish.getByRole("button", { name: "Add to menu" }).click();
  await expect(page.getByTestId("menu-notice")).toHaveText("Added.");
  // (A row has more than one button named after its dish: the row itself comes first.)
  await expect(page.getByRole("button", { name: /Sourdough loaf/ }).first()).toContainText("£4.50");
  // A second dish, then it is removed for good.
  await page.getByRole("button", { name: "Add dish" }).click();
  await expect(dish.locator('input[name="dish-number"]')).toHaveValue(String(loaf + 1));
  await dish.locator('input[name="dish-name"]').fill("Stale loaf");
  await dish.locator('input[name="dish-price"]').fill("1");
  await dish.getByRole("button", { name: "Add to menu" }).click();
  await page.getByRole("button", { name: /Stale loaf/ }).first().click();
  await page.getByTestId("dish-remove").click();
  await page.getByTestId("dish-remove-confirm").click();
  await expect(page.getByTestId("menu-notice")).toHaveText("Removed.");
  await expect(page.getByRole("button", { name: /Stale loaf/ })).toHaveCount(0);

  // The shop's details.
  await openSettings(page, "shop");
  const details = page.getByTestId("shop-details");
  await expect(details.getByLabel("Shop name")).toHaveValue(shopName);
  await details.getByLabel("Phone").fill("020 7946 0000");
  await details.getByLabel("Town or city").fill("London");
  await details.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByTestId("shop-details-status")).toHaveText("Saved.");
  await expect(page.getByTestId("counter-pin")).toHaveCount(0);

  // Staff, each with their own name and PIN (DAN-44). There is no shared PIN.
  await openSettings(page, "staff");
  const staff = page.getByTestId("staff-settings").filter({ visible: true });
  // A PIN works only in a shop that has the shop server (DAN-79). This shop has none:
  // the page says so, with the way to buy it, and staff can still be added ready for then.
  await expect(staff.getByTestId("staff-needs-server")).toContainText("Staff PINs need the shop server");
  await expect(staff.getByTestId("staff-to-subscription")).toBeVisible();
  await expect(staff.getByTestId("staff-empty")).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await staff.getByLabel("Name", { exact: true }).fill("Kit Chan");
  await staff.getByLabel("Their PIN").fill("2468");
  await staff.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("staff-status")).toContainText("Kit Chan is added. They can sign in once your shop has the shop server.");
  await expect(staff.getByTestId("staff-name")).toHaveText(["Kit Chan"]);
  page.once("dialog", (dialog) => void dialog.accept());
  await staff.getByLabel("Name", { exact: true }).fill("kit chan");
  await staff.getByLabel("Their PIN").fill("1111");
  await staff.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("staff-status")).toContainText("already has that name");

  // An order at the till: with no shop machine, the cloud numbers it at once, from 1.
  await openTill(page);
  for (const key of String(loaf)) await page.getByRole("button", { name: key, exact: true }).click();
  await expect(page.getByText("Sourdough loaf").first()).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // Saying how it is paid sends it (DAN-75).
  await placeOrder(page);
  await expect(page.getByText(/Sent to the kitchen/)).toBeVisible();
  await backToOrders(page);
  await expect(page.getByTestId("docket-number").first()).toContainText("1");

  // The shop answers customers already: the cloud's one address, naming the shop (DAN-45).
  const answer = await request.post(`${cloud}/graphql?shop=${address}`, {
    headers: { origin: customerSite, "content-type": "application/json" },
    data: { query: "{ shop { name phone } }" },
  });
  expect(answer.ok()).toBeTruthy();
  expect((await answer.json()).data.shop).toEqual({ name: shopName, phone: "020 7946 0000" });

  // (Pages already visited can stay in the document, hidden: look inside the sign-in form.)
  const signIn = page.getByTestId("sign-in");
  // Signing in again: a wrong password says little, the right one finds the shop.
  await signOut(page);
  await signIn.getByLabel("Email", { exact: true }).fill(email);
  await signIn.getByLabel("Password").fill("not the password");
  await signIn.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("sign-in-error")).toContainText("email or password is not right");
  await signIn.getByLabel("Password").fill(password);
  await signIn.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(page.getByTestId("docket-number").first()).toContainText("1");

  // Staff do not sign in here (RK, 1 Dec 2026, DAN-79): a PIN is for a shop that has the
  // shop server, and staff use it on the tablets in the shop. The page says so.
  await signOut(page);
  await expect(signIn.getByRole("button", { name: "Staff PIN" })).toHaveCount(0);
  await expect(signIn.getByLabel("Shop address name")).toHaveCount(0);
  await expect(page.getByTestId("staff-where").filter({ visible: true })).toContainText("tablets in your shop");
  const staffIn = async (pin: string) => {
    const answer = await request.post(`${cloud}/graphql`, {
      headers: { origin: "http://localhost:3000" },
      data: {
        query: "mutation($s: String!, $n: String!, $p: String!) { signInStaff(shop: $s, name: $n, pin: $p) { staff { name role } } }",
        variables: { s: address, n: "KIT CHAN", p: pin },
      },
    });
    return (await answer.json()) as { data?: { signInStaff?: { staff: { name: string; role: string } } } | null; errors?: { extensions?: { code?: string } }[] };
  };
  // With no shop server the cloud refuses the right PIN, and says why.
  expect((await staffIn("2468")).errors?.[0]?.extensions?.code).toBe("shop_server_needed");
  // Dan switches the shop server on: the PIN is taken, so a tablet at the shop's machine can
  // carry on through the cloud. A wrong PIN is still refused, and a name is any capitals.
  danCloud("shop", "activate", address, "--without-payment");
  expect((await staffIn("0000")).errors?.[0]?.extensions?.code).toBe("unauthorized");
  expect((await staffIn("2468")).data?.signInStaff?.staff).toEqual({ name: "Kit Chan", role: "counter" });
  // What staff can and cannot do once signed in is checked where they sign in, at a shop's
  // machine: e2e/real-server.spec.ts and e2e/settings.spec.ts.

  // The owner sees who did what: the activity log, and who took each order.
  await signIn.getByLabel("Email", { exact: true }).fill(email);
  await signIn.getByLabel("Password").fill(password);
  await signIn.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  // With the shop server on, Settings, Staff no longer says one is needed.
  await openSettings(page, "staff");
  await expect(page.getByTestId("staff-settings").filter({ visible: true }).getByTestId("staff-where")).toBeVisible();
  await expect(page.getByTestId("staff-needs-server")).toHaveCount(0);
  await openSettings(page, "staff");
  await page.getByTestId("activity-link").filter({ visible: true }).click();
  const log = page.getByTestId("activity").filter({ visible: true });
  // The owner signed in since, so Kit's sign-in is not the newest.
  await expect(log.locator('[data-testid="activity-entry"][data-action="signed_in"]').filter({ hasText: "Kit Chan" }).first()).toBeVisible();
  await expect(log.locator('[data-testid="activity-entry"][data-action="order_taken"]').first()).toBeVisible();
  await expect(log.locator('[data-testid="activity-entry"][data-action="addStaff"]').first()).toBeVisible();

  // The invite is spent.
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(invite);
  await expect(stranger.getByTestId("link-invalid")).toContainText("has been used or has run out");
  // Someone else, invited after, cannot take this shop's address name.
  const second = await (await browser.newContext()).newPage();
  await second.goto(linkIn(danCloud("waitlist", "invite", `second-${stamp}@e2e.example`), "join"));
  await second.getByLabel("Your name").fill("Jo Park");
  await second.getByLabel("Choose a password").fill(password);
  await second.getByTestId("step-next").click();
  await second.getByLabel("Shop name").fill("Another Bakery");
  await second.getByLabel("Address name").fill(address);
  await expect(second.getByTestId("join-address")).toHaveAttribute("data-available", "false");
  await second.close();
  await stranger.goto("/join");
  await expect(stranger.getByTestId("link-invalid")).toBeVisible();

  // A reset link from Dan: a new password, and the old one stops.
  const reset = linkIn(danCloud("shop", "reset-link", email), "reset");
  await stranger.goto(reset);
  await expect(stranger.getByTestId("new-password")).toContainText(email);
  await stranger.getByLabel("New password").fill("four brand new words");
  await stranger.getByLabel("Type it again").fill("four brand new wordz");
  await stranger.getByRole("button", { name: "Save and sign in" }).click();
  await expect(stranger.getByTestId("new-password-error")).toContainText("do not match");
  await stranger.getByLabel("Type it again").fill("four brand new words");
  await stranger.getByRole("button", { name: "Save and sign in" }).click();
  await expect(stranger.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
  await expect(stranger.getByTestId("signed-in-as").first()).toContainText("Owner");
  const old = await request.post(`${cloud}/graphql`, {
    headers: { origin: "http://localhost:3000" },
    data: { query: "mutation($e: String!, $p: String!) { signIn(email: $e, password: $p) { token } }", variables: { e: email, p: password } },
  });
  expect(((await old.json()) as { errors?: { extensions?: { code?: string } }[] }).errors?.[0]?.extensions?.code).toBe("unauthorized");
  await stranger.goto(reset);
  await expect(stranger.getByTestId("link-invalid")).toBeVisible();

  // Its shop server was switched on above, so the list says both.
  expect(danCloud("shop", "list")).toMatch(new RegExp(`${shopName}\\s+${address}\\s+cloud \\+ shop server\\s+${email}`));
});
