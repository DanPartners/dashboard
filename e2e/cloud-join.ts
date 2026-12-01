import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";

/*
 * Joining Dan in the cloud, for tests that need a brand new shop. They need a
 * running Dan cloud and its command, as e2e/accounts.spec.ts describes.
 */
const cloudBin = process.env.DAN_E2E_CLOUD_BIN;
export const cloudOn = Boolean(process.env.DAN_E2E_ACCOUNTS && process.env.DAN_E2E_CLOUD && cloudBin);
export const cloudSkip = "Needs a running Dan cloud and its command; see e2e/accounts.spec.ts.";

/**
 * Invites a new address with the cloud's command (as Dan does by hand), then
 * joins with the link. The invite page no longer asks for the kind of shop:
 * the guided setup opens first and the kind is chosen there (its first step).
 * The rest of the setup is skipped. Ends on the orders board, with the
 * starter items the kind comes with (drafts) on the menu.
 */
export async function joinNewShop(page: Page, kind: "Online shop" | "Restaurant", label: string) {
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
  await finishJoining(page);
  await chooseKindAndSkipSetup(page, kind);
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

/** The guided setup of a new shop: pick the kind on step 1, skip the rest (card payments are passed over by themselves). */
export async function chooseKindAndSkipSetup(page: Page, kind: "Online shop" | "Restaurant") {
  await expect(page.getByTestId("setup-step-type")).toBeVisible({ timeout: 20_000 });
  // The first step asks how the shop works, not what kind it is (DAN-63): a
  // restaurant here is "Dine in and takeaway", an online shop "Online shop".
  await page.getByTestId(`setup-flow-${kind === "Restaurant" ? "dine_in_and_takeaway" : "online_shop"}`).getByRole("radio").check();
  await page.getByTestId("setup-continue").click();
  // Business details, then how customers order and pay, then the starter items: each skipped.
  for (const step of ["details", "ordering", "items"]) {
    await expect(page.getByTestId(`setup-step-${step}`)).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("setup-skip").click();
  }
  await expect(page.getByTestId("setup-done")).toBeVisible();
  await page.getByTestId("setup-finish").click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });
}
