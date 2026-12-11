import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { CARAVAN_COPY } from "../../src/shared/copy";

function uniqueEmail(): string {
  return `caravan-lanterns-e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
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

interface LanternPoint {
  id: string;
  x: number;
  y: number;
  radius: number;
}

async function readLanternPoints(page: Page): Promise<LanternPoint[]> {
  const raw = (await page.locator("body").getAttribute("data-caravan-lantern-points")) ?? "[]";
  return JSON.parse(raw) as LanternPoint[];
}

async function waitForLanternPoint(page: Page): Promise<LanternPoint> {
  let point: LanternPoint | null = null;
  await expect
    .poll(
      async () => {
        const points = await readLanternPoints(page);
        point = points[0] ?? null;
        return point !== null && point.radius > 0;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  return point!;
}

async function waitForLanternPointChange(
  page: Page,
  previous: LanternPoint,
): Promise<LanternPoint> {
  let point: LanternPoint | null = null;
  await expect
    .poll(
      async () => {
        const points = await readLanternPoints(page);
        point = points[0] ?? null;
        if (!point || point.radius <= 0) return false;
        return Math.abs(point.x - previous.x) > 8 || Math.abs(point.y - previous.y) > 8;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  return point!;
}

async function tapLantern(page: Page, point: LanternPoint): Promise<void> {
  // A tap lands on whatever diegetic layer is top-most at that point. Under
  // Hide UI a glint may sit over the lantern; its handler inspects the
  // lantern rather than activating its own fixture. Mouse coordinates keep the
  // real viewport point intact instead of forcing a specific DOM target.
  await page.mouse.click(point.x, point.y);
}

function expectNoNumericCounters(text: string): void {
  expect(text).not.toMatch(
    /\b\d+\s*(visitors?|people|online|members?|lanterns?|days?|streak|hosts?|cups?|guests?|kettles?)\b/i,
  );
  expect(text).not.toMatch(/\b\d+\s*\/\s*\d+\b/);
  // The horizon pill is deliberately minute-level during a Glow window
  // ("Iftar in 24m"), so strip only that sanctioned copy before banning any
  // other ticking duration.
  const withoutGlowCountdown = text.replace(/\b(?:Suhoor|Iftar) in \d+m\b/gi, "");
  expect(withoutGlowCountdown).not.toMatch(
    /\b\d+\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?)\b/i,
  );
}

test.describe("Caravan named Dua Lanterns and direct in-scene inspect", () => {
  test.describe.configure({ timeout: 120_000 });

  test("lights from the dock, shows calm cooldown copy and inspects the named lantern in both scenes and under Hide UI", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    await signIn(page, "Amina");
    await createCaravan(page, "Lantern Circle");

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-caravan-lantern-count", "0");
    await expect(page.getByTestId("dock-board")).toBeHidden();

    // Light from the dock opens the exact same 8-icon Rub-el-Hizb wheel.
    await page.getByTestId("dock-light").click();
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    await expect(page.locator('[data-testid^="intention-petal-"]')).toHaveCount(8);
    await page.getByTestId("intention-petal-family").click();
    await expect(page.getByTestId("intention-wheel")).toBeHidden();

    await expect
      .poll(async () => await body.getAttribute("data-caravan-lantern-count"), { timeout: 20_000 })
      .toBe("1");
    await expect
      .poll(async () => await body.getAttribute("data-caravan-lantern-lit-events"))
      .toBe("1");
    const lanternId = await body.getAttribute("data-caravan-lantern-ids");
    expect(lanternId).toBeTruthy();

    // A live collective pause appears for the new lantern.
    const ameen = page.getByTestId("ameen-window");
    await expect(ameen).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("ameen-intention")).toContainText("For Family & Loved Ones");

    // A quick second light gets calm zero-guilt copy, never a numeric timer.
    await page.getByTestId("dock-light").click();
    await page.getByTestId("intention-petal-peace").click();
    await expect(page.getByTestId("calm-notice")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("calm-notice")).toContainText(CARAVAN_COPY.lanternCooldown);
    await expect(body).toHaveAttribute("data-caravan-lantern-count", "1");
    await expect(body).toHaveAttribute("data-caravan-lantern-lit-events", "1");

    // Direct in-scene inspect, right where the lantern hangs beside Amina.
    const roadPoint = await waitForLanternPoint(page);
    await tapLantern(page, roadPoint);

    const inspect = page.getByTestId("lantern-inspect");
    await expect(inspect).toBeVisible();
    await expect(page.getByTestId("lantern-inspect-name")).toHaveText("Amina");
    await expect(inspect).toHaveAttribute("aria-labelledby", "lantern-inspect-name");
    await expect(page.getByTestId("lantern-inspect-bust").locator("svg")).toHaveCount(1);
    await expect(page.getByTestId("lantern-inspect-intention")).toContainText(
      "For Family & Loved Ones",
    );
    await expect(page.getByTestId("lantern-inspect-window")).toContainText("Lit during");
    await expect(page.getByTestId("lantern-inspect-window")).not.toContainText(/ago|hour|minute/i);
    await expect(page.getByTestId("lantern-inspect-board-link")).toBeHidden();
    await expect(page.getByTestId("lantern-board")).toBeHidden();

    // The worker-authored Ameen Window and the inspect card never overlap.
    if (await ameen.isVisible()) {
      const inspectBox = await inspect.boundingBox();
      const ameenBox = await ameen.boundingBox();
      expect(inspectBox).not.toBeNull();
      expect(ameenBox).not.toBeNull();
      expect(inspectBox!.y + inspectBox!.height).toBeLessThanOrEqual(ameenBox!.y + 1);
    }

    const inspectText = await inspect.innerText();
    expect(inspectText).not.toMatch(/\d/);
    expect(inspectText).not.toMatch(/\b(ago|hours?|minutes?|seconds?)\b/i);
    expectNoNumericCounters(await body.innerText());

    await page.getByTestId("lantern-inspect-close").click();
    await expect(inspect).toBeHidden();

    // Let the collective pause rest before answering the older lantern.
    await expect(ameen).toBeHidden({ timeout: 18_000 });

    // The lantern hangs beside Amina without stealing her torso tap: the
    // avatar opens Avatar State, while the lantern opens its own card.
    const memberPoints = JSON.parse(
      (await body.getAttribute("data-caravan-member-points")) ?? "[]",
    ) as Array<{ name: string; x: number; y: number }>;
    const selfPoint = memberPoints.find((point) => point.name === "Amina") ?? memberPoints[0];
    expect(selfPoint).toBeDefined();
    await page.mouse.click(selfPoint!.x, selfPoint!.y);
    await expect(page.getByTestId("avatar-sheet")).toBeVisible();
    await page.getByTestId("avatar-sheet-close").click();
    await expect(page.getByTestId("avatar-sheet")).toBeHidden();
    await tapLantern(page, await waitForLanternPoint(page));
    await expect(inspect).toBeVisible();
    await page.getByTestId("lantern-inspect-close").click();
    await expect(inspect).toBeHidden();

    const rekindledBefore = Number((await body.getAttribute("data-rekindled-events")) ?? 0);
    await tapLantern(page, await waitForLanternPoint(page));
    await expect(inspect).toBeVisible();
    const sayAmeen = page.getByTestId("lantern-inspect-say-ameen");
    await expect(sayAmeen).toBeEnabled();
    await sayAmeen.click();
    await expect(sayAmeen).toContainText("Intention held ✦");
    await expect(sayAmeen).toBeDisabled();
    await expect
      .poll(async () => Number((await body.getAttribute("data-rekindled-events")) ?? 0), {
        timeout: 5_000,
      })
      .toBe(rekindledBefore + 1);
    await expect(ameen).toBeHidden();
    await page.getByTestId("lantern-inspect-close").click();
    await expect(inspect).toBeHidden();

    // The same lantern is inspected directly under Hide UI.
    await page.getByTestId("hide-ui").click();
    await expect(body).toHaveAttribute("data-hide-ui", "true");
    await expect(page.getByTestId("hud")).toBeHidden();
    await expect(page.getByTestId("bottom-dock")).toBeHidden();
    await tapLantern(page, await waitForLanternPoint(page));
    await expect(inspect).toBeVisible();
    await expect(page.getByTestId("lantern-inspect-name")).toHaveText("Amina");
    await expect(page.getByTestId("lantern-inspect-board-link")).toBeHidden();
    await page.getByTestId("lantern-inspect-close").click();
    await expect(inspect).toBeHidden();

    // The same named lantern hangs on the Campsite Belongings Lantern Rack.
    await page.getByTestId("show-ui").click();
    await page.getByTestId("scene-switch-campsite").click();
    await expect(body).toHaveAttribute("data-caravan-scene", "campsite");

    const campsitePoint = await waitForLanternPointChange(page, roadPoint);
    await tapLantern(page, campsitePoint);
    await expect(inspect).toBeVisible();
    await expect(page.getByTestId("lantern-inspect-name")).toHaveText("Amina");
    await expect(page.getByTestId("lantern-inspect-intention")).toContainText(
      "For Family & Loved Ones",
    );
    await expect(page.getByTestId("lantern-inspect-window")).toContainText("Lit during");
    await expect(page.getByTestId("lantern-inspect-bust").locator("svg")).toHaveCount(1);
    await expect(page.getByTestId("lantern-inspect-board-link")).toBeHidden();
    expectNoNumericCounters(await inspect.innerText());
    await page.getByTestId("lantern-inspect-close").click();
    await expect(inspect).toBeHidden();

    expectNoNumericCounters(await body.innerText());
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("two companions share the live pause and both see the named lantern by its lighter", async ({
    page,
    browser,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await signIn(page, "Amina");
    await createCaravan(page, "Shared Lanterns");

    const code = await inviteCode(page);
    const guestContext: BrowserContext = await browser.newContext();
    const guestPage = await guestContext.newPage();
    guestPage.on("pageerror", (error) => pageErrors.push(error.message));

    try {
      await joinFromInvite(guestPage, code, "Yusuf");
      const hostBody = page.locator("body");
      const guestBody = guestPage.locator("body");
      await expect(hostBody).toHaveAttribute("data-caravan-online-count", "2", {
        timeout: 20_000,
      });

      await page.getByTestId("dock-light").click();
      await page.getByTestId("intention-petal-gratitude").click();
      await expect
        .poll(async () => await hostBody.getAttribute("data-caravan-lantern-count"), {
          timeout: 20_000,
        })
        .toBe("1");
      await expect
        .poll(async () => await guestBody.getAttribute("data-caravan-lantern-count"), {
          timeout: 20_000,
        })
        .toBe("1");

      const hostAmeen = page.getByTestId("ameen-window");
      const guestAmeen = guestPage.getByTestId("ameen-window");
      await expect(hostAmeen).toBeVisible({ timeout: 10_000 });
      await expect(guestAmeen).toBeVisible({ timeout: 10_000 });
      await expect(guestPage.getByTestId("ameen-intention")).toContainText(
        "For Gratitude & Barakah",
      );

      // Both taps coalesce into one shared warmth tier, with no per-player list.
      await page.getByTestId("say-ameen").click();
      await guestPage.getByTestId("say-ameen").click();
      await expect
        .poll(async () => Number((await hostBody.getAttribute("data-ameen-resonance-tier")) ?? 0), {
          timeout: 10_000,
        })
        .toBeGreaterThanOrEqual(1);
      await expect
        .poll(async () => Number((await guestBody.getAttribute("data-ameen-resonance-tier")) ?? 0), {
          timeout: 10_000,
        })
        .toBeGreaterThanOrEqual(1);
      expectNoNumericCounters(await hostAmeen.innerText());
      await expect(hostAmeen).not.toContainText(/Amina|Yusuf/);

      // The guest inspects Amina's lantern directly and sees her name.
      const guestPoint = await waitForLanternPoint(guestPage);
      await tapLantern(guestPage, guestPoint);
      const guestInspect = guestPage.getByTestId("lantern-inspect");
      await expect(guestInspect).toBeVisible();
      await expect(guestPage.getByTestId("lantern-inspect-name")).toHaveText("Amina");
      await expect(guestPage.getByTestId("lantern-inspect-intention")).toContainText(
        "For Gratitude & Barakah",
      );
      await expect(guestPage.getByTestId("lantern-inspect-window")).toContainText("Lit during");
      await expect(guestPage.getByTestId("lantern-inspect-bust").locator("svg")).toHaveCount(1);
      await expect(guestPage.getByTestId("lantern-inspect-board-link")).toBeHidden();
      // The guest already answered this lantern in the live pause.
      await expect(guestPage.getByTestId("lantern-inspect-say-ameen")).toBeDisabled();
      expectNoNumericCounters(await guestInspect.innerText());

      await guestPage.getByTestId("lantern-inspect-close").click();
      await expect(guestInspect).toBeHidden();

      expectNoNumericCounters(await hostBody.innerText());
      expect(pageErrors).toEqual([]);
    } finally {
      await guestContext.close();
    }
  });
});
