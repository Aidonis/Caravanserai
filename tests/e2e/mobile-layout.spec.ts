import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Mobile layout guards (#layout): a thumb must reach every control, and the
 * `?demo=1` Director Drawer must never sit on the dock it is meant to be used
 * beside. Both are measured against real boxes, not the stylesheet, so a later
 * "small tidy-up" cannot quietly shrink them again.
 */
const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

const TAP_MIN = 44;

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

async function boxOf(page: Page, testId: string): Promise<Box> {
  const box = await page.getByTestId(testId).boundingBox();
  expect(box, `${testId} should be laid out`).not.toBeNull();
  return box as Box;
}

/**
 * The pointer-reachable box of a control: the visual pill plus any invisible
 * hit area it carries, found by probing outwards until a tap misses.
 */
async function hitBox(page: Page, testId: string): Promise<Box> {
  return page.evaluate(
    ({ id, limit }) => {
      const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
      if (el === null) throw new Error(`missing ${id}`);
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const hits = (x: number, y: number): boolean => {
        const node = document.elementFromPoint(x, y);
        return node !== null && (node === el || el.contains(node));
      };
      const extent = (dx: number, dy: number): number => {
        let distance = 0;
        while (distance < limit && hits(cx + dx * (distance + 1), cy + dy * (distance + 1))) {
          distance += 1;
        }
        return distance;
      };
      const right = extent(1, 0);
      const left = extent(-1, 0);
      const up = extent(0, -1);
      const down = extent(0, 1);
      return { x: cx - left, y: cy - up, width: left + right, height: up + down };
    },
    { id: testId, limit: TAP_MIN + 20 },
  );
}

async function openMobile(browser: Browser): Promise<Page> {
  const context = await browser.newContext(MOBILE);
  const page = await context.newPage();
  await page.goto("/?bots=0");
  await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
    timeout: 20_000,
  });
  return page;
}

test.describe("mobile layout", () => {
  test("every slim HUD control answers a thumb that lands off its pill", async ({ browser }) => {
    const page = await openMobile(browser);

    for (const testId of [
      "place-pill",
      "mode-station",
      "mode-caravan",
      "account-button",
      "atmosphere-open",
      "quiet-mode",
      "hide-ui",
    ]) {
      const hit = await hitBox(page, testId);
      expect(hit.width, `${testId} width`).toBeGreaterThanOrEqual(TAP_MIN - 1);
      expect(hit.height, `${testId} height`).toBeGreaterThanOrEqual(TAP_MIN - 1);
    }

    // And the extended glass is real: a tap just below the pill still lands.
    const account = await boxOf(page, "account-button");
    const hit = await hitBox(page, "account-button");
    expect(hit.y + hit.height).toBeGreaterThan(account.y + account.height);
    await page.mouse.click(account.x + account.width / 2, account.y + account.height + 3);
    await expect(page.getByTestId("auth-sheet")).toBeVisible();
  });

  test("the Director Drawer clears the dock, the scene pill and the viewport edge", async ({
    browser,
  }) => {
    const page = await openMobile(browser);
    await page.goto("/?demo=1&bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    const trigger = page.getByTestId("director-drawer-trigger");
    await expect(trigger).toBeVisible();
    const triggerBefore = await boxOf(page, "director-drawer-trigger");

    await trigger.click();
    const panel = page.getByTestId("director-drawer");
    await expect(panel).toBeVisible();

    // The trigger never slides out from under the finger that opened it.
    const triggerAfter = await boxOf(page, "director-drawer-trigger");
    expect(Math.abs(triggerAfter.y - triggerBefore.y)).toBeLessThanOrEqual(1);

    const panelBox = await boxOf(page, "director-drawer");
    const viewport = page.viewportSize() ?? MOBILE.viewport;
    expect(panelBox.y).toBeGreaterThanOrEqual(0);
    expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(viewport.height);

    const dock = await boxOf(page, "bottom-dock");
    expect(overlaps(panelBox, dock)).toBe(false);

    await page.getByTestId("mode-caravan").click();
    await page.getByTestId("caravan-demo-start").click();
    await expect(page.locator("body")).toHaveAttribute("data-caravan-demo", "true", {
      timeout: 20_000,
    });
    await trigger.click();
    const panelOnRoad = await boxOf(page, "director-drawer");
    const scenePill = await boxOf(page, "scene-switch");
    expect(overlaps(panelOnRoad, scenePill)).toBe(false);
    expect(overlaps(panelOnRoad, await boxOf(page, "bottom-dock"))).toBe(false);

    // Every cue is reachable without scrolling the panel on a 390 x 844 phone.
    for (const testId of [
      "director-ameen",
      "director-tea",
      "director-kettle",
      "director-hop-station",
      "director-hop-road",
      "director-hop-campsite",
    ]) {
      const cue = await boxOf(page, testId);
      expect(cue.height).toBeGreaterThanOrEqual(TAP_MIN);
      expect(cue.y + cue.height).toBeLessThanOrEqual(panelOnRoad.y + panelOnRoad.height + 1);
    }

    const sceneRoad = await boxOf(page, "scene-switch-road");
    expect(sceneRoad.height).toBeGreaterThanOrEqual(TAP_MIN);

    // A sheet owns the screen while it is open: the Director folds away instead
    // of floating over the sheet's own close button, then comes back with it.
    await page.getByTestId("account-button").click();
    await expect(page.getByTestId("auth-sheet")).toBeVisible();
    await expect(page.getByTestId("director-drawer-root")).toBeHidden();
    await page.getByTestId("auth-close").click();
    await expect(page.getByTestId("auth-sheet")).toBeHidden();
    await expect(page.getByTestId("director-drawer-root")).toBeVisible();
  });
});
