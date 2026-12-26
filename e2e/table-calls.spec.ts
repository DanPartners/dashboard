import { expect, test, type Browser, type Page } from "@playwright/test";
import { cloudCommand, cloudGraphql, cloudShopOn, cloudShopSkip, makeCloudShop, openAsOwner, orderingSite, tableService } from "./cloud-shop";

/*
 * Calls from tables (DAN-132), across the dashboard, the shop's local Dan
 * cloud and the ordering site. On Dan Basic the setting shows locked and a
 * phone at a table has no Call staff. On Dan Pro a guest calls for water and
 * the bill; the floor plan lists the calls, puts a bell on the table and
 * plays the call sound; Seen reaches the phone. What the owner switches off
 * goes from the phone live. Settings, Activity says what was switched on.
 *
 * DAN_PICTURES=<folder> also saves pictures of each step there.
 */
test.skip(!cloudShopOn, cloudShopSkip);

const pictures = process.env.DAN_PICTURES ?? "";

async function picture(page: Page, name: string) {
  if (!pictures) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${pictures}/${name}.png` });
}

/** A guest's phone: a browser of its own, so each phone has its own tab. */
async function phone(browser: Browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: pictures ? 2 : 1 });
  return context.newPage();
}

/** Sound waits for a real tap on the page, as on a tablet (see sounds.spec.ts). */
function soundWaitsForATap() {
  let tapped = false;
  const tap = (event: Event) => {
    if (event.isTrusted) tapped = true;
  };
  window.addEventListener("pointerdown", (event) => event.pointerType === "mouse" && tap(event), true);
  window.addEventListener("pointerup", tap, true);
  window.addEventListener("keydown", tap, true);
  const state = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "state")!.get!;
  const resume = AudioContext.prototype.resume;
  Object.defineProperty(AudioContext.prototype, "state", {
    configurable: true,
    get(this: AudioContext) {
      return tapped ? state.call(this) : "suspended";
    },
  });
  AudioContext.prototype.resume = function (this: AudioContext) {
    return tapped ? resume.call(this) : Promise.resolve();
  };
}

const played = (page: Page) => page.evaluate(() => ((window as unknown as { __danSounds?: { key: string }[] }).__danSounds ?? []).map((entry) => entry.key));
const tile = (page: Page, name: string) => page.locator(`[data-testid="floor-table"][data-table="${name}"]`);
const call = (page: Page, kind: string) => page.locator(`[data-testid="floor-call"][data-kind="${kind}"]`);
const said = (guest: Page, kind: string) => guest.locator(`[data-testid="call-staff-call"][data-kind="${kind}"]`);
/** Its words, as they are read out: whole, and once. While they change, the old and the new are both on the page. */
const words = (guest: Page, kind: string) => said(guest, kind).locator(".sr-only");
const choice = (guest: Page, kind: string) => guest.locator(`[data-testid="call-choice"][data-kind="${kind}"]`);

const ONE = "t1111111111111111";

test("a guest at a table calls staff from their phone; the floor plan shows it with a sound, Seen reaches the phone, and Basic shows it locked", async ({ page, browser }) => {
  test.setTimeout(300_000);
  if (pictures) await page.setViewportSize({ width: 1280, height: 900 });
  await page.context().addInitScript(soundWaitsForATap);
  const shop = await makeCloudShop(page.request, "calls");
  await tableService(page.request, shop);
  await cloudGraphql(page.request, "mutation($p: FloorPlanInput!) { saveFloorPlan(plan: $p) { tables { id } } }", { p: { areas: [], tables: [{ id: ONE, name: "1", areaId: null }] } }, shop.token);
  const codes = await cloudGraphql<{ tableCodes: { tableId: string; code: string }[] }>(page.request, "{ tableCodes { tableId code } }", {}, shop.token);
  const card = `${orderingSite(shop)}/t/${codes.tableCodes[0].code}`;

  // On Dan Basic: locked in Settings, Ordering, and a phone at a table has no Call staff.
  await openAsOwner(page, shop);
  await page.goto("/shop/settings/ordering");
  const setting = page.getByTestId("table-calls").filter({ visible: true });
  await expect(setting).toHaveAttribute("data-state", "locked");
  await expect(setting.getByTestId("table-calls-locked")).toHaveText("With Dan Pro, guests at a table can call staff from their phone.");
  await expect(setting.getByTestId("switch-table-calls")).toHaveCount(0);
  if (pictures) await setting.scrollIntoViewIfNeeded();
  await picture(page, "1-settings-basic-locked");
  const ana = await phone(browser);
  await ana.goto(card);
  await expect(ana.getByTestId("ordering-for")).toHaveText(/Eat in · Table 1/);
  await expect(ana.getByTestId("call-staff")).toHaveCount(0);

  // Dan moves the shop to Dan Pro: calls are on for every eat-in Pro shop, every call switched on.
  cloudCommand(["shop", "plan", shop.address, "pro"]);
  await expect(async () => {
    await page.reload();
    await expect(setting).toHaveAttribute("data-state", "open", { timeout: 3000 });
  }).toPass({ timeout: 90_000, intervals: [5_000] });
  await expect(setting).toHaveAttribute("data-on", "true");
  for (const kind of ["water", "cutlery", "napkins", "come_over", "bill"]) await expect(setting.getByTestId(`switch-call-${kind}`)).toHaveAttribute("aria-checked", "true");
  if (pictures) await setting.scrollIntoViewIfNeeded();
  await picture(page, "2-settings-pro");

  // Staff keep the floor plan open; the first tap lets calls make a sound.
  await page.goto("/shop/floor");
  await expect(tile(page, "1")).toHaveAttribute("data-session", "open");
  await expect(page.getByTestId("floor-calls-sound")).toHaveText("Press anywhere so calls from tables make a sound.");
  await page.getByRole("heading", { level: 1 }).first().click();
  await expect(page.getByTestId("floor-calls-sound")).toHaveCount(0);

  // Ana's phone now offers Call staff (the plan is read when the page loads).
  await ana.reload();
  await expect(ana.getByTestId("call-staff-open")).toBeVisible();
  await ana.getByTestId("call-staff-open").click();
  const sheet = ana.getByTestId("call-sheet");
  await expect(sheet.getByRole("heading")).toHaveText("What can we bring you?");
  // Each button also holds, unseen, what it says while it sends.
  await expect(sheet.getByTestId("call-choice").locator("[data-on]")).toHaveText(["Water", "Cutlery", "Napkins", "Someone to come over", "Ask for the bill"]);
  await picture(ana, "3-phone-call-sheet");
  await choice(ana, "water").click();
  await expect(sheet).toHaveCount(0);
  await expect(words(ana, "water")).toHaveText("Water · Sent");
  await expect(said(ana, "water")).toHaveAttribute("data-seen", "false");

  // The floor plan: the call at the top, a bell on table 1, and the call sound once.
  await expect(call(page, "water")).toHaveAttribute("data-table", "1", { timeout: 10_000 });
  await expect(call(page, "water")).toContainText("Table 1");
  await expect(call(page, "water")).toContainText("Water");
  await expect(tile(page, "1")).toHaveAttribute("data-calls", "1");
  await expect(tile(page, "1").getByTestId("floor-table-calls")).toContainText("1 call");
  await expect.poll(async () => (await played(page)).filter((key) => key.startsWith("call:")).length).toBe(1);

  // Water again while it waits adds nothing; the bill is a second call.
  await ana.getByTestId("call-staff-open").click();
  await expect(choice(ana, "water")).toBeDisabled();
  await expect(choice(ana, "water")).toContainText("Sent");
  await choice(ana, "bill").click();
  await expect(words(ana, "bill")).toHaveText("The bill · Sent");
  await expect(page.getByTestId("floor-call")).toHaveCount(2, { timeout: 10_000 });
  await expect(tile(page, "1")).toHaveAttribute("data-calls", "2");
  await expect.poll(async () => (await played(page)).filter((key) => key.startsWith("call:")).length).toBe(2);
  await picture(ana, "4-phone-sent");
  await picture(page, "5-floor-plan-calls");

  // Staff tap Seen on the water: the phone says staff have seen it.
  await call(page, "water").getByTestId("floor-call-seen").click();
  await expect(call(page, "water")).toHaveCount(0);
  await expect(words(ana, "water")).toHaveText("Water · Staff have seen it", { timeout: 10_000 });
  await expect(said(ana, "water")).toHaveAttribute("data-seen", "true");
  await picture(ana, "6-phone-seen");

  // The table's menu lists its waiting calls too, with Seen.
  await tile(page, "1").click();
  const menu = page.getByTestId("floor-menu");
  await menu.getByTestId("floor-details").click();
  await expect(menu.getByTestId("floor-menu-call")).toHaveCount(1);
  await expect(menu.getByTestId("floor-menu-call")).toHaveAttribute("data-kind", "bill");
  await picture(page, "7-table-menu-call");
  await menu.getByTestId("floor-menu-call-seen").click();
  await expect(menu.getByTestId("floor-menu-call")).toHaveCount(0);
  await expect(page.getByTestId("floor-calls")).toHaveAttribute("data-count", "0");
  await expect(tile(page, "1")).toHaveAttribute("data-calls", "0");
  await expect(words(ana, "bill")).toHaveText("The bill · Staff have seen it", { timeout: 10_000 });
  await menu.getByTestId("floor-menu-close").click();

  // The owner switches napkins off: the phone stops offering them, live. Then calls off: no Call staff.
  await page.goto("/shop/settings/ordering");
  await setting.getByTestId("switch-call-napkins").click();
  await expect(setting.getByTestId("switch-call-napkins")).toHaveAttribute("aria-checked", "false");
  if (pictures) await setting.scrollIntoViewIfNeeded();
  await picture(page, "8-settings-napkins-off");
  await ana.getByTestId("call-staff-open").click();
  await expect(sheet.getByTestId("call-choice").locator("[data-on]")).toHaveText(["Water", "Cutlery", "Someone to come over", "Ask for the bill"], { timeout: 10_000 });
  await sheet.getByTestId("call-sheet-close").click();
  await expect(sheet).toHaveCount(0);
  await setting.getByTestId("switch-table-calls").click();
  await expect(setting).toHaveAttribute("data-on", "false");
  await expect(ana.getByTestId("call-staff-open")).toHaveCount(0, { timeout: 10_000 });
  // What was seen still says so for a while.
  await expect(words(ana, "water")).toHaveText("Water · Staff have seen it");

  // Settings, Activity: one line each time the setting changed; none for a call or Seen.
  await page.goto("/shop/settings/activity");
  const what = page.getByTestId("activity-what").filter({ visible: true });
  await expect(what.filter({ hasText: "Set calls from tables · Water, Cutlery, Come to the table, The bill" })).toHaveCount(1, { timeout: 15_000 });
  await expect(what.filter({ hasText: "Set calls from tables · Off" })).toHaveCount(1);
  for (const raw of ["Call staff", "See table calls", "Set table calls"]) await expect(what.filter({ hasText: new RegExp(`^${raw}`) })).toHaveCount(0);
  await picture(page, "9-activity");

  await ana.context().close();
});
