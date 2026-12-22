import { expect, test } from "@playwright/test";
import { cloudShopOn, cloudShopSkip, ownerShop } from "./cloud-shop";
import { changeShopType, openSettings } from "./settings";

/** QR codes, on a shop of the test's own in a local Dan cloud (e2e/cloud-shop.ts). */
test.skip(!cloudShopOn, cloudShopSkip);

/** What is wrong with the cards as they print: something past a card's edge, two things over each other, or a QR code under 30 mm. */
function outOfPlace(cards: Element[]): string[] {
  return cards.flatMap((card) => {
    const edge = card.getBoundingClientRect();
    const parts = [...card.children].map((part) => ({ says: part.tagName === "svg" ? "the code" : (part.textContent ?? "").slice(0, 20), at: part.getBoundingClientRect(), wide: part.scrollWidth })).filter(({ at }) => at.height > 0);
    const code = parts.find(({ says }) => says === "the code");
    return [
      ...parts.filter(({ at, wide }) => at.top < edge.top || at.bottom > edge.bottom || at.left < edge.left || at.left + wide > edge.right).map(({ says }) => `${says}: past the edge`),
      ...parts.slice(1).filter(({ at }, before) => at.top < parts[before].at.bottom - 1).map(({ says }) => `${says}: over what is above it`),
      ...(code && code.at.width >= 113 ? [] : ["the code is too small"]),
    ];
  });
}

test("every shop gets a skip-the-queue QR card, and a shop with table service a card for each table on its floor plan", async ({ page }) => {
  test.setTimeout(120_000);
  const shop = await ownerShop(page, "qr");

  // Settings is at the bottom of the menu, for everyone; the cards are under QR codes.
  const links = page.getByRole("navigation", { name: "Dan" }).first().getByRole("link");
  await expect(links.last()).toHaveText(/^Settings/);
  await openSettings(page, "tables");
  await expect(page.getByRole("heading", { name: "QR codes", exact: true })).toBeVisible();

  // The shop takes collection orders (DAN-89): one card, for the counter or the window, and no tables to fill in.
  const shopCard = page.getByTestId("qr-shop-card");
  await expect(shopCard).toContainText("Skip the queue");
  await expect(page.getByTestId("qr-count")).toHaveText("1 card");
  await expect(page.getByLabel("Tables")).toHaveCount(0);
  await expect(page.getByTestId("qr-card")).toHaveCount(0);

  // The shop's own ordering page is filled in; a shop's own domain can replace it, and is kept.
  // An address is tidied to https, and its path is kept: a shop on Dan's address is a path (order.dan.partners/<shop>).
  const address = page.getByLabel("Ordering address");
  await expect(address).toHaveValue(new RegExp(`/${shop.address}$`));
  await address.fill("order.dan.partners/goldendragon/");
  await address.blur();
  await expect(address).toHaveValue("https://order.dan.partners/goldendragon");
  await expect(shopCard.locator("svg")).toHaveAttribute("data-qr", "https://order.dan.partners/goldendragon");

  // A shop with table service gets a card for each table on the floor plan as well (DAN-130), each with the table's own code. No table names are typed here.
  await changeShopType(page, "restaurant");
  await page.getByTestId("switch-table").filter({ visible: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("ordering-message")).toBeVisible();
  await openSettings(page, "tables");
  await expect(page.getByLabel("Tables")).toHaveCount(0);
  await expect(page.getByTestId("qr-no-tables")).toBeVisible();
  await page.getByTestId("qr-no-tables").getByRole("link").click();
  await page.getByTestId("floor-start").click();
  await page.getByTestId("floor-tables-input").fill("1-3, A1, A2");
  await page.getByTestId("floor-tables-add").click();
  // A name as long as one may be.
  await page.locator('[data-testid="floor-table-row"][data-table="A2"]').getByTestId("floor-table-row-name").fill("Downstairs");
  await page.getByTestId("floor-save").click();
  await expect(page.getByTestId("floor-table")).toHaveCount(5);
  await openSettings(page, "tables");
  const cards = page.getByTestId("qr-card");
  await expect(cards).toHaveCount(5);
  // The shop's own card stays first.
  await expect(page.getByTestId("qr-count")).toHaveText("6 cards");
  await expect(cards.nth(3)).toContainText("A1");
  const codeOf = async (index: number) => (await cards.nth(index).locator("svg").getAttribute("data-qr")) ?? "";
  expect(await codeOf(0)).toMatch(/^https:\/\/order\.dan\.partners\/goldendragon\/t\/[a-z0-9]{8}$/);
  const codes = await Promise.all([0, 1, 2, 3].map(codeOf));
  expect(new Set(codes).size).toBe(4);
  expect(codes.join(" ")).not.toContain("table=");

  // On paper: the cards alone, six to an A4 page, each whole and with a code a phone can read, however large the words are
  // on the screen (DAN-190: the shop's own card printed one sentence in a table number's size, over its code).
  const larger = page.getByTestId("corner-tools").getByTestId("reading-larger");
  for (const taps of [0, 2]) {
    for (let tap = 0; tap < taps; tap += 1) await larger.click();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByRole("heading", { name: "QR codes", exact: true })).toBeHidden();
    expect(await page.locator(".qr-card").evaluateAll(outOfPlace)).toEqual([]);
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    await page.emulateMedia({ media: null });
  }

  // A shop's own domain: the same codes, on its address.
  await address.fill("order.goldendragon.co.uk");
  await address.blur();
  await expect(address).toHaveValue("https://order.goldendragon.co.uk");
  await expect(shopCard.locator("svg")).toHaveAttribute("data-qr", "https://order.goldendragon.co.uk");
  await expect(cards.nth(3).locator("svg")).toHaveAttribute("data-qr", codes[3].replace("https://order.dan.partners/goldendragon", "https://order.goldendragon.co.uk"));

  // Mistakes are said plainly, and nothing prints.
  await address.fill("http://order.example");
  await expect(page.getByText("The ordering address starts with https://")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Print/ })).toBeDisabled();

  await page.reload();
  await expect(page.getByLabel("Ordering address")).toHaveValue("https://order.goldendragon.co.uk");

  // A card speaks to the guest in both languages, whichever the dashboard is in.
  await expect(cards.first()).toContainText("Table · 枱號");
  await page.evaluate(() => localStorage.setItem("dan.v1", JSON.stringify({ ...JSON.parse(localStorage.getItem("dan.v1") ?? "{}"), locale: "zh-Hant" })));
  await page.reload();
  await expect(page.getByRole("heading", { name: "二維碼", exact: true })).toBeVisible();
  await expect(shopCard).toContainText("Skip the queue · 免排隊");
  await expect(cards.first()).toContainText("Table · 枱號");
});
