import { expect, test, type Browser, type Page } from "@playwright/test";

const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
};

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function overlaps(a: Box, b: Box): boolean {
  return !(
    a.x + a.width <= b.x + 1 ||
    b.x + b.width <= a.x + 1 ||
    a.y + a.height <= b.y + 1 ||
    b.y + b.height <= a.y + 1
  );
}

async function openCourtyard(page: Page, stationId: string): Promise<void> {
  await page.addInitScript((station) => {
    try {
      localStorage.setItem("caravan:preferredStationId", JSON.stringify(station));
    } catch {
      // A fresh origin may not expose storage before the first navigation.
    }
  }, stationId);
  await page.goto("/?bots=0");
  await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
    timeout: 25_000,
  });
}

async function lightLantern(page: Page, intentionId = "peace"): Promise<void> {
  await page.getByTestId("dock-light").click();
  await expect(page.getByTestId("intention-wheel")).toBeVisible();
  await page.getByTestId(`intention-petal-${intentionId}`).click();
  await expect(page.getByTestId("intention-wheel")).toBeHidden();
}

async function ameenBox(page: Page): Promise<Box> {
  const box = await page.getByTestId("ameen-window").boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

async function boxOf(page: Page, testId: string): Promise<Box> {
  const box = await page.getByTestId(testId).boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

async function openTwoVisitors(
  browser: Browser,
  stationId: string,
): Promise<{ a: Page; b: Page; close: () => Promise<void> }> {
  const contextA = await browser.newContext(MOBILE);
  const contextB = await browser.newContext(MOBILE);
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await openCourtyard(pageA, stationId);
  await openCourtyard(pageB, stationId);

  const bodyA = pageA.locator("body");
  const bodyB = pageB.locator("body");
  await expect(bodyA).toHaveAttribute(
    "data-courtyard-id",
    (await bodyB.getAttribute("data-courtyard-id"))!,
  );

  return {
    a: pageA,
    b: pageB,
    close: async () => {
      await contextA.close();
      await contextB.close();
    },
  };
}

// Each test lights lanterns on a Station the other suites never use, so the
// shared lantern wall stays pristine for courtyard-lanterns.spec.ts.
test.describe("Live Courtyard Ameen Windows", () => {
  test("lighting a lantern opens a calm Ameen Window above the dock and above the Avatar sheet", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await openCourtyard(page, "americas-west");
    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-ameen-visible", "false");

    await lightLantern(page, "peace");

    const ameen = page.getByTestId("ameen-window");
    await expect(ameen).toBeVisible({ timeout: 10_000 });
    await expect(body).toHaveAttribute("data-ameen-visible", "true");
    await expect(page.getByTestId("say-ameen")).toHaveText("Say Ameen");
    await expect(page.getByTestId("ameen-intention")).toHaveText("For Peace & Ease");

    // The live prompt sits above the dock and carries no ticking numerals.
    const aboveDock = await ameenBox(page);
    const dock = await boxOf(page, "bottom-dock");
    expect(aboveDock.y + aboveDock.height).toBeLessThanOrEqual(dock.y + 1);
    const promptCopy = await ameen.innerText();
    expect(promptCopy).not.toMatch(/\d/);

    // An open bottom sheet reserves clearance; the window stays fully tappable.
    await page.getByTestId("dock-avatar-state").click();
    const sheet = page.getByTestId("avatar-sheet");
    await expect(sheet).toBeVisible();
    await expect(ameen).toBeVisible();
    expect(overlaps(await ameenBox(page), await boxOf(page, "avatar-sheet"))).toBe(false);

    await page.getByTestId("say-ameen").click();
    await expect(page.getByTestId("say-ameen")).toHaveText("Intention held ✦");
    await expect(body).toHaveAttribute("data-ameen-held", "true");
    await expect(ameen).toBeHidden({ timeout: 4_000 });
    await expect(body).toHaveAttribute("data-ameen-visible", "false");

    expect(pageErrors).toEqual([]);
  });

  test("reserves clearance above the Station and Atmosphere sheets", async ({ page }) => {
    await openCourtyard(page, "americas-east");
    await lightLantern(page, "knowledge");
    await expect(page.getByTestId("ameen-window")).toBeVisible({ timeout: 10_000 });

    await page.getByTestId("place-pill").click();
    await expect(page.getByTestId("station-sheet")).toBeVisible();
    expect(overlaps(await ameenBox(page), await boxOf(page, "station-sheet"))).toBe(false);
    await page.getByTestId("station-sheet-close").click();
    await expect(page.getByTestId("station-sheet")).toBeHidden();

    await page.getByTestId("atmosphere-open").click();
    await expect(page.getByTestId("atmosphere-sheet")).toBeVisible();
    expect(overlaps(await ameenBox(page), await boxOf(page, "atmosphere-sheet"))).toBe(false);
    await page.getByTestId("atmosphere-sheet-close").click();
    await expect(page.getByTestId("atmosphere-sheet")).toBeHidden();

    // The live Ameen Window stayed present and tappable throughout.
    await expect(page.getByTestId("ameen-window")).toBeVisible();
  });

  test("stacks above the 8-icon wheel with its hint in a frosted pill", async ({ page }) => {
    await openCourtyard(page, "central-east-europe");
    await lightLantern(page, "guidance");
    await expect(page.getByTestId("ameen-window")).toBeVisible({ timeout: 10_000 });

    await page.getByTestId("dock-light").click();
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    await expect(page.getByTestId("ameen-window")).toBeVisible();

    expect(overlaps(await ameenBox(page), await boxOf(page, "intention-wheel"))).toBe(false);

    const hint = page.locator(".wheel-hint");
    await expect(hint).toBeVisible();
    const background = await hint.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).not.toBe("rgba(0, 0, 0, 0)");
    expect(background).not.toBe("transparent");

    // The dock recedes while the wheel is open.
    await expect(page.getByTestId("bottom-dock")).toBeHidden();
  });

  test("Say Ameen confirms, dismisses promptly, and waits a calm gap for the next FIFO window", async ({
    browser,
  }) => {
    const { a, b, close } = await openTwoVisitors(browser, "north-west-africa");
    try {
      const bodyA = a.locator("body");
      const ameen = a.getByTestId("ameen-window");

      await lightLantern(a, "peace");
      await expect(ameen).toBeVisible({ timeout: 10_000 });
      const firstWindowId = await bodyA.getAttribute("data-ameen-window-id");
      expect(firstWindowId).not.toBe("");

      // The second lantern arrives while the first window is live: it queues.
      await lightLantern(b, "family");

      const heldAt = Date.now();
      await a.getByTestId("say-ameen").click();
      await expect(a.getByTestId("say-ameen")).toHaveText("Intention held ✦");
      await expect(ameen).toBeHidden({ timeout: 4_000 });

      // No queued window rushes in immediately after the warm confirmation.
      await a.waitForTimeout(2_000);
      await expect(ameen).toBeHidden();

      // The next FIFO intention surfaces only after the calm breathing gap.
      await expect(ameen).toBeVisible({ timeout: 20_000 });
      expect(Date.now() - heldAt).toBeGreaterThanOrEqual(4_200);
      const secondWindowId = await bodyA.getAttribute("data-ameen-window-id");
      expect(secondWindowId).not.toBe("");
      expect(secondWindowId).not.toBe(firstWindowId);

      const promptCopy = await ameen.innerText();
      expect(promptCopy).not.toMatch(/\d/);
    } finally {
      await close();
    }
  });

  test("Quiet Mode suppresses incoming Ameen Windows silently", async ({ browser }) => {
    const { a, b, close } = await openTwoVisitors(browser, "east-south-africa");
    try {
      const bodyA = a.locator("body");
      const bodyB = b.locator("body");

      await a.getByTestId("quiet-mode").click();
      await expect(bodyA).toHaveAttribute("data-quiet-mode", "true");

      await lightLantern(b, "gratitude");
      await expect(bodyB).toHaveAttribute("data-ameen-visible", "true", { timeout: 10_000 });

      // The quiet visitor sees no popup and receives zero guilt copy.
      await expect(a.getByTestId("ameen-window")).toBeHidden();
      await expect(bodyA).toHaveAttribute("data-ameen-visible", "false");
      await expect(bodyA).toHaveAttribute("data-ameen-suppressed", "true");
      const text = await a.locator("main").innerText();
      expect(text).not.toMatch(/missed|ignored|rejected|you were away/i);
    } finally {
      await close();
    }
  });
});
