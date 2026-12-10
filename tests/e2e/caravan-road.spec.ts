import { expect, test, type BrowserContext, type Page } from "@playwright/test";

function uniqueEmail(): string {
  return `caravan-road-e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
}

async function signIn(page: Page, displayName: string): Promise<void> {
  if (!(await page.getByTestId("auth-sheet").isVisible())) {
    await page.getByTestId("account-button").click();
  }
  await expect(page.getByTestId("auth-step-email")).toBeVisible();

  await page.getByTestId("auth-email-input").fill(uniqueEmail());
  await page.getByTestId("auth-email-submit").click();

  await expect(page.getByTestId("auth-demo-banner")).toBeVisible();
  await page.getByTestId("auth-demo-fill").click();
  await page.getByTestId("auth-verify-submit").click();

  await expect(page.getByTestId("auth-step-display-name")).toBeVisible();
  await page.getByTestId("auth-display-name-input").fill(displayName);
  await page.getByTestId("auth-display-name-save").click();
  await expect(page.getByTestId("auth-step-account")).toBeVisible();

  await page.getByTestId("auth-close").click();
  await expect(page.locator("body")).toHaveAttribute("data-auth-state", "signed-in");
}

async function createCaravan(page: Page, name: string): Promise<void> {
  await page.getByTestId("mode-caravan").click();
  const sheet = page.getByTestId("caravan-sheet");
  await expect(sheet).toBeVisible();

  await page.getByTestId("caravan-create-name").fill(name);
  await page.getByTestId("caravan-create-submit").click();

  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-name", name);
}

async function inviteCode(page: Page): Promise<string> {
  await page.getByTestId("place-pill").click();
  await expect(page.getByTestId("caravan-sheet")).toBeVisible();
  await expect(page.getByTestId("caravan-invite-qr").locator("svg")).toBeVisible();
  const link = await page.getByTestId("caravan-invite-link").inputValue();
  expect(link).toMatch(/\/join\/cav_.+\./);
  const code = link.split("/join/")[1];
  await page.getByTestId("caravan-sheet-close").click();
  return code;
}

async function joinFromInvite(page: Page, code: string, displayName: string): Promise<void> {
  await page.goto(`/join/${code}?bots=0`);
  await expect(page.getByTestId("caravan-preview-status")).toHaveText("A spot is open");
  await page.getByTestId("caravan-preview-join").click();

  if (await page.getByTestId("auth-sheet").isVisible()) {
    await signIn(page, displayName);
  }
  await page.getByTestId("caravan-preview-join").click();

  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
}

function namePill(page: Page, displayName: string) {
  return page.getByTestId("caravan-name-pill").filter({ hasText: displayName }).first();
}

test.describe("Caravan On the Road", () => {
  // Several cases exercise two live WebGL pages at once; SwiftShader desktop
  // sessions need more than the global 60 s budget.
  test.describe.configure({ timeout: 120_000 });

  test("mounts the ground-first 9:16 road scene and remembers the local biome", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    await signIn(page, "Layla");
    await createCaravan(page, "Dune Procession");

    const body = page.locator("body");
    await expect(page.getByTestId("caravan-canvas")).toBeVisible();
    await expect(body).toHaveAttribute("data-caravan-scene", "on_the_road");
    await expect(body).toHaveAttribute("data-biome-id", "dunes");
    await expect(body).toHaveAttribute("data-caravan-target-horizon", "0.30");

    await page.getByTestId("place-pill").click();
    const sheet = page.getByTestId("caravan-sheet");
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId("caravan-biome-dunes")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("caravan-biome-oasis")).toHaveAttribute("aria-pressed", "false");
    await expect(sheet).toContainText("Golden Erg Dunes");
    await expect(sheet).toContainText("Moonlit Wadi & Palms");

    await page.getByTestId("caravan-biome-oasis").click();
    await expect(body).toHaveAttribute("data-biome-id", "oasis");
    await expect(page.getByTestId("caravan-biome-oasis")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("caravan-sheet-close").click();

    await page.reload();
    await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-biome-id", "oasis");
    await expect(page.getByTestId("caravan-canvas")).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("keeps online companions in the foreground lane and away companions warm in the midground", async ({
    page,
    browser,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await signIn(page, "Layla");
    await createCaravan(page, "Two Columns");

    const code = await inviteCode(page);
    const guestContext: BrowserContext = await browser.newContext();
    const guestPage = await guestContext.newPage();
    guestPage.on("pageerror", (error) => pageErrors.push(error.message));

    try {
      await joinFromInvite(guestPage, code, "Yusuf");

      const body = page.locator("body");
      await expect(body).toHaveAttribute("data-caravan-online-count", "2", { timeout: 20_000 });
      await expect(namePill(page, "Yusuf")).toHaveAttribute("data-online", "true");
      await expect(namePill(page, "Yusuf")).toHaveAttribute("data-lane", "foreground");

      // Navigating away tears down presence without paying for a fresh WebGL page.
      await guestPage.goto("about:blank");
      await expect(body).toHaveAttribute("data-caravan-online-count", "1", { timeout: 20_000 });
      await expect(body).toHaveAttribute("data-caravan-away-count", "1", { timeout: 20_000 });

      const awayPill = namePill(page, "Yusuf");
      await expect(awayPill).toHaveAttribute("data-online", "false");
      await expect(awayPill).toHaveAttribute("data-lane", "midground");
      await expect(awayPill).toContainText("Yusuf");
      expect(await body.innerText()).not.toMatch(/offline|last seen/i);

      // The same warm identity steps forward when the companion connects again.
      await guestPage.goto("/?bots=0");
      await expect(guestPage.locator("body")).toHaveAttribute("data-caravan-state", "connected", {
        timeout: 20_000,
      });

      await expect(body).toHaveAttribute("data-caravan-online-count", "2", { timeout: 20_000 });
      await expect(namePill(page, "Yusuf")).toHaveAttribute("data-lane", "foreground");
      expect(await body.innerText()).not.toMatch(/offline|last seen/i);
    } finally {
      await guestContext.close();
    }

    expect(pageErrors).toEqual([]);
  });

  test("toggles below-avatar names, hides them under Hide UI, and still reveals a tapped companion", async ({
    page,
    browser,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await signIn(page, "Layla");
    await createCaravan(page, "Name Bearers");

    const code = await inviteCode(page);
    const guestContext: BrowserContext = await browser.newContext();
    const guestPage = await guestContext.newPage();
    try {
      await joinFromInvite(guestPage, code, "Yusuf");
      const body = page.locator("body");
      await expect(body).toHaveAttribute("data-caravan-online-count", "2", { timeout: 20_000 });

      await expect(body).toHaveAttribute("data-show-caravan-names", "true");
      await expect(page.getByTestId("caravan-name-pill").first()).toBeVisible();
      await expect(page.getByTestId("caravan-names-toggle")).toHaveAttribute("aria-pressed", "true");

      await page.getByTestId("caravan-names-toggle").click();
      await expect(body).toHaveAttribute("data-show-caravan-names", "false");
      await expect(page.getByTestId("caravan-names-toggle")).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByTestId("caravan-name-pill")).toHaveCount(0);

      await page.getByTestId("caravan-names-toggle").click();
      await expect(page.getByTestId("caravan-name-pill").first()).toBeVisible();

      await page.getByTestId("hide-ui").click();
      await expect(body).toHaveAttribute("data-hide-ui", "true");
      await expect(page.getByTestId("caravan-name-pill")).toHaveCount(0);

      const points = JSON.parse((await body.getAttribute("data-caravan-member-points")) ?? "[]") as Array<{
        name: string;
        x: number;
        y: number;
      }>;
      expect(points.length).toBeGreaterThan(1);
      const companion = points.find((point) => point.name === "Yusuf") ?? points[1];

      const canvas = page.getByTestId("caravan-canvas");
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      await canvas.click({ position: { x: companion.x - box!.x, y: companion.y - box!.y } });

      const hint = page.getByTestId("caravan-tap-hint");
      await expect(hint).toBeVisible();
      await expect(hint).toContainText("Yusuf");
      await expect(hint).toContainText("·");
      await expect(hint).toContainText(/Travelling|Resting|Reading|Reflecting|Cooking|Working/);
      await expect(hint).toBeHidden({ timeout: 5_000 });

      // Every core fixture still glints over the scene while the HUD is hidden.
      await expect(page.getByTestId("diegetic-glint")).toBeVisible();
      await expect(page.getByTestId("tea-tray-glint")).toBeVisible();
      await expect(page.getByTestId("caravan-lantern-glint")).toBeVisible();

      await page.getByTestId("diegetic-glint").click();
      await expect(page.getByTestId("avatar-sheet")).toBeVisible();
      await page.getByTestId("avatar-sheet-close").click();

      expect(pageErrors).toEqual([]);
    } finally {
      await guestContext.close();
    }
  });
});
