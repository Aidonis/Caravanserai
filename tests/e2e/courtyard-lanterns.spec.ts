import { expect, test, type Page } from "@playwright/test";

interface HookPoint {
  hookIndex: number;
  x: number;
  y: number;
  radius: number;
  lit: boolean;
  kind: "archway" | "garland" | "alcove";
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
  await expect
    .poll(async () => Number((await page.locator("body").getAttribute("data-lit-lanterns")) ?? -1), {
      timeout: 10_000,
    })
    .toBeGreaterThanOrEqual(0);
}

async function readHookPoints(page: Page): Promise<HookPoint[]> {
  const raw = (await page.locator("body").getAttribute("data-lantern-hook-points")) ?? "[]";
  return JSON.parse(raw) as HookPoint[];
}

async function openWheelFromDock(page: Page): Promise<void> {
  await page.getByTestId("dock-light").click();
  await expect(page.getByTestId("intention-wheel")).toBeVisible();
}

test.describe("Courtyard 16 hanging Dua Lanterns and 8-icon wheel", () => {
  test("hangs all sixteen cages and opens the Rub-el-Hizb wheel without numeric counters", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await openCourtyard(page, "arabian-gulf");

    // All sixteen physical cages are on the wall from the very first frame.
    await expect
      .poll(async () => (await readHookPoints(page)).length, { timeout: 10_000 })
      .toBe(16);
    const hooks = await readHookPoints(page);
    expect(hooks.filter((hook) => hook.lit)).toHaveLength(0);
    expect(hooks.map((hook) => hook.kind)).toContain("archway");
    expect(hooks.map((hook) => hook.kind)).toContain("garland");
    expect(hooks.map((hook) => hook.kind)).toContain("alcove");

    await openWheelFromDock(page);

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-wheel-open", "true");
    await expect(body).toHaveAttribute("data-wheel-layout", "rub");
    await expect(body).toHaveAttribute("data-wheel-target-hook", "dock");

    const petals = page.locator('[data-testid^="intention-petal-"]');
    await expect(petals).toHaveCount(8);
    for (const label of [
      "For Health & Healing",
      "For Guidance & Clarity",
      "For Peace & Ease",
      "For Family & Loved Ones",
      "For Those in Hardship",
      "For Gratitude & Barakah",
      "For Knowledge & Growth",
      "A Quiet Dua",
    ]) {
      await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
    }

    // Zero numeric counters anywhere in the HUD or wheel.
    const rendered = await page.locator("body").innerText();
    expect(rendered).not.toMatch(/\b\d+\s*\/\s*16\b/);
    expect(rendered).not.toMatch(/\b\d+\s+lanterns?\b/i);
    expect(rendered).not.toMatch(/\b0\s*\/\s*\d+\b/);

    expect(pageErrors).toEqual([]);
  });

  test("press-and-hold reveals the intention label above the wheel without lighting, and tap-away cancels", async ({
    page,
  }) => {
    await openCourtyard(page, "levant-egypt");
    await openWheelFromDock(page);

    const body = page.locator("body");
    const eventsBefore = Number((await body.getAttribute("data-lantern-lit-events")) ?? 0);

    const healing = page.getByTestId("intention-petal-healing");
    const box = await healing.boundingBox();
    expect(box).not.toBeNull();

    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(280);

    const tooltip = page.getByTestId("wheel-tooltip");
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText("For Health & Healing");
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    expect(Number((await body.getAttribute("data-lantern-lit-events")) ?? 0)).toBe(eventsBefore);

    await page.mouse.up();
    await expect(tooltip).toBeHidden();
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    expect(Number((await body.getAttribute("data-lantern-lit-events")) ?? 0)).toBe(eventsBefore);

    // Tapping away cancels without opening or lighting anything.
    await page.mouse.click(18, 320);
    await expect(page.getByTestId("intention-wheel")).toBeHidden();
    await expect(body).toHaveAttribute("data-wheel-open", "false");
    expect(Number((await body.getAttribute("data-lantern-lit-events")) ?? 0)).toBe(eventsBefore);
  });

  test("a crisp tap lights immediately, then the same visitor hears the calm cooldown copy", async ({
    page,
  }) => {
    await openCourtyard(page, "south-asia");

    const body = page.locator("body");
    const eventsBefore = Number((await body.getAttribute("data-lantern-lit-events")) ?? 0);

    await openWheelFromDock(page);
    await page.getByTestId("intention-petal-gratitude").click();

    await expect(page.getByTestId("intention-wheel")).toBeHidden();
    await expect
      .poll(async () => Number((await body.getAttribute("data-lantern-lit-events")) ?? 0), {
        timeout: 10_000,
      })
      .toBe(eventsBefore + 1);
    await expect
      .poll(async () => Number((await body.getAttribute("data-lit-lanterns")) ?? 0))
      .toBeGreaterThan(0);
    expect(await body.getAttribute("data-last-lit-hook")).not.toBe("");

    await openWheelFromDock(page);
    await page.getByTestId("intention-petal-peace").click();

    await expect(page.getByTestId("calm-notice")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("calm-notice")).toContainText(
      "Your lantern is already glowing on the wall",
    );
    expect(Number((await body.getAttribute("data-lantern-lit-events")) ?? 0)).toBe(eventsBefore + 1);
  });

  test("switches between Left/Right Thumb-Arc layouts and persists the choice", async ({ page }) => {
    await openCourtyard(page, "southeast-asia");
    const body = page.locator("body");

    await openWheelFromDock(page);
    await page.getByTestId("wheel-layout-arc-r").click();
    await expect(body).toHaveAttribute("data-wheel-layout", "arc-r");
    await expect(page.locator('[data-testid^="intention-petal-"]')).toHaveCount(8);

    const rightBox = await page.getByTestId("intention-wheel").boundingBox();
    expect(rightBox).not.toBeNull();
    expect(rightBox!.x + rightBox!.width / 2).toBeGreaterThan(390 / 2);

    await page.getByTestId("wheel-layout-arc-l").click();
    await expect(body).toHaveAttribute("data-wheel-layout", "arc-l");
    const leftBox = await page.getByTestId("intention-wheel").boundingBox();
    expect(leftBox).not.toBeNull();
    expect(leftBox!.x + leftBox!.width / 2).toBeLessThan(390 / 2);

    // The handedness is a persisted local preference, not a per-session fluke.
    await page.reload();
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 25_000 });
    await openWheelFromDock(page);
    await expect(body).toHaveAttribute("data-wheel-layout", "arc-l");
  });

  test("Hide UI keeps a diegetic glint and cage targeting playable", async ({ page }) => {
    await openCourtyard(page, "uk-west-europe");
    const body = page.locator("body");

    await page.getByTestId("hide-ui").click();
    await expect(page.getByTestId("hud")).toBeHidden();
    await expect(page.getByTestId("bottom-dock")).toBeHidden();

    const glint = page.getByTestId("lantern-glint");
    await expect(glint).toBeVisible();
    const glintHook = await glint.getAttribute("data-hook-index");
    expect(glintHook).not.toBeNull();

    await glint.click();
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    await expect(body).toHaveAttribute("data-wheel-target-hook", glintHook!);

    // A specific unlit cage tapped directly on the canvas targets that hook.
    await page.mouse.click(18, 320);
    await expect(page.getByTestId("intention-wheel")).toBeHidden();

    const hooks = await readHookPoints(page);
    const glintHookIndex = Number(glintHook);
    // Prefer an unlit cage that the glint does not already cover, so the tap
    // proves raw canvas cage targeting; fall back to the glint's own cage when
    // it is the only one left dark.
    const unlit =
      hooks.find((hook) => !hook.lit && hook.hookIndex !== glintHookIndex && hook.y < 620) ??
      hooks.find((hook) => !hook.lit && hook.y < 620);
    expect(unlit).toBeTruthy();

    await page.mouse.click(unlit!.x, unlit!.y);
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    await expect(body).toHaveAttribute("data-wheel-target-hook", String(unlit!.hookIndex));

    const eventsBefore = Number((await body.getAttribute("data-lantern-lit-events")) ?? 0);
    await page.getByTestId("intention-petal-quiet").click();
    await expect
      .poll(async () => Number((await body.getAttribute("data-lantern-lit-events")) ?? 0), {
        timeout: 10_000,
      })
      .toBe(eventsBefore + 1);
    await expect(body).toHaveAttribute("data-last-lit-hook", String(unlit!.hookIndex));
  });
});
