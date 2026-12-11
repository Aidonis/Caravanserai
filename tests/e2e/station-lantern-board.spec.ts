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

async function lightLantern(page: Page, intention = "family"): Promise<number> {
  const body = page.locator("body");
  const before = Number((await body.getAttribute("data-lantern-lit-events")) ?? 0);
  await page.getByTestId("dock-light").click();
  await expect(page.getByTestId("intention-wheel")).toBeVisible();
  await page.getByTestId(`intention-petal-${intention}`).click();
  await expect(page.getByTestId("intention-wheel")).toBeHidden();
  await expect
    .poll(async () => Number((await body.getAttribute("data-lantern-lit-events")) ?? 0), {
      timeout: 10_000,
    })
    .toBe(before + 1);
  return Number(await body.getAttribute("data-last-lit-hook"));
}

test.describe("Station Lantern Board, Lantern Stand and older-lantern inspect", () => {
  test("the Board dock button opens a compact, bottom-fitted board that keeps the Courtyard visible", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await openCourtyard(page, "north-west-africa");
    const body = page.locator("body");

    await expect(page.getByTestId("dock-board")).toBeVisible();
    await page.getByTestId("dock-board").click();

    const board = page.getByTestId("lantern-board");
    await expect(board).toBeVisible();
    await expect(body).toHaveAttribute("data-board-open", "true");

    // Compact but bottom-fitted: never full-screen, Courtyard stays visible.
    const viewport = page.viewportSize()!;
    const box = await board.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeLessThan(viewport.height * 0.6);
    expect(box!.width).toBeLessThan(viewport.width);
    expect(viewport.height - (box!.y + box!.height)).toBeLessThan(48);
    await expect(page.getByTestId("scene-canvas")).toBeVisible();

    // The Light a Lantern trigger lives inside the board itself.
    await expect(page.getByTestId("lantern-board-light")).toBeVisible();
    await expect(page.getByTestId("lantern-board-light")).toContainText("Light a Lantern");

    // Zero numeric counters and zero elapsed-time copy anywhere in the board.
    const text = await board.innerText();
    expect(text).toContain("Station Lantern Board");
    expect(text).not.toMatch(/\d/);
    expect(text).not.toMatch(/\b(ago|hours?|minutes?|seconds?)\b/i);
    expect(text).not.toMatch(/\b\d+\s*\/\s*\d+\b/);

    await page.getByTestId("lantern-board-close").click();
    await expect(board).toBeHidden();
    await expect(body).toHaveAttribute("data-board-open", "false");
    expect(pageErrors).toEqual([]);
  });

  test("the diegetic Lantern Stand glint opens the same board under Hide UI", async ({ page }) => {
    await openCourtyard(page, "east-south-africa");
    const body = page.locator("body");

    await page.getByTestId("hide-ui").click();
    await expect(page.getByTestId("hud")).toBeHidden();
    await expect(page.getByTestId("bottom-dock")).toBeHidden();

    const glint = page.getByTestId("lantern-stand-glint");
    await expect(glint).toBeVisible();
    await glint.click();

    const board = page.getByTestId("lantern-board");
    await expect(board).toBeVisible();
    await expect(body).toHaveAttribute("data-board-open", "true");
    await expect(body).toHaveAttribute("data-hide-ui", "true");
    await expect(page.getByTestId("lantern-board-light")).toBeVisible();
    await page.getByTestId("lantern-board-close").click();
    await expect(board).toBeHidden();
  });

  test("tapping the in-world Lantern Stand on the canvas opens the same board", async ({
    page,
  }) => {
    await openCourtyard(page, "south-asia");
    const body = page.locator("body");

    await page.getByTestId("hide-ui").click();
    await expect(page.getByTestId("hud")).toBeHidden();

    await expect
      .poll(async () => (await body.getAttribute("data-lantern-stand-point")) ?? "", {
        timeout: 10_000,
      })
      .not.toBe("");

    const point = JSON.parse((await body.getAttribute("data-lantern-stand-point"))!) as {
      x: number;
      y: number;
      radius: number;
    };
    expect(point.radius).toBeGreaterThan(0);

    // The glint is only a visual affordance; hide it so the tap lands on the
    // canvas itself and exercises the in-world Lantern Stand hit test.
    await page.getByTestId("lantern-stand-glint").evaluate((element) => {
      (element as HTMLElement).style.display = "none";
    });
    await page.mouse.click(point.x, point.y);

    const board = page.getByTestId("lantern-board");
    await expect(board).toBeVisible();
    await expect(body).toHaveAttribute("data-board-open", "true");
    await page.getByTestId("lantern-board-close").click();
    await expect(board).toBeHidden();
    await expect(body).toHaveAttribute("data-board-open", "false");
  });

  test("a live Ameen Window stacks above the open board without overlap", async ({ page }) => {
    await openCourtyard(page, "central-east-europe");
    const body = page.locator("body");

    await lightLantern(page, "peace");

    const ameen = page.getByTestId("ameen-window");
    await expect(ameen).toBeVisible();

    await page.getByTestId("dock-board").click();
    const board = page.getByTestId("lantern-board");
    await expect(board).toBeVisible();
    await expect(ameen).toBeVisible();

    const ameenBox = await ameen.boundingBox();
    const boardBox = await board.boundingBox();
    expect(ameenBox).not.toBeNull();
    expect(boardBox).not.toBeNull();
    // The board's bottom edge rests above the live window's top edge.
    expect(boardBox!.y + boardBox!.height).toBeLessThanOrEqual(ameenBox!.y + 1);

    await page.getByTestId("lantern-board-close").click();
    await expect(board).toBeHidden();
    await expect(body).toHaveAttribute("data-ameen-visible", "true");
  });

  test("a lit wall hook opens the nameless inspect card and re-kindles once without a new window", async ({
    page,
  }) => {
    await openCourtyard(page, "east-asia");
    const body = page.locator("body");

    const hook = await lightLantern(page, "family");
    const lanternId = await body.getAttribute("data-last-lit-lantern-id");
    expect(lanternId).toBeTruthy();
    await expect
      .poll(
        async () =>
          (await readHookPoints(page)).find((candidate) => candidate.hookIndex === hook)?.lit,
        { timeout: 10_000 },
      )
      .toBe(true);
    const point = (await readHookPoints(page)).find((candidate) => candidate.hookIndex === hook);
    expect(point).toBeTruthy();

    await page.mouse.click(point!.x, point!.y);
    const card = page.getByTestId("lantern-inspect");
    await expect(card).toBeVisible();
    await expect(page.getByTestId("lantern-inspect-intention")).toContainText(
      "For Family & Loved Ones",
    );
    await expect(page.getByTestId("lantern-inspect-window")).toContainText("Lit during");
    await expect(page.getByTestId("lantern-inspect-bust").locator("svg")).toHaveCount(1);

    const cardText = await card.innerText();
    expect(cardText).not.toMatch(/\d/);
    expect(cardText).not.toMatch(/\b(ago|hours?|minutes?)\b/i);
    expect(cardText).not.toMatch(/display ?name|user ?id|last seen/i);

    // Wait for the collective pause to close, then answer the older lantern.
    await expect(page.getByTestId("ameen-window")).toBeHidden({ timeout: 18_000 });
    const rekindledBefore = Number((await body.getAttribute("data-rekindled-events")) ?? 0);

    const sayAmeen = page.getByTestId("lantern-inspect-say-ameen");
    await sayAmeen.click();
    await expect(sayAmeen).toContainText("Intention held ✦");
    await expect(sayAmeen).toBeDisabled();
    await expect
      .poll(async () => Number((await body.getAttribute("data-rekindled-events")) ?? 0), {
        timeout: 5_000,
      })
      .toBe(rekindledBefore + 1);

    // A re-kindling never opens a fresh Ameen Window.
    await page.waitForTimeout(700);
    await expect(page.getByTestId("ameen-window")).toBeHidden();

    // Once per lantern: reopening the card keeps the quiet confirmation. The
    // lit lantern keeps its gentle pendulum swing, so re-read its current point
    // instead of tapping coordinates captured a moment ago.
    await page.getByTestId("lantern-inspect-close").click();
    await expect(card).toBeHidden();
    const reopenPoint = (await readHookPoints(page)).find(
      (candidate) => candidate.hookIndex === hook,
    );
    expect(reopenPoint).toBeTruthy();
    await page.mouse.click(reopenPoint!.x, reopenPoint!.y);
    await expect(card).toBeVisible();
    await expect(page.getByTestId("lantern-inspect-say-ameen")).toBeDisabled();
  });

  test("a board row opens the same inspect card, whose secondary link returns to the board", async ({
    page,
  }) => {
    await openCourtyard(page, "oceania");
    const body = page.locator("body");

    await lightLantern(page, "gratitude");
    const lanternId = await body.getAttribute("data-last-lit-lantern-id");
    expect(lanternId).toBeTruthy();
    await page.getByTestId("dock-board").click();

    const board = page.getByTestId("lantern-board");
    await expect(board).toBeVisible();
    expect(await page.getByTestId("lantern-board-row").count()).toBeGreaterThanOrEqual(1);
    const row = page.locator(
      `[data-testid="lantern-board-row"][data-lantern-id="${lanternId}"]`,
    );
    await expect(row).toHaveCount(1);
    await expect(row.getByTestId("lantern-board-bust").locator("svg")).toHaveCount(1);

    await row.click();
    const card = page.getByTestId("lantern-inspect");
    await expect(card).toBeVisible();
    await expect(board).toBeHidden();
    await expect(page.getByTestId("lantern-inspect-intention")).toContainText(
      "For Gratitude & Barakah",
    );
    await expect(page.getByTestId("lantern-inspect-window")).toContainText("Lit during");

    await page.getByTestId("lantern-inspect-board-link").click();
    await expect(board).toBeVisible();
    await expect(card).toBeHidden();
    await expect(row).toHaveCount(1);

    // The row's own Say Ameen is quiet and once per lantern too.
    await expect(page.getByTestId("ameen-window")).toBeHidden({ timeout: 18_000 });
    const before = Number((await body.getAttribute("data-rekindled-events")) ?? 0);
    const rowAmeen = row.getByTestId("lantern-board-ameen");
    await rowAmeen.click();
    await expect
      .poll(async () => Number((await body.getAttribute("data-rekindled-events")) ?? 0), {
        timeout: 5_000,
      })
      .toBe(before + 1);
    await expect(rowAmeen).toBeDisabled();
    await expect(page.getByTestId("ameen-window")).toBeHidden();
  });
});
