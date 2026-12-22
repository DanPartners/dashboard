import { expect, test, type Page } from "@playwright/test";
import { demoOn, demoSkip } from "./cloud-shop";
import { unreadable } from "./words";

/**
 * A page whose own code does not arrive (DAN-190): the connection drops as the
 * page loads, or a file is held back on the way. The page is on show and
 * nothing on it can run, so what it says and what its form may do have to be
 * right without any code. Needs the local Dan cloud for the demo shop
 * (e2e/cloud-shop.ts).
 */
test.skip(!demoOn, demoSkip);

async function loseTheCode(page: Page) {
  await page.route("**/_next/static/**/*.js", (route) => route.abort("connectionreset"));
}

test("Sign in, pressed before the page's code is there, sends nothing: the password never goes in the address", async ({ page }) => {
  await loseTheCode(page);
  await page.goto("/");
  const form = page.getByTestId("sign-in");
  await form.getByLabel("Email").fill("owner@e2e.example");
  await form.getByLabel("Password").fill("a password to keep");
  const opened: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) opened.push(`${request.method()} ${request.url()}`);
  });

  // The button waits for the code, and Enter in a field waits with it.
  await form.getByLabel("Password").press("Enter");
  await expect(form.getByRole("button", { name: "Sign in" })).toBeDisabled();
  await page.waitForTimeout(500);
  expect(opened).toEqual([]);
  expect(new URL(page.url()).search).toBe("");

  // A password manager can send a form without pressing anything: not in the address either.
  await form.evaluate((element: HTMLFormElement) => element.submit());
  await expect.poll(() => opened.length).toBeGreaterThan(0);
  expect(opened).toEqual([expect.stringMatching(/^POST http:\/\/[^/]+\/$/)]);
  expect(new URL(page.url()).search).toBe("");
});

test("what is typed while the code is on its way is still there when it arrives, and is what Sign in sends", async ({ page }) => {
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  await page.route("**/_next/static/**/*.js", async (route) => {
    await arrived;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  const form = page.getByTestId("sign-in");
  await form.getByLabel("Email").pressSequentially("nobody@e2e.example");
  await form.getByLabel("Password").pressSequentially("typed a little early");
  await expect(form.getByRole("button", { name: "Sign in" })).toBeDisabled();
  arrive();
  await expect(form.getByRole("button", { name: "Sign in" })).toBeEnabled({ timeout: 20_000 });
  await expect(form.getByLabel("Email")).toHaveValue("nobody@e2e.example");
  await expect(form.getByLabel("Password")).toHaveValue("typed a little early");
  const asked = page.waitForRequest((request) => request.url().endsWith("/graphql") && (request.postData() ?? "").includes("signIn("));
  await form.getByRole("button", { name: "Sign in" }).click();
  expect((await asked).postDataJSON().variables).toMatchObject({ email: "nobody@e2e.example", password: "typed a little early" });
  // Refused, both stay to be put right; and an email typed is there again after a look at the waiting list.
  await expect(form.getByTestId("sign-in-error")).toBeVisible();
  await expect(form.getByLabel("Password")).toHaveValue("typed a little early");
  await form.getByLabel("Email").fill("somebody@e2e.example");
  await page.getByTestId("open-waitlist").click();
  await page.getByTestId("waitlist-back").click();
  await expect(form.getByLabel("Email")).toHaveValue("somebody@e2e.example");
});

test("a page whose code does not arrive says so after 12 seconds, and Reload opens it", async ({ page }) => {
  test.setTimeout(90_000);
  await loseTheCode(page);
  await page.goto("/shop/orders?demo=1");
  const words = page.getByTestId("slow-to-open");
  await expect(words).toHaveCount(1);
  // Not at once: most pages open well within that. And not before the frame, which speaks after 10 seconds when it is the
  // cloud that is silent (DAN-154).
  await page.waitForTimeout(10_000);
  await expect(words).toBeHidden();
  await expect(words).toBeVisible({ timeout: 8_000 });
  // The page cannot know the language this device is set to, so it says it in both.
  await expect(words).toContainText("This is taking longer than usual. Check this device's internet connection, then reload the page.");
  await expect(words.locator("[lang='zh-Hant']").first()).toHaveText("載入比平時久。請檢查這部裝置的網絡，然後重新載入。");
  for (const [width, height] of [[1280, 800], [768, 1024], [390, 844], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    expect(await unreadable(page), `at ${width}`).toEqual([]);
    await page.screenshot({ path: `test-results/slow-to-open-${width}.png` });
  }

  // The files arrive again: Reload opens the page that was asked for, and the words are put away.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.unrouteAll();
  await words.getByRole("link", { name: /^Reload/ }).click();
  await expect(page.getByTestId("visitor-note")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Takoyaki Party").filter({ visible: true }).first()).toBeVisible();
  await expect(words).toHaveCount(0);
});

test("it says so as well when only the page's own files are lost and the rest of its code runs", async ({ page }) => {
  // What the first page runs on is what every page shares.
  const shared = new Set<string>();
  const note = (request: { url(): string }) => shared.add(new URL(request.url()).pathname);
  page.on("request", note);
  await page.goto("/");
  await page.waitForFunction(() => document.documentElement.dataset.dan === "ready");
  await page.waitForLoadState("networkidle");
  page.off("request", note);

  const lost: string[] = [];
  await page.route("**/_next/static/**/*.js", (route) => {
    const file = new URL(route.request().url()).pathname;
    if (shared.has(file)) return route.continue();
    lost.push(file);
    return route.abort("connectionreset");
  });
  await page.goto("/shop/orders?demo=1");
  await expect(page.getByTestId("slow-to-open")).toBeVisible({ timeout: 18_000 });
  expect(lost.length).toBeGreaterThan(0);
});

test("Reload keeps the link someone came by: an invite, a password reset and a support session still have their code", async ({ context }) => {
  // The code is after the # of the address, which the page reads and takes out once it runs.
  const code = "ab".repeat(32);
  await Promise.all(
    (
      [
        ["/join", "invitation("],
        ["/reset", "passwordReset("],
        ["/support", "support"],
      ] as const
    ).map(async ([path, question]) => {
      const page = await context.newPage();
      await loseTheCode(page);
      await page.goto(`${path}#${code}`);
      const words = page.getByTestId("slow-to-open");
      await expect(words).toBeVisible({ timeout: 18_000 });
      await page.unrouteAll();
      const asked = page.waitForRequest(
        (request) => {
          const sent = request.postData() ?? "";
          return sent.includes(question) && sent.includes(code);
        },
        { timeout: 20_000 },
      );
      await words.getByRole("link", { name: /^Reload/ }).click();
      await asked;
    }),
  );
});

test("the sign-in page says so too, for someone who asked for less motion as well", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await loseTheCode(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const words = page.getByTestId("slow-to-open");
  await expect(words).toBeHidden();
  await expect(words).toBeVisible({ timeout: 18_000 });
  await page.screenshot({ path: "test-results/slow-to-open-sign-in.png" });

  // Once its code runs, a page has nothing of the kind to say.
  await page.unrouteAll();
  await words.getByRole("link", { name: /^Reload/ }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled({ timeout: 20_000 });
  await expect(words).toHaveCount(0);
});
