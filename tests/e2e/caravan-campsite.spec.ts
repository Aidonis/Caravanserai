import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { STORAGE_KEYS } from "../../src/client/state/storage";

function uniqueEmail(): string {
  return `caravan-campsite-e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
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

function expectNoNumericCounters(text: string): void {
  expect(text).not.toMatch(
    /\b\d+\s*(visitors?|people|online|members?|lanterns?|days?|streak|hosts?|cups?|guests?|kettles?)\b/i,
  );
  expect(text).not.toMatch(/\b\d+\s*\/\s*\d+\b/);
}

/** The scene mode is stored through readJson/writeJson, so decode it the same way. */
async function storedSceneMode(page: Page): Promise<unknown> {
  const raw = await page.evaluate(
    (key) => window.localStorage.getItem(key),
    STORAGE_KEYS.sceneMode,
  );
  return raw === null ? null : JSON.parse(raw);
}

test.describe("Caravan Campsite", () => {
  test.describe.configure({ timeout: 120_000 });

  test("switches [On the Road | Campsite] locally and remembers the choice across reload", async ({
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

    await signIn(page, "Layla");
    await createCaravan(page, "Hearth Circle");

    const body = page.locator("body");
    // The segmented pill only exists inside a Caravan and defaults to the road.
    await expect(page.getByTestId("scene-switch")).toBeVisible();
    await expect(body).toHaveAttribute("data-caravan-scene", "on_the_road");
    await expect(body).toHaveAttribute("data-scene-mode", "on_the_road");
    await expect(page.getByTestId("scene-switch-road")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("scene-switch-campsite")).toHaveAttribute("aria-pressed", "false");

    await page.getByTestId("scene-switch-campsite").click();
    await expect(body).toHaveAttribute("data-caravan-scene", "campsite");
    await expect(body).toHaveAttribute("data-scene-mode", "campsite");
    await expect(page.getByTestId("scene-switch-campsite")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("scene-switch-road")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("caravan-canvas")).toBeVisible();
    expect(await storedSceneMode(page)).toBe("campsite");

    // The scene pill and dock share one thumb-zone unit and recede for sheets.
    await page.getByTestId("dock-avatar-state").click();
    await expect(page.getByTestId("avatar-sheet")).toBeVisible();
    await expect(page.getByTestId("scene-switch")).toBeHidden();
    await expect(page.getByTestId("bottom-dock")).toBeHidden();
    await page.getByTestId("avatar-sheet-close").click();
    await expect(page.getByTestId("scene-switch")).toBeVisible();
    await expect(page.getByTestId("bottom-dock")).toBeVisible();

    // The local ambience choice survives a reload without touching the Caravan.
    await page.reload();
    await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-scene", "campsite");
    await expect(page.getByTestId("scene-switch-campsite")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("scene-switch-road").click();
    await expect(body).toHaveAttribute("data-caravan-scene", "on_the_road");
    expect(await storedSceneMode(page)).toBe("on_the_road");

    expectNoNumericCounters(await body.innerText());
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("keeps each member's scene choice local across two Caravan tabs", async ({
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
    await createCaravan(page, "Two Hearths");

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

      // Member A settles at the Campsite; Member B stays On the Road.
      await page.getByTestId("scene-switch-campsite").click();
      await expect(hostBody).toHaveAttribute("data-caravan-scene", "campsite");
      await expect(guestBody).toHaveAttribute("data-caravan-scene", "on_the_road");
      expect(await storedSceneMode(guestPage)).not.toBe("campsite");

      // Each member can choose independently, in either direction.
      await guestPage.getByTestId("scene-switch-campsite").click();
      await expect(guestBody).toHaveAttribute("data-caravan-scene", "campsite");
      await expect(hostBody).toHaveAttribute("data-caravan-scene", "campsite");
      await page.getByTestId("scene-switch-road").click();
      await expect(hostBody).toHaveAttribute("data-caravan-scene", "on_the_road");
      await expect(guestBody).toHaveAttribute("data-caravan-scene", "campsite");

      // Reloading one member never changes the other member's view.
      await page.reload();
      await expect(hostBody).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
      await expect(hostBody).toHaveAttribute("data-caravan-state", "connected", {
        timeout: 20_000,
      });
      await expect(hostBody).toHaveAttribute("data-caravan-scene", "on_the_road");
      await expect(guestBody).toHaveAttribute("data-caravan-scene", "campsite");

      expectNoNumericCounters(await hostBody.innerText());
      expectNoNumericCounters(await guestBody.innerText());
      expect(pageErrors).toEqual([]);
    } finally {
      await guestContext.close();
    }
  });

  test("keeps all four Caravan actions tappable through diegetic glints under Hide UI in both scenes", async ({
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
    await createCaravan(page, "Glint Hearth");

    const body = page.locator("body");

    const expectFourDockActions = async (): Promise<void> => {
      await expect(page.getByTestId("dock-avatar-state")).toBeVisible();
      await expect(page.getByTestId("dock-pass-tea")).toBeVisible();
      await expect(page.getByTestId("dock-light")).toBeVisible();
      await expect(page.getByTestId("dock-kettle")).toBeVisible();
      await expect(page.getByTestId("dock-board")).toBeHidden();
    };

    const hideUi = async (): Promise<void> => {
      await page.getByTestId("hide-ui").click();
      await expect(body).toHaveAttribute("data-hide-ui", "true");
      await expect(page.getByTestId("scene-switch")).toBeHidden();
      await expect(page.getByTestId("bottom-dock")).toBeHidden();
    };

    const expectFourGlints = async (): Promise<void> => {
      // 1:1 fixture glints stay reachable with every HUD layer gone.
      await expect(page.getByTestId("diegetic-glint")).toBeVisible();
      await expect(page.getByTestId("tea-tray-glint")).toBeVisible();
      await expect(page.getByTestId("caravan-lantern-glint")).toBeVisible();
      await expect(page.getByTestId("kettle-glint")).toBeVisible();
    };

    // ---------- Campsite: the hearth's four fixtures ----------
    await page.getByTestId("scene-switch-campsite").click();
    await expect(body).toHaveAttribute("data-caravan-scene", "campsite");
    await expectFourDockActions();
    await hideUi();
    await expectFourGlints();

    // Avatar State <-> player avatar / left tent nook.
    await page.getByTestId("diegetic-glint").click();
    await expect(page.getByTestId("avatar-sheet")).toBeVisible();
    await page.getByTestId("avatar-sheet-close").click();

    // Pass Tea <-> foreground hearth tea & dates tray.
    const pulses = Number((await body.getAttribute("data-warmth-pulses")) ?? "0");
    await page.getByTestId("tea-tray-glint").click();
    await expect(body).toHaveAttribute("data-hospitality", "Tea is shared");
    await expect
      .poll(async () => Number((await body.getAttribute("data-warmth-pulses")) ?? "0"))
      .toBeGreaterThan(pulses);

    // Light <-> right-side Belongings Lantern Rack opens the 8-icon wheel.
    await page.getByTestId("caravan-lantern-glint").click();
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    await page.getByTestId("intention-wheel-backdrop").click({ position: { x: 4, y: 4 } });
    await expect(page.getByTestId("intention-wheel")).toBeHidden();

    // Kettle <-> simmering Welcome Kettle tripod opens the calm Pour Card.
    await page.getByTestId("kettle-glint").click();
    await expect(page.getByTestId("kettle-sheet")).toBeVisible();
    await expect(page.getByTestId("kettle-status")).toContainText("waiting softly");
    expectNoNumericCounters(await body.innerText());
    await page.getByTestId("kettle-pour").click();
    await expect(page.getByTestId("kettle-sheet")).toBeHidden();
    await expect(body).toHaveAttribute("data-kettle-poured", "true");

    // The ordinary dock keeps the same four Caravan actions with the HUD on.
    await page.getByTestId("show-ui").click();
    await expect(page.getByTestId("bottom-dock")).toBeVisible();
    await expectFourDockActions();

    // ---------- On the Road: the convoy's four fixtures ----------
    await page.getByTestId("scene-switch-road").click();
    await expect(body).toHaveAttribute("data-caravan-scene", "on_the_road");
    await hideUi();
    await expectFourGlints();

    // Avatar State <-> the walking own silhouette.
    await page.getByTestId("diegetic-glint").click();
    await expect(page.getByTestId("avatar-sheet")).toBeVisible();
    await page.getByTestId("avatar-sheet-close").click();

    // Pass Tea <-> the mounted tea satchel.
    const roadPulses = Number((await body.getAttribute("data-warmth-pulses")) ?? "0");
    await page.getByTestId("tea-tray-glint").click();
    await expect
      .poll(async () => Number((await body.getAttribute("data-warmth-pulses")) ?? "0"))
      .toBeGreaterThan(roadPulses);

    // Light <-> the roadside lantern fixture opens the 8-icon wheel.
    await page.getByTestId("caravan-lantern-glint").click();
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    await page.getByTestId("intention-wheel-backdrop").click({ position: { x: 4, y: 4 } });
    await expect(page.getByTestId("intention-wheel")).toBeHidden();

    // Kettle <-> the brass travel kettle slung from the Howdah. Re-opening the
    // sheet clears the previous pour so the calm card starts fresh.
    await page.getByTestId("kettle-glint").click();
    await expect(page.getByTestId("kettle-sheet")).toBeVisible();
    await expect(body).toHaveAttribute("data-kettle-poured", "false");
    await expect(page.getByTestId("kettle-status")).toContainText("waiting softly");
    expectNoNumericCounters(await body.innerText());
    await page.getByTestId("kettle-sheet-close").click();
    await expect(page.getByTestId("kettle-sheet")).toBeHidden();

    await page.getByTestId("show-ui").click();
    await expect(page.getByTestId("bottom-dock")).toBeVisible();
    await expectFourDockActions();

    expectNoNumericCounters(await body.innerText());
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
