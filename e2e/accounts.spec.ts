import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { openSettings } from "./settings";
import { expect, test, type Page } from "@playwright/test";
import { addDish, backToOrders, openTill, placeOrder } from "./create-order";
import { chooseKindAndSkipSetup, finishJoining, joinToSetup, type ShopKind } from "./cloud-join";
import { allergensAsked } from "./cloud-shop";

/**
 * Accounts in the Dan cloud, end to end: the way to sign up, an invite link made
 * by command, joining, building a menu, taking an order, signing in again
 * with the owner's email (the only way in: there are no staff PINs, DAN-94),
 * what was done in Settings, Activity, and a password-reset link.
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

/** Sign out is under Settings, Account (RK, 17 Dec 2026, DAN-161). Only an open shop asks first (DAN-270): this one ended its set-up without a phone number, so it is closed (DAN-273). */
async function signOut(page: Page) {
  await openSettings(page, "account");
  await page.getByTestId("sign-out").filter({ visible: true }).click();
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

  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await ready(page);
  // Anyone can ask to join: the form is on the website, one tap from the sign-in (DAN-196). This is what it sends.
  await expect(page.getByTestId("sign-up")).toHaveAttribute("href", "https://www.dan.partners/join/");
  const asked = await request.post(`${cloud}/graphql`, {
    data: { query: "mutation($email: String!) { joinWaitlist(email: $email) }", variables: { email } },
  });
  expect(await asked.json()).toEqual({ data: { joinWaitlist: true } });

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
  // Who uses the name and the email, and where to read how (DAN-288).
  await expect(page.getByTestId("join-privacy")).toContainText("Slashie Ltd, trading as Dan Partners, uses your name and email to run your account.");
  await expect(page.getByTestId("join-privacy").getByRole("link")).toHaveAttribute("href", "https://www.dan.partners/privacy/#owner");
  // Joining is a page a step (DAN-77): who you are, then your shop.
  await page.getByLabel("Your name").fill("Mei Chan");
  // A password too short to be one is caught here, before the shop is asked about.
  await page.getByLabel("Choose a password").fill("short");
  await page.getByTestId("step-next").click();
  await expect(page.getByTestId("join-error")).toContainText("at least 10 characters");
  await page.getByLabel("Choose a password").fill(password);
  await page.getByTestId("step-next").click();
  await expect(page.getByTestId("join")).toHaveAttribute("data-step", "shop");
  // Sent by a password manager, past the page's own code, a password goes in the post and not in the address (DAN-190).
  await expect(page.getByTestId("join")).toHaveAttribute("method", "post");
  await page.getByLabel("Shop name").fill(shopName);
  await expect(page.getByLabel("Web address")).toHaveValue(address);
  await expect(page.getByTestId("join-address")).toHaveAttribute("data-available", "true");
  await expect(page.getByTestId("join-address")).toContainText("is free.");
  // A name Dan keeps is not available. (One another shop has is tried further down, once this shop has its name.)
  await page.getByLabel("Web address").fill("support");
  await expect(page.getByTestId("join-address")).toHaveAttribute("data-available", "false");
  await page.getByLabel("Web address").fill(address);
  await expect(page.getByTestId("join-address")).toHaveAttribute("data-available", "true");
  // Back keeps what was typed.
  await page.getByTestId("step-back").click();
  await expect(page.getByLabel("Your name")).toHaveValue("Mei Chan");
  await page.getByTestId("step-next").click();
  await expect(page.getByLabel("Shop name")).toHaveValue(shopName);
  // Dan's terms: which language applies, and a copy to keep, before they are accepted (DAN-288).
  await page.getByTestId("step-next").click();
  await expect(page.getByTestId("terms-english")).toContainText("These terms are in English, and the English version applies.");
  // Accepting them emails a copy too (DAN-292).
  await expect(page.getByTestId("terms-english")).toContainText("We will also email them to you.");
  const version = await page.getByTestId("terms-version").innerText();
  const [copy] = await Promise.all([page.waitForEvent("download"), page.getByTestId("terms-download").click()]);
  expect(copy.suggestedFilename()).toBe(`dan-terms-${version}.txt`);
  expect(readFileSync(await copy.path(), "utf8")).toBe(`Dan's terms for shops\nVersion ${version}\n\n${await page.getByTestId("terms-text").evaluate((box) => box.textContent)}\n`);
  await page.getByTestId("join-agree").check();
  await finishJoining(page);

  // A new shop opens on the guided setup, in the cloud. Its first step asks the kind of shop.
  await chooseKindAndSkipSetup(page, "restaurant");
  // Every shop starts the same (DAN-93): no business type, and an empty menu.
  await page.getByRole("link", { name: /^Menu/ }).first().click();
  await expect(page.getByRole("heading", { name: "Menu" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("menu-empty")).toBeVisible();
  await expect(page.getByTestId("draft-badge")).toHaveCount(0);
  // One light, the Dan cloud's (DAN-94).
  const light = page.getByTestId("connection-status").filter({ visible: true });
  await expect(light).toHaveCount(1);
  await expect(light).toHaveAttribute("data-cloud", "connected");
  await expect(light).toContainText("Dan cloud: Connected");
  await expect(page.getByTestId("signed-in-as").first()).toContainText("Owner");
  await expect(page.getByText(shopName).first()).toBeVisible();

  // Categories, then items. The menu starts empty.
  await page.getByTestId("menu-tools").getByRole("button", { name: /^(Add category|Edit categories)$/ }).click();
  const newCategory = page.getByTestId("category-new");
  const categoryRows = page.getByTestId("category-row");
  const had = await categoryRows.count();
  expect(had).toBe(0);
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

  await page.getByRole("button", { name: "Add item" }).click();
  const dish = page.getByTestId("dish-form");
  // The form offers the next free number.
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
  // (A row has more than one button named after its item: the row itself comes first.)
  await expect(page.getByRole("button", { name: /Sourdough loaf/ }).first()).toContainText("£4.50");
  // A second item, then it is removed for good.
  await page.getByRole("button", { name: "Add item" }).click();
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

  // An order at the till: the cloud numbers it at once, from 1.
  await openTill(page);
  await addDish(page, Number(loaf));
  await expect(page.getByText("Sourdough loaf").first()).toBeVisible();
  // Saying whether it is paid sends it (DAN-75, DAN-91).
  await placeOrder(page);
  await expect(page.getByText(/Order placed/)).toBeVisible();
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

  // Only the owner signs in (RK, 1 Dec 2026, DAN-94): the page offers no staff PIN.
  await signOut(page);
  await expect(signIn.getByRole("button", { name: "Staff PIN" })).toHaveCount(0);
  await expect(signIn.getByLabel("Shop address name")).toHaveCount(0);
  await signIn.getByLabel("Email", { exact: true }).fill(email);
  await signIn.getByLabel("Password").fill(password);
  await signIn.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();

  // The owner sees what was done in Settings, Activity (DAN-94): each sign-in and the order taken.
  await openSettings(page, "activity");
  const log = page.getByTestId("activity").filter({ visible: true });
  await expect(log.locator('[data-testid="activity-entry"][data-action="signed_in"]')).not.toHaveCount(0);
  await expect(log.locator('[data-testid="activity-entry"][data-action="signed_in"]').first().getByTestId("activity-who")).toHaveText("Mei Chan");
  await expect(log.locator('[data-testid="activity-entry"][data-action="order_taken"]').first()).toContainText("#0001");
  // Who: the owner, or online customers. This shop has had no online order yet.
  await expect(log.getByTestId("activity-by").locator("option")).toHaveText(["Everyone", "Owner", "Online customer"]);
  await log.getByTestId("activity-by").selectOption({ label: "Owner" });
  await expect(log.locator('[data-testid="activity-entry"][data-action="order_taken"]')).toHaveCount(1);
  await log.getByTestId("activity-by").selectOption({ label: "Online customer" });
  await expect(log.getByTestId("activity-empty")).toBeVisible();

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
  await second.getByLabel("Web address").fill(address);
  await expect(second.getByTestId("join-address")).toHaveAttribute("data-available", "false");
  await second.close();
  await stranger.goto("/join");
  await expect(stranger.getByTestId("link-invalid")).toBeVisible();

  // A reset link from Dan: a new password, and the old one stops.
  const reset = linkIn(danCloud("shop", "reset-link", email), "reset");
  await stranger.goto(reset);
  await expect(stranger.getByTestId("new-password")).toContainText(email);
  await expect(stranger.getByTestId("new-password")).toHaveAttribute("method", "post");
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

  // The owner changes their own password under Settings, Account (DAN-161). Another sign-in ends; this one stays.
  const signInAs = async (p: string) =>
    (await (
      await request.post(`${cloud}/graphql`, {
        headers: { origin: "http://localhost:3000" },
        data: { query: "mutation($e: String!, $p: String!) { signIn(email: $e, password: $p) { token } }", variables: { e: email, p } },
      })
    ).json()) as { data?: { signIn: { token: string } }; errors?: { extensions?: { code?: string } }[] };
  const elsewhere = (await signInAs("four brand new words")).data!.signIn.token;
  await stranger.goto("/shop/orders");
  await expect(stranger.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
  await openSettings(stranger, "account");
  // The fields stay shut until they are asked for (DAN-185).
  const passwordCard = stranger.getByTestId("account-password").filter({ visible: true });
  await passwordCard.getByTestId("account-password-open").click();
  const change = stranger.getByTestId("account-password-form").filter({ visible: true });
  await expect(change).toHaveAttribute("method", "post");
  await change.getByLabel("Current password").fill("not my password at all");
  await change.getByLabel("New password", { exact: true }).fill("five quite new words");
  await change.getByLabel("Type it again").fill("five quite new words");
  await change.getByRole("button", { name: "Change password" }).click();
  await expect(change.getByTestId("account-password-error")).toContainText("not your current password");
  await change.getByLabel("Current password").fill("four brand new words");
  await change.getByLabel("Type it again").fill("five quite new wordz");
  await change.getByRole("button", { name: "Change password" }).click();
  await expect(change.getByTestId("account-password-error")).toContainText("do not match");
  await change.getByLabel("Type it again").fill("five quite new words");
  await change.getByRole("button", { name: "Change password" }).click();
  // Changed: the fields shut, the card says so, and they open empty.
  await expect(passwordCard.getByTestId("account-password-changed")).toContainText("Password changed");
  await expect(change).toHaveCount(0);
  await passwordCard.getByTestId("account-password-open").click();
  await expect(change.getByLabel("Current password")).toHaveValue("");
  await expect(passwordCard.getByTestId("account-password-changed")).toHaveCount(0);
  await change.getByRole("button", { name: "Cancel" }).click();
  const ended = await request.post(`${cloud}/graphql`, {
    headers: { origin: "http://localhost:3000", authorization: `Bearer ${elsewhere}` },
    data: { query: "{ me { name } }" },
  });
  expect(((await ended.json()) as { errors?: { extensions?: { code?: string } }[] }).errors?.[0]?.extensions?.code).toBe("unauthorized");
  expect((await signInAs("four brand new words")).errors?.[0]?.extensions?.code).toBe("unauthorized");
  expect((await signInAs("five quite new words")).data?.signIn.token).toBeTruthy();
  // This sign-in carries on.
  await stranger.getByRole("link", { name: /^Orders/ }).first().click();
  await expect(stranger.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(stranger.getByTestId("signed-in-as").first()).toContainText("Owner");

  // Dan's list of shops has it, with its owner. There is no shop server to list (DAN-94).
  const shops = danCloud("shop", "list");
  expect(shops).toMatch(new RegExp(`${shopName}\\s+${address}\\s.*${email}`));
  expect(shops).not.toContain("shop server");
});

test("a new shop that picks E-commerce, goes back and picks Takeaway asks its customers about allergens (DAN-199)", async ({ page }) => {
  test.skip(!on, "Needs a running Dan cloud and its command; see the comment at the top.");
  test.setTimeout(120_000);
  const address = await joinToSetup(page, "wrong-pick");
  const pick = async (kind: ShopKind) => {
    await page.getByTestId(`setup-type-${kind}`).getByRole("radio").check();
    await page.getByTestId("setup-continue").click();
    await expect(page.getByTestId("setup-step-details")).toBeVisible({ timeout: 20_000 });
  };
  await pick("retail");
  // Nothing on sale yet, so nothing that carries an allergen.
  expect(await allergensAsked(page.request, address)).toMatchObject({ on: false });
  await page.getByTestId("setup-back").click();
  await pick("takeaway");
  expect(await allergensAsked(page.request, address)).toMatchObject({ on: true });
});
