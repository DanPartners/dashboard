import { expect, test, type APIRequestContext } from "@playwright/test";
import { cloudCommand, cloudShopOn, cloudShopSkip, customerSite, makeCloudShop, signInOwner } from "./cloud-shop";
import { openSettings } from "./settings";

/**
 * The owner connects a domain of their own (DAN-52 part B, DAN-123), on Dan
 * Pro, and Settings says what Dan Pro adds. Against a local Dan cloud
 * (e2e/cloud-shop.ts) started with DAN_DNS_URL at the stand-in for DNS over
 * HTTPS (the admin app's e2e/stand-ins/dns.mjs), whose address goes in
 * DAN_E2E_DNS, DAN_OWN_DOMAIN_CNAME=b9873fdfead3f38d.vercel-dns-017.com, and
 * DAN_OWN_ADDRESS_URL at the local ordering site: the cloud opens an own
 * address before it can be the main one (DAN-258), and this one is nowhere.
 */
test.skip(!cloudShopOn || !customerSite || !process.env.DAN_E2E_DNS, `${cloudShopSkip} Own domains also need DAN_E2E_DNS (README).`);

const VERCEL = "b9873fdfead3f38d.vercel-dns-017.com";

/** Sets what the stand-in DNS answers for a name and type. */
async function dns(request: APIRequestContext, name: string, type: string, data: string | null) {
  const answer = await request.post(`${process.env.DAN_E2E_DNS}/records`, { data: { name, type, answer: data === null ? null : [{ name, type, data }] } });
  expect(answer.ok()).toBeTruthy();
}

test("on Dan Pro the owner adds their own domain, adds the record shown, and Dan connects it; Settings says what Dan Pro adds", async ({ page, request }) => {
  test.setTimeout(240_000);
  const shop = await makeCloudShop(request, "domains", { acceptDeal: false });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signInOwner(page, shop);

  // Dan Basic: one line at the top of Settings says what Pro adds, and leads to Account, Dan Plan (DAN-161).
  await page.getByRole("link", { name: /^Settings/ }).first().click();
  const note = page.getByTestId("settings-pro-note").filter({ visible: true });
  await expect(note).toHaveText("Dan Pro adds your own address and an AI assistant, and more as it arrives. Ask Dan to move your shop to Pro.");
  await note.click();
  await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Basic");

  // Dan moves the shop to Pro; a running cloud applies it within a minute.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("plan-name").filter({ visible: true })).toHaveText("Dan Pro", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await page.getByRole("link", { name: /^Settings/ }).first().click();
  await expect(note).toHaveText("Your shop is on Dan Pro. Your own address is in Settings, Domain. The AI assistant is in Settings, AI assistant.");
  await expect(note).toHaveAttribute("href", /\/shop\/settings\/account$/);

  // Their domain is at Cloudflare, with no record for Dan yet.
  const zone = `${shop.address}.co.uk`;
  await dns(request, zone, "NS", "dina.ns.cloudflare.com.");
  // The ordering site is at Vercel's current address, so that is the one a root domain is told to point at.
  await dns(request, new URL(customerSite).hostname, "A", "216.198.79.1");
  await openSettings(page, "domain");
  const own = page.getByTestId("own-domains").filter({ visible: true });
  await expect(own.getByTestId("own-domain-add")).toContainText("Up to 3 domains.");

  // Typed as people do: with https:// and capitals. The record to add, at the company that runs their DNS.
  await own.getByTestId("own-domain-input").fill(`https://Order.${zone}/`);
  await own.getByTestId("own-domain-add-button").click();
  await expect(own.getByTestId("own-domain-notice")).toHaveText(`order.${zone} is added. Now add the record shown for it.`);
  const order = own.locator(`[data-testid="own-domain-request"][data-domain="order.${zone}"]`);
  await expect(order.getByTestId("own-domain-status")).toHaveText("Waiting for your DNS record");
  await expect(order).toContainText("At Cloudflare, add this record:");
  await expect(order.getByTestId("own-domain-record-type")).toHaveText("CNAME");
  await expect(order.getByTestId("own-domain-record-name")).toHaveText("order");
  await expect(order.getByTestId("own-domain-record-value")).toHaveText(VERCEL);
  await expect(order.getByTestId("own-domain-cloudflare")).toHaveText("In Cloudflare, set Proxy status to DNS only (grey cloud).");
  await expect(order.getByTestId("own-domain-found")).toContainText("The record is not there yet.");
  await expect(own.getByTestId("own-domain-input")).toHaveValue("");

  // A refusal is in the owner's words.
  await own.getByTestId("own-domain-input").fill("shop.dan.partners");
  await own.getByTestId("own-domain-add-button").click();
  await expect(own.getByTestId("own-domain-error")).toContainText("That is not a domain Dan can use.");

  // The record is added; Check now finds it, and Dan is connecting it. Checks are at most every 20 seconds.
  await dns(request, `order.${zone}`, "CNAME", `${VERCEL}.`);
  await expect(async () => {
    await order.getByTestId("own-domain-check").click();
    await expect(order.getByTestId("own-domain-status")).toHaveText("Record found: Dan is connecting it", { timeout: 2000 });
  }).toPass({ timeout: 45_000, intervals: [5_000] });
  await expect(order.getByTestId("own-domain-ready")).toContainText("Nothing more to do.");
  await expect(order.getByTestId("own-domain-check")).toHaveCount(0);

  // The domain itself: an A record named @. With three, there is no room for a fourth.
  await own.getByTestId("own-domain-input").fill(zone);
  await own.getByTestId("own-domain-add-button").click();
  const root = own.locator(`[data-testid="own-domain-request"][data-domain="${zone}"]`);
  await expect(root.getByTestId("own-domain-record-type")).toHaveText("A");
  await expect(root.getByTestId("own-domain-record-name")).toHaveText("@");
  await expect(root.getByTestId("own-domain-record-value")).toHaveText("216.198.79.1");
  await expect(root).toContainText("@ means the domain itself.");
  await own.getByTestId("own-domain-input").fill(`menu.${zone}`);
  await own.getByTestId("own-domain-add-button").click();
  await expect(own.getByTestId("own-domain-full")).toHaveText("Your shop has 3 domains of its own, the most it can have. Remove one to add another.");

  // Removing one asks first, and makes room again.
  const menu = own.locator(`[data-testid="own-domain-request"][data-domain="menu.${zone}"]`);
  await menu.getByTestId("own-domain-remove").click();
  await expect(menu.getByTestId("own-domain-remove-ask")).toContainText("Dan stops connecting it.");
  await menu.getByTestId("own-domain-remove-confirm").click();
  await expect(menu).toHaveCount(0);
  await expect(own.getByTestId("own-domain-input")).toBeVisible();

  // Dan connects order. (here by hand, as the admin app's Connect does): it is live, and can be the main address.
  cloudCommand(["shop", "domain-add", shop.address, `order.${zone}`]);
  await page.reload();
  const live = own.locator(`[data-testid="own-domain-live"][data-domain="order.${zone}"]`);
  await expect(live).toContainText("Live");
  await expect(order).toHaveCount(0);
  const domain = page.getByTestId("domain-settings").filter({ visible: true });
  await domain.locator(`[data-testid="domain-main-domain"][value="order.${zone}"]`).check();
  await domain.getByTestId("domain-save").click();
  await expect(domain.getByTestId("domain-saved")).toContainText(`https://order.${zone}`);

  // Removed, it stops at once, and the main address is the one that always works again.
  await live.getByTestId("own-domain-remove").click();
  await expect(live.getByTestId("own-domain-remove-ask")).toContainText("It stops working for your shop at once.");
  await live.getByTestId("own-domain-remove-confirm").click();
  await expect(live).toHaveCount(0);
  await expect(domain.getByTestId("domain-main-order")).toBeChecked();

  // The shop's Activity has both.
  await openSettings(page, "activity");
  const activity = page.locator('[data-testid="activity-entry"]').filter({ visible: true });
  await expect(activity.filter({ hasText: "Added an own domain" }).first()).toBeVisible();
  await expect(activity.filter({ hasText: "Removed an own domain" }).first()).toBeVisible();
});
