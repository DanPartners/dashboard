import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";
import { SOLE_TRADER } from "./cloud-shop";

/*
 * Joining Dan in the cloud, for tests that need a brand new shop. They need a
 * running Dan cloud and its command, as e2e/accounts.spec.ts describes.
 */
const cloudBin = process.env.DAN_E2E_CLOUD_BIN;
export const cloudOn = Boolean(process.env.DAN_E2E_ACCOUNTS && process.env.DAN_E2E_CLOUD && cloudBin);
export const cloudSkip = "Needs a running Dan cloud and its command; see e2e/accounts.spec.ts.";

/** The kind of shop, as the setup's first step asks (DAN-143). */
export type ShopKind = "stall" | "retail" | "takeaway" | "cafe" | "restaurant";

/**
 * Invites a new address with the cloud's command (as Dan does by hand), then
 * joins with the link. The guided setup opens first and asks the kind of
 * shop (its first step), then the phone number (DAN-273); the rest of the setup is skipped. Ends on the
 * orders board. Every shop starts the same: an empty menu.
 */
export async function joinNewShop(page: Page, kind: ShopKind, label: string) {
  await joinToSetup(page, label);
  await chooseKindAndSkipSetup(page, kind);
}

/** Joins as `joinNewShop` does, and stops where the guided setup opens. The shop's address name. */
export async function joinToSetup(page: Page, label: string): Promise<string> {
  const stamp = Date.now().toString(36);
  const invite = execFileSync(cloudBin!, ["waitlist", "invite", `${label}-${stamp}@e2e.example`], {
    encoding: "utf8",
    env: {
      ...process.env,
      DAN_MONGODB_URI: process.env.DAN_E2E_CLOUD_MONGODB_URI ?? "mongodb://127.0.0.1:27017",
      DAN_DATABASE: process.env.DAN_E2E_CLOUD_DATABASE ?? "dan_cloud",
      DAN_DASHBOARD_ORIGINS: "http://localhost:3000",
    },
  }).match(/http:\/\/localhost:3000\/join#[0-9a-f]{64}/)![0];
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto(invite);
  // Joining is a page a step (DAN-77): who you are, then your shop, then Dan's terms when there are any.
  await page.getByLabel("Your name").fill("Sam Lee");
  await page.getByLabel("Choose a password").fill("three small words");
  await page.getByTestId("step-next").click();
  await page.getByLabel("Shop name").fill(`${label} ${stamp}`);
  await expect(page.getByTestId("join-address")).toHaveAttribute("data-available", "true");
  const address = await page.getByLabel("Web address").inputValue();
  await finishJoining(page);
  await expect(page.getByTestId("setup-step-type")).toBeVisible({ timeout: 20_000 });
  return address;
}

/**
 * From the shop's step of joining to the shop made. A cloud with terms
 * published asks for them on a last step (DAN-73); one with none does not.
 */
export async function finishJoining(page: Page) {
  const join = page.getByTestId("join");
  const last = page.getByTestId("join-submit");
  if ((await last.count()) === 0) {
    await page.getByTestId("step-next").click();
    await expect(join).toHaveAttribute("data-step", "terms");
    await page.getByTestId("join-agree").check();
  }
  await last.click();
}

/** Fills in who runs the shop (DAN-312) as one person in their own name: in the setup (`setup-business`), or in Settings, Shop (`business`). */
export async function fillBusiness(page: Page, form: "setup-business" | "business") {
  await page.locator(`#${form}-kind-sole_trader`).check();
  await page.locator(`#${form}-legal-name`).fill(SOLE_TRADER.legalName);
  await page.locator(`#${form}-address`).fill(SOLE_TRADER.businessAddress);
  await page.locator(`#${form}-email`).fill(SOLE_TRADER.email);
  await page.locator(`#${form}-allowed`).check();
}

/** The guided setup of a new shop: pick the kind of shop on step 1, give its phone number on step 2, say who runs it on step 3, skip the rest (card payments are passed over by themselves). */
export async function chooseKindAndSkipSetup(page: Page, kind: ShopKind) {
  await expect(page.getByTestId("setup-step-type")).toBeVisible({ timeout: 20_000 });
  // The first step asks the kind of shop (DAN-143): a stall, an e-commerce shop, a takeaway, a cafe or a restaurant.
  await expect(page.getByTestId("setup-type-stall")).toBeVisible();
  await expect(page.getByTestId("setup-type-retail")).toBeVisible();
  await expect(page.getByTestId("setup-type-takeaway")).toBeVisible();
  await expect(page.getByTestId("setup-type-cafe")).toBeVisible();
  await page.getByTestId(`setup-type-${kind}`).getByRole("radio").check();
  await page.getByTestId("setup-continue").click();
  // Business details: the phone number, which a shop that sells food needs before it opens, and what it is for (DAN-273).
  await expect(page.getByTestId("setup-step-details")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#setup-phone-hint")).toHaveText("Customers call this number when something goes wrong with an order.");
  await page.locator('[name="setup-phone"]').fill("01632 960123");
  await page.getByTestId("setup-continue").click();
  // Who runs the shop, which customers must see (DAN-312).
  await expect(page.getByTestId("setup-step-business")).toBeVisible({ timeout: 20_000 });
  await fillBusiness(page, "setup-business");
  await page.getByTestId("setup-continue").click();
  // How customers order and pay, then the items (none yet): each skipped.
  for (const step of ["ordering", "items"]) {
    await expect(page.getByTestId(`setup-step-${step}`)).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("setup-skip").click();
  }
  await expect(page.getByTestId("setup-done")).toBeVisible();
  await page.getByTestId("setup-finish").click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
}
