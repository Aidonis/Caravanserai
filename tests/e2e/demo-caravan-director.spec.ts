import { expect, test, type BrowserContext, type Page } from "@playwright/test";

interface LanternPoint {
  id: string;
  x: number;
  y: number;
  radius: number;
}

async function expectCourtyard(page: Page): Promise<void> {
  await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
    timeout: 20_000,
  });
}

async function enterDemoFromStation(page: Page): Promise<void> {
  const body = page.locator("body");
  await page.getByTestId("mode-caravan").click();
  await expect(page.getByTestId("caravan-sheet")).toBeVisible();
  await expect(page.getByTestId("caravan-sheet")).toContainText("1-Tap Demo Caravan");
  await page.getByTestId("caravan-demo-start").click();
  await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-demo", "true");
  await expect(body).toHaveAttribute("data-caravan-state", "demo");
  await expect(body).toHaveAttribute("data-ws-connections", "0");
}

async function enterDemoCaravan(page: Page): Promise<void> {
  await page.goto("/?bots=0");
  await expectCourtyard(page);
  await enterDemoFromStation(page);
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

async function tapLantern(page: Page, point: LanternPoint): Promise<void> {
  await page.mouse.click(point.x, point.y);
}

function isWarmKettleTier(tier: string | null): boolean {
  return tier === "steaming" || tier === "brimming";
}

function uniqueEmail(): string {
  return `demo-caravan-e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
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

function expectNoNumericCounters(text: string): void {
  expect(text).not.toMatch(
    /\b\d+\s*(visitors?|people|online|members?|lanterns?|days?|streak|hosts?|cups?|guests?|kettles?)\b/i,
  );
  expect(text).not.toMatch(/\b\d+\s*\/\s*\d+\b/);
  expect(text).not.toMatch(/\b(?:just now|moments? ago|minutes? ago|hours? ago)\b/i);
  const withoutGlowCountdown = text.replace(/\b(?:Suhoor|Iftar) in \d+m\b/gi, "");
  expect(withoutGlowCountdown).not.toMatch(
    /\b\d+\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hours?)\b/i,
  );
}

function trackErrors(page: Page, label: string, errors: string[]): void {
  page.on("pageerror", (error) => errors.push(`${label}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${label} console: ${message.text()}`);
  });
}

test.describe("1-Tap Demo Caravan & ?demo=1 Director Drawer", () => {
  test.describe.configure({ timeout: 180_000 });

  test("keeps the Director Drawer completely absent without ?demo=1", async ({ page }) => {
    const errors: string[] = [];
    trackErrors(page, "visit", errors);

    await page.goto("/?bots=0");
    await expectCourtyard(page);

    await expect(page.getByTestId("director-drawer")).toHaveCount(0);
    await expect(page.getByTestId("director-drawer-trigger")).toHaveCount(0);
    await expect(page.getByTestId("director-drawer-root")).toHaveCount(0);

    expectNoNumericCounters(await page.locator("body").innerText());
    expect(errors).toEqual([]);
  });

  test("an anonymous visitor enters a warm Demo Caravan, inspects named lanterns in both scenes and pours a cup", async ({
    page,
  }) => {
    const errors: string[] = [];
    trackErrors(page, "demo", errors);
    const body = page.locator("body");

    await enterDemoCaravan(page);

    // Six or seven companions plus the visitor, all inside the Caravan max.
    const allMembers = page.locator('[data-testid="caravan-member"]');
    const memberCount = await allMembers.count();
    expect(memberCount).toBeGreaterThanOrEqual(7);
    expect(memberCount).toBeLessThanOrEqual(8);
    const companions = page.locator('[data-testid="caravan-member"][data-self="false"]');
    const companionCount = await companions.count();
    expect(companionCount).toBeGreaterThanOrEqual(6);
    expect(companionCount).toBeLessThanOrEqual(7);
    await expect(body).toHaveAttribute("data-caravan-name", "Demo Caravan");
    await expect(page.getByTestId("caravan-presence")).toContainText("You");
    await expect(body).toHaveAttribute("data-caravan-lantern-count", String(companionCount));
    await expect(body).toHaveAttribute("data-auth-state", "anonymous");

    // A pre-warmed Welcome Kettle and its upper-middle pill.
    const tier = await body.getAttribute("data-kettle-tier");
    expect(isWarmKettleTier(tier)).toBe(true);
    const pill = page.getByTestId("welcome-kettle-pill");
    await expect(pill).toBeVisible();
    await expect(pill).toHaveText(/The kettle is (steaming warmly|brimming with warmth)/);

    // Every local Caravan control keeps working inside the Demo sandbox.
    // The place pill opens Start or Join with its local Scenery picker.
    await page.getByTestId("place-pill").click();
    const sheet = page.getByTestId("caravan-sheet");
    await expect(sheet).toBeVisible();
    await page.getByTestId("caravan-biome-oasis").click();
    await expect(body).toHaveAttribute("data-biome-id", "oasis");
    await page.getByTestId("caravan-sheet-close").click();
    await expect(sheet).toBeHidden();

    const namesBefore = await body.getAttribute("data-show-caravan-names");
    await page.getByTestId("caravan-names-toggle").click();
    await expect(body).toHaveAttribute(
      "data-show-caravan-names",
      namesBefore === "true" ? "false" : "true",
    );

    await page.getByTestId("atmosphere-open").click();
    await expect(page.getByTestId("atmosphere-sheet")).toBeVisible();
    await page.getByTestId("atmosphere-sheet-close").click();
    await expect(page.getByTestId("atmosphere-sheet")).toBeHidden();

    await page.getByTestId("quiet-mode").click();
    await expect(body).toHaveAttribute("data-quiet-mode", "true");
    await page.getByTestId("quiet-mode").click();
    await expect(body).toHaveAttribute("data-quiet-mode", "false");

    await page.getByTestId("hide-ui").click();
    await expect(body).toHaveAttribute("data-hide-ui", "true");
    await expect(page.getByTestId("diegetic-glint")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("tea-tray-glint")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("caravan-lantern-glint")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("kettle-glint")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("show-ui").click();
    await expect(body).toHaveAttribute("data-hide-ui", "false");

    // Tap a companion's named lantern On the Road.
    const roadPoint = await waitForLanternPoint(page);
    await tapLantern(page, roadPoint);
    const inspect = page.getByTestId("lantern-inspect");
    await expect(inspect).toBeVisible();
    await expect(page.getByTestId("lantern-inspect-name")).not.toBeEmpty();
    await expect(page.getByTestId("lantern-inspect-window")).toContainText("Lit during");
    const rekindledBefore = Number((await body.getAttribute("data-rekindled-events")) ?? "0");
    const sayAmeen = page.getByTestId("lantern-inspect-say-ameen");
    await expect(sayAmeen).toBeEnabled();
    await sayAmeen.click();
    await expect(sayAmeen).toContainText("Intention held");
    await expect(sayAmeen).toBeDisabled();
    await expect
      .poll(async () => Number((await body.getAttribute("data-rekindled-events")) ?? "0"), {
        timeout: 5_000,
      })
      .toBe(rekindledBefore + 1);
    await expect(page.getByTestId("lantern-inspect-board-link")).toBeHidden();
    await page.getByTestId("lantern-inspect-close").click();
    await expect(inspect).toBeHidden();

    // The same named lanterns sit on the Campsite Belongings Lantern Rack.
    await page.getByTestId("scene-switch-campsite").click();
    await expect(body).toHaveAttribute("data-caravan-scene", "campsite");
    const campsitePoint = await waitForLanternPoint(page);
    await tapLantern(page, campsitePoint);
    await expect(inspect).toBeVisible();
    await expect(page.getByTestId("lantern-inspect-name")).not.toBeEmpty();
    await page.getByTestId("lantern-inspect-close").click();
    await expect(inspect).toBeHidden();

    // Avatar State switching keeps the visitor's own silhouette live.
    await page.getByTestId("dock-avatar-state").click();
    await page.getByTestId("avatar-state-reading").click();
    await page.getByTestId("avatar-sheet-close").click();
    await expect(body).toHaveAttribute("data-avatar-state", "reading");

    // Pass Tea & Dates ripples warmly with no server socket.
    const pulses = Number((await body.getAttribute("data-warmth-pulses")) ?? "0");
    await page.getByTestId("dock-pass-tea").click();
    await expect(body).toHaveAttribute("data-hospitality", "Tea is shared");
    await expect
      .poll(async () => Number((await body.getAttribute("data-warmth-pulses")) ?? "0"))
      .toBeGreaterThan(pulses);

    // Light Lantern opens the wheel, lights the visitor's own lantern and its live Ameen Window.
    await page.getByTestId("dock-light").click();
    await expect(page.getByTestId("intention-wheel")).toBeVisible();
    await page.getByTestId("intention-petal-family").click();
    await expect(page.getByTestId("intention-wheel")).toBeHidden();
    await expect
      .poll(async () => await body.getAttribute("data-caravan-lantern-count"), { timeout: 20_000 })
      .toBe(String(companionCount + 1));
    const ameen = page.getByTestId("ameen-window");
    await expect(ameen).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("ameen-intention")).toContainText("For Family & Loved Ones");
    await page.getByTestId("say-ameen").click();
    await expect(page.getByTestId("say-ameen")).toContainText("Intention held");

    // Pouring clears the pre-warmed kettle, blooms steam and clears the pill.
    await expect(pill).toBeVisible();
    await pill.click();
    await expect(page.getByTestId("kettle-sheet")).toBeVisible();
    await page.getByTestId("kettle-pour").click();
    await expect(page.getByTestId("kettle-sheet")).toBeHidden();
    await expect(body).toHaveAttribute("data-kettle-tier", "idle");
    await expect(body).toHaveAttribute("data-kettle-poured", "true");
    await expect(body).toHaveAttribute("data-kettle-blooms", "1");
    await expect(pill).toBeHidden();

    // Station releases Demo cleanly and holds exactly one live socket.
    await page.getByTestId("mode-station").click();
    await expect(body).toHaveAttribute("data-mode", "station");
    await expect(body).toHaveAttribute("data-caravan-demo", "false");
    await expect(body).toHaveAttribute("data-ws-connections", "1", { timeout: 20_000 });
    await expectCourtyard(page);

    // The switcher never traps them in Demo: it offers Start or Join, whose
    // 1-Tap Demo option returns to the same warm, already-poured session.
    await page.getByTestId("mode-caravan").click();
    const startSheet = page.getByTestId("caravan-sheet");
    await expect(startSheet).toBeVisible();
    await expect(startSheet).toContainText("Start or Join a Caravan");
    await expect(page.getByTestId("caravan-demo-start")).toBeVisible();
    await page.getByTestId("caravan-demo-start").click();
    await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-demo", "true");
    await expect(body).toHaveAttribute("data-kettle-tier", "idle");
    await expect(body).toHaveAttribute("data-ws-connections", "0");

    expectNoNumericCounters(await body.innerText());
    expect(errors).toEqual([]);
  });

  test("keeps concurrent visitors fully isolated across two browser contexts", async ({
    browser,
  }) => {
    const errors: string[] = [];
    const contextA: BrowserContext = await browser.newContext();
    const contextB: BrowserContext = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();
    trackErrors(pageA, "A", errors);
    trackErrors(pageB, "B", errors);

    try {
      await enterDemoCaravan(pageA);
      const bodyA = pageA.locator("body");
      const beforePour = await bodyA.getAttribute("data-kettle-tier");
      expect(isWarmKettleTier(beforePour)).toBe(true);

      await pageA.getByTestId("welcome-kettle-pill").click();
      await pageA.getByTestId("kettle-pour").click();
      await expect(bodyA).toHaveAttribute("data-kettle-tier", "idle");

      await pageA.getByTestId("dock-light").click();
      await pageA.getByTestId("intention-petal-peace").click();
      await expect
        .poll(async () => await bodyA.getAttribute("data-caravan-lantern-ids"), {
          timeout: 20_000,
        })
        .toContain("-self-");

      // Context B is a different visitor: its own untouched Demo Caravan.
      await enterDemoCaravan(pageB);
      const bodyB = pageB.locator("body");
      const tierB = await bodyB.getAttribute("data-kettle-tier");
      expect(isWarmKettleTier(tierB)).toBe(true);
      await expect(bodyB).toHaveAttribute("data-kettle-blooms", "0");
      await expect(bodyB).toHaveAttribute("data-caravan-lantern-lit-events", "0");
      const lanternIdsB = (await bodyB.getAttribute("data-caravan-lantern-ids")) ?? "";
      expect(lanternIdsB).not.toContain("-self-");
      const companionCountB = await pageB
        .locator('[data-testid="caravan-member"][data-self="false"]')
        .count();
      await expect(bodyB).toHaveAttribute("data-caravan-lantern-count", String(companionCountB));

      expect(errors).toEqual([]);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test("leaves a signed-in real Caravan untouched and returns to it after a Demo visit", async ({
    page,
  }) => {
    const errors: string[] = [];
    trackErrors(page, "real", errors);
    const body = page.locator("body");

    await page.goto("/?demo=1&bots=0");
    await expectCourtyard(page);
    await signIn(page, "Amina");
    await createCaravan(page, "Lantern Circle");
    await expect(body).toHaveAttribute("data-caravan-lantern-count", "0");
    const realCaravanId = await body.getAttribute("data-caravan-id");
    expect(realCaravanId).toBeTruthy();

    // A signed-in Keeper can still try the Demo from the invite drawer.
    await page.getByTestId("place-pill").click();
    await expect(page.getByTestId("caravan-sheet")).toBeVisible();
    await page.getByTestId("caravan-demo-start").click();
    await expect(body).toHaveAttribute("data-caravan-demo", "true");
    await expect(body).toHaveAttribute("data-caravan-name", "Demo Caravan");
    await expect(body).toHaveAttribute("data-ws-connections", "0");

    // Station releases Demo; the real Caravan was never sent anything.
    await page.getByTestId("mode-station").click();
    await expect(body).toHaveAttribute("data-mode", "station");
    await expect(body).toHaveAttribute("data-caravan-demo", "false");
    await expectCourtyard(page);

    // The Caravan switcher returns to the untouched real Caravan.
    await page.getByTestId("mode-caravan").click();
    await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-name", "Lantern Circle");
    await expect(body).toHaveAttribute("data-caravan-id", realCaravanId!);
    await expect(body).toHaveAttribute("data-caravan-demo", "false");
    await expect(body).toHaveAttribute("data-caravan-lantern-count", "0");

    // A Director refill from the real Caravan hops into Demo (stashing the real
    // one) instead of surfacing synthetic hosts in live members' UI.
    await page.getByTestId("director-drawer-trigger").click();
    await page.getByTestId("director-kettle").click();
    await expect(body).toHaveAttribute("data-caravan-demo", "true", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-name", "Demo Caravan");
    await expect(body).toHaveAttribute("data-ws-connections", "0");

    // Station leaves Demo and the real Caravan is still untouched.
    await page.getByTestId("mode-station").click();
    await expect(body).toHaveAttribute("data-caravan-demo", "false");
    await page.getByTestId("mode-caravan").click();
    await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-id", realCaravanId!);
    await expect(body).toHaveAttribute("data-caravan-name", "Lantern Circle");
    await expect(body).toHaveAttribute("data-caravan-lantern-count", "0");

    expect(errors).toEqual([]);
  });

  test("the ?demo=1 Director Drawer cues every signature moment on tap", async ({ page }) => {
    const errors: string[] = [];
    trackErrors(page, "director", errors);
    const body = page.locator("body");

    await page.goto("/?demo=1&bots=0");
    await expectCourtyard(page);

    const trigger = page.getByTestId("director-drawer-trigger");
    await expect(trigger).toBeVisible();
    const drawer = page.getByTestId("director-drawer");
    await expect(drawer).toBeHidden();

    // Opening the panel must never shift the trigger pill under the cursor.
    const triggerBefore = await trigger.boundingBox();
    await trigger.click();
    await expect(drawer).toBeVisible();
    const triggerAfter = await trigger.boundingBox();
    expect(Math.abs((triggerAfter?.y ?? 0) - (triggerBefore?.y ?? 0))).toBeLessThanOrEqual(1);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    expectNoNumericCounters(await drawer.innerText());

    // Clicking outside dismisses it, so it cannot block the scene fixtures.
    await page.mouse.click(8, Math.round((page.viewportSize()?.height ?? 800) / 3));
    await expect(drawer).toBeHidden();
    await trigger.click();
    await expect(drawer).toBeVisible();

    // Hide UI folds the Director away with every other overlay; Show UI brings
    // its trigger back without leaving the panel open.
    await page.getByTestId("hide-ui").click();
    await expect(body).toHaveAttribute("data-hide-ui", "true");
    await expect(page.getByTestId("director-drawer-root")).toBeHidden();
    await page.getByTestId("show-ui").click();
    await expect(body).toHaveAttribute("data-hide-ui", "false");
    await expect(trigger).toBeVisible();
    await expect(page.getByTestId("director-drawer")).toBeHidden();
    await trigger.click();
    await expect(page.getByTestId("director-drawer")).toBeVisible();

    // On-cue Ameen Window: visible, answerable, with chimes and warm hum.
    await page.getByTestId("director-ameen").click();
    const ameen = page.getByTestId("ameen-window");
    await expect(ameen).toBeVisible({ timeout: 10_000 });
    await expect(body).toHaveAttribute("data-ameen-visible", "true");
    await expect(page.getByTestId("say-ameen")).toBeEnabled();
    await page.getByTestId("say-ameen").click();
    await expect(page.getByTestId("say-ameen")).toContainText("Intention held");
    await expect(ameen).toBeHidden({ timeout: 10_000 });

    // On-cue Pass Tea & Dates warmth ripple. Every cue folds the drawer away,
    // so reopen it for the next one.
    const pulses = Number((await body.getAttribute("data-warmth-pulses")) ?? "0");
    await trigger.click();
    await page.getByTestId("director-tea").click();
    await expect(body).toHaveAttribute("data-hospitality", "Tea is shared");
    await expect
      .poll(async () => Number((await body.getAttribute("data-warmth-pulses")) ?? "0"))
      .toBeGreaterThan(pulses);

    // Refilling from the Station hops cleanly into the Demo Caravan.
    await trigger.click();
    await page.getByTestId("director-kettle").click();
    await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-demo", "true");
    const pill = page.getByTestId("welcome-kettle-pill");
    await expect(pill).toBeVisible();
    const tier = await body.getAttribute("data-kettle-tier");
    expect(isWarmKettleTier(tier)).toBe(true);

    // Pouring then refilling restores the warm pill and tripod steam immediately.
    await pill.click();
    await page.getByTestId("kettle-pour").click();
    await expect(body).toHaveAttribute("data-kettle-tier", "idle");
    await expect(pill).toBeHidden();
    await trigger.click();
    await page.getByTestId("director-kettle").click();
    await expect(pill).toBeVisible();
    const refilledTier = await body.getAttribute("data-kettle-tier");
    expect(isWarmKettleTier(refilledTier)).toBe(true);

    // Instant hops across Station, On the Road and Campsite.
    await trigger.click();
    await page.getByTestId("director-hop-station").click();
    await expect(body).toHaveAttribute("data-mode", "station");
    await expect(body).toHaveAttribute("data-caravan-demo", "false");
    await expectCourtyard(page);

    await trigger.click();
    await page.getByTestId("director-hop-road").click();
    await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-caravan-demo", "true");
    await expect(body).toHaveAttribute("data-caravan-scene", "on_the_road");

    await trigger.click();
    await page.getByTestId("director-hop-campsite").click();
    await expect(body).toHaveAttribute("data-mode", "caravan");
    await expect(body).toHaveAttribute("data-caravan-scene", "campsite");

    // The collapsible corner drawer stays clear and keyboard-operable.
    await trigger.click();
    await page.getByTestId("director-drawer-close").click();
    await expect(page.getByTestId("director-drawer")).toBeHidden();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    await expect(page.getByTestId("director-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("director-drawer")).toBeHidden();

    expectNoNumericCounters(await body.innerText());
    expect(errors).toEqual([]);
  });

  test("Director cues inside Demo stay live across a full reload with fresh ids", async ({
    page,
  }) => {
    const errors: string[] = [];
    trackErrors(page, "reload", errors);
    const body = page.locator("body");
    const trigger = page.getByTestId("director-drawer-trigger");
    const ameen = page.getByTestId("ameen-window");
    const pill = page.getByTestId("welcome-kettle-pill");

    await page.goto("/?demo=1&bots=0");
    await expectCourtyard(page);
    await enterDemoFromStation(page);

    const firstLanternIds = new Set(
      ((await body.getAttribute("data-caravan-lantern-ids")) ?? "").split(" ").filter(Boolean),
    );
    expect(firstLanternIds.size).toBeGreaterThan(0);

    // Every cue works from inside the Demo Caravan itself.
    await trigger.click();
    await page.getByTestId("director-ameen").click();
    await expect(ameen).toBeVisible({ timeout: 10_000 });
    const firstWindowId = await body.getAttribute("data-ameen-window-id");
    const firstCueLanternId = await body.getAttribute("data-ameen-lantern-id");
    expect(firstWindowId).toBeTruthy();
    expect(firstCueLanternId).toContain("demo-lantern-cue-");
    await page.getByTestId("say-ameen").click();
    await expect(page.getByTestId("say-ameen")).toContainText("Intention held");
    await expect(ameen).toBeHidden({ timeout: 10_000 });

    const demoPulses = Number((await body.getAttribute("data-warmth-pulses")) ?? "0");
    await trigger.click();
    await page.getByTestId("director-tea").click();
    await expect(body).toHaveAttribute("data-hospitality", "Tea is shared");
    await expect
      .poll(async () => Number((await body.getAttribute("data-warmth-pulses")) ?? "0"))
      .toBeGreaterThan(demoPulses);

    await expect(pill).toBeVisible();
    await pill.click();
    await page.getByTestId("kettle-pour").click();
    await expect(body).toHaveAttribute("data-kettle-tier", "idle");
    await trigger.click();
    await page.getByTestId("director-kettle").click();
    await expect(pill).toBeVisible();
    expect(isWarmKettleTier(await body.getAttribute("data-kettle-tier"))).toBe(true);

    // A reload keeps the visitor's ledger, so without a fresh session nonce the
    // next Demo lantern and Ameen Window would be silently suppressed.
    await page.reload();
    await expectCourtyard(page);
    await enterDemoFromStation(page);

    const secondLanternIds = ((await body.getAttribute("data-caravan-lantern-ids")) ?? "")
      .split(" ")
      .filter(Boolean);
    expect(secondLanternIds.length).toBeGreaterThan(0);
    expect(secondLanternIds.some((id) => firstLanternIds.has(id))).toBe(false);

    await trigger.click();
    await page.getByTestId("director-ameen").click();
    await expect(ameen).toBeVisible({ timeout: 10_000 });
    const secondWindowId = await body.getAttribute("data-ameen-window-id");
    const secondCueLanternId = await body.getAttribute("data-ameen-lantern-id");
    expect(secondWindowId).not.toBe(firstWindowId);
    expect(secondCueLanternId).not.toBe(firstCueLanternId);
    expect(firstLanternIds.has(secondCueLanternId!)).toBe(false);
    await page.getByTestId("say-ameen").click();
    await expect(page.getByTestId("say-ameen")).toContainText("Intention held");

    const reloadedPulses = Number((await body.getAttribute("data-warmth-pulses")) ?? "0");
    await trigger.click();
    await page.getByTestId("director-tea").click();
    await expect
      .poll(async () => Number((await body.getAttribute("data-warmth-pulses")) ?? "0"))
      .toBeGreaterThan(reloadedPulses);

    await pill.click();
    await page.getByTestId("kettle-pour").click();
    await expect(body).toHaveAttribute("data-kettle-tier", "idle");
    await trigger.click();
    await page.getByTestId("director-kettle").click();
    await expect(pill).toBeVisible();
    expect(isWarmKettleTier(await body.getAttribute("data-kettle-tier"))).toBe(true);

    expectNoNumericCounters(await body.innerText());
    expect(errors).toEqual([]);
  });
});
