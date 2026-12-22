// Looks at a demo shop's dashboard on the live site, as its visitor, with the
// Chromium that Playwright installs for the e2e tests. Read only: it opens a
// demo (`?demo=`), never a real shop, and its sample orders stay in the tab.
//
//   node scripts/live-look.mjs [path] [picture]
//   node scripts/live-look.mjs /shop/orders orders.png
//
// It prints the page's address, how many of each `data-testid` it holds, and
// any call the cloud refused, and saves a picture when one is named.
//
// DAN_LIVE_DEMO=<address name>   another demo shop (default: Takoyaki Party).
// DAN_LIVE_WIDTH, DAN_LIVE_HEIGHT   the window (default 1536 by 960).
// DAN_LIVE_BROWSER=<path>   this machine's Chromium, when Playwright's own is
//   not installed.
// DAN_LIVE_CLOUD_VIA=<address>   send the dashboard's calls to the cloud to
//   its other address. For a network that changes requests to
//   cloud.dan.partners on the way: a Claude cloud session that holds Dan's
//   admin key drops the sign-in from them, and the board stays empty (the
//   wiki's AI session guide has the address). The live channel is a
//   WebSocket, which such a session cannot open: "Connecting…" is expected.
//
// One look at a time: several browsers at once make Vercel, which serves the
// dashboard, answer with its own check for robots in the dashboard's place, or
// turn single files of the page away (403), and a page without its code never
// starts (DAN-190). The script says which it was, and stops. Leave it a while
// then: do not work round it.
import { chromium } from "@playwright/test";

const SITE = "https://online.dan.partners";
const CLOUD = "https://cloud.dan.partners";

const [path = "/shop/orders", picture] = process.argv.slice(2);
const via = process.env.DAN_LIVE_CLOUD_VIA?.replace(/\/+$/, "");
const demo = process.env.DAN_LIVE_DEMO ?? "1";
const width = Number(process.env.DAN_LIVE_WIDTH ?? 1536);
const height = Number(process.env.DAN_LIVE_HEIGHT ?? 960);

const browser = await chromium.launch({ executablePath: process.env.DAN_LIVE_BROWSER || undefined });
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: picture ? 2 : 1 });
  if (via) await page.route(`${CLOUD}/**`, (route) => route.continue({ url: route.request().url().replace(CLOUD, via) }));

  // What the cloud refused. A sign-in that never arrived reads as a signed-out
  // call, or as a field the joining API does not have.
  const refused = [];
  page.on("response", async (response) => {
    if (!response.url().includes("/graphql")) return;
    const body = await response.json().catch(() => null);
    for (const error of body?.errors ?? []) refused.push(error.message);
  });

  // The page's own files that did not arrive, each with what was answered. One that comes on a second try is not lost.
  const lost = new Map();
  const file = (address) => (address.startsWith(`${SITE}/_next/`) ? new URL(address).pathname.split("/").pop() : null);
  page.on("response", (response) => {
    const name = file(response.url());
    if (!name) return;
    if (response.status() < 400) lost.delete(name);
    else lost.set(name, String(response.status()));
  });
  page.on("requestfailed", (request) => {
    const name = file(request.url());
    if (name && !lost.has(name)) lost.set(name, request.failure()?.errorText ?? "failed");
  });
  const names = () => [...lost].map(([name, answer]) => `${name}: ${answer}`).join(", ");

  const url = new URL(path, SITE);
  url.searchParams.set("demo", demo);
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  const turnedAway = page.getByText("Failed to verify your browser").filter({ visible: true });
  const neverStarted = page.getByTestId("slow-to-open").or(page.getByText(/This page couldn.t load/)).filter({ visible: true });
  await page.getByTestId("menu-toggle").filter({ visible: true }).or(turnedAway).or(neverStarted).first().waitFor({ timeout: 60_000 });
  const later = "Look with one browser at a time, and try again later.";
  if (await turnedAway.count()) throw new Error(`Vercel's check for robots answered, not the dashboard. ${later}`);
  if (await neverStarted.count()) {
    throw new Error(`The dashboard never started: ${lost.size ? `files of the page did not arrive (${names()})` : "its code did not arrive in time"}. ${later}`);
  }
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});

  const counts = await page.evaluate(() => {
    const found = {};
    for (const element of document.querySelectorAll("[data-testid]")) {
      const id = element.getAttribute("data-testid");
      found[id] = (found[id] ?? 0) + 1;
    }
    return found;
  });
  console.log(page.url());
  for (const id of Object.keys(counts).sort()) console.log(`${String(counts[id]).padStart(4)}  ${id}`);
  if (picture) {
    await page.screenshot({ path: picture });
    console.log(`Picture: ${picture}`);
  }
  if (lost.size) {
    console.log(`The page opened, but some of its files did not arrive, so the picture may be off (${names()})`);
    process.exitCode = 1;
  }
  if (refused.length) {
    console.log(`The cloud refused ${refused.length} call(s):`);
    for (const message of [...new Set(refused)]) console.log(`  ${message}`);
    if (!via) console.log("If the sign-in is being dropped on the way, set DAN_LIVE_CLOUD_VIA (see the top of this file).");
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
