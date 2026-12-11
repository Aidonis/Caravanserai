import { expect, test, type Page } from "@playwright/test";

import { STORAGE_KEYS } from "../../src/client/state/storage";

function uniqueEmail(): string {
  return `soundscape-e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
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
}

async function enterConnectedCourtyard(page: Page): Promise<void> {
  await page.goto("/?bots=0");
  await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
    timeout: 20_000,
  });
}

function watchErrors(page: Page): { consoleErrors: string[]; pageErrors: string[] } {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  return { consoleErrors, pageErrors };
}

async function audioAttributes(page: Page): Promise<Record<string, string | null>> {
  const body = page.locator("body");
  const keys = [
    "data-audio-unlocked",
    "data-audio-context",
    "data-audio-bed",
    "data-audio-tone",
    "data-audio-master",
    "data-audio-ambience",
    "data-audio-resonance",
    "data-audio-chimes",
    "data-audio-hum",
    "data-audio-ambient",
    "data-audio-cues",
  ];
  const result: Record<string, string | null> = {};
  for (const key of keys) result[key] = await body.getAttribute(key);
  return result;
}

test.describe("Procedural Web Audio soundscape", () => {
  test.describe.configure({ timeout: 90_000 });

  test("is unmuted by default, has no permanent HUD mute button or autoplay prompt, and unlocks on first tap", async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = watchErrors(page);
    await enterConnectedCourtyard(page);

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-audio-master", "on");
    await expect(body).toHaveAttribute("data-audio-ambience", "on");
    await expect(body).toHaveAttribute("data-audio-resonance", "both");
    await expect(body).toHaveAttribute("data-audio-bed", "courtyard");
    await expect(body).toHaveAttribute("data-audio-unlocked", "false");

    // There is no permanent mute control in the slim top HUD and no autoplay
    // modal, banner or gate anywhere in the first frame.
    await expect(
      page.getByTestId("hud").locator('[aria-label*="mute" i], [data-testid*="mute" i]'),
    ).toHaveCount(0);
    await expect(
      page.getByText(/autoplay|tap to (enable|unmute)|enable sound|sound is off/i),
    ).toHaveCount(0);

    // Any tap is a valid unlock gesture, and it fades in silently.
    await page.mouse.click(195, 430);
    await expect(body).toHaveAttribute("data-audio-unlocked", "true");
    await expect(body).toHaveAttribute("data-audio-context", "running");
    await expect(body).toHaveAttribute("data-audio-ambient", "true");

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("persists Master Sound, Scene Ambience and Social Resonance from the corner settings sheet", async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = watchErrors(page);
    await enterConnectedCourtyard(page);

    const body = page.locator("body");
    await page.getByTestId("atmosphere-open").click();
    await expect(page.getByTestId("atmosphere-sheet")).toBeVisible();

    await expect(page.getByTestId("audio-master-on")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("audio-ambience-on")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("audio-resonance-both")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("audio-master-muted").click();
    await page.getByTestId("audio-ambience-off").click();
    await page.getByTestId("audio-resonance-chimes").click();

    // In-place updates keep keyboard focus on the toggled control.
    await expect(page.getByTestId("audio-resonance-chimes")).toBeFocused();
    await expect(page.getByTestId("audio-master-muted")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("audio-ambience-off")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("audio-resonance-chimes")).toHaveAttribute("aria-pressed", "true");

    const stored = await page.evaluate(
      (key) => {
        const raw = window.localStorage.getItem(key);
        return raw === null ? null : JSON.parse(raw);
      },
      STORAGE_KEYS.audioPreferences,
    );
    expect(stored).toEqual({
      masterSound: "muted",
      sceneAmbience: "off",
      socialResonance: "chimes",
    });

    await page.reload();
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-audio-master", "muted");
    await expect(body).toHaveAttribute("data-audio-ambience", "off");
    await expect(body).toHaveAttribute("data-audio-resonance", "chimes");
    await expect(body).toHaveAttribute("data-audio-ambient", "false");
    await expect(body).toHaveAttribute("data-audio-chimes", "false");

    await page.getByTestId("atmosphere-open").click();
    await expect(page.getByTestId("audio-master-muted")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("audio-ambience-off")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("audio-resonance-chimes")).toHaveAttribute("aria-pressed", "true");

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("routes Quiet Mode social sound away, keeps Scene Ambience, ignores Hide UI and leaves Avatar State switches silent", async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = watchErrors(page);
    await enterConnectedCourtyard(page);

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-audio-chimes", "true");
    await expect(body).toHaveAttribute("data-audio-hum", "true");
    await expect(body).toHaveAttribute("data-audio-ambient", "true");

    await page.getByTestId("quiet-mode").click();
    await expect(body).toHaveAttribute("data-quiet-mode", "true");
    await expect(body).toHaveAttribute("data-audio-chimes", "false");
    await expect(body).toHaveAttribute("data-audio-hum", "false");
    await expect(body).toHaveAttribute("data-audio-ambient", "true");

    // Hide UI is purely visual: every audio route and preference is unchanged.
    const beforeHide = await audioAttributes(page);
    await page.getByTestId("hide-ui").click();
    await expect(body).toHaveAttribute("data-hide-ui", "true");
    expect(await audioAttributes(page)).toEqual(beforeHide);
    await page.getByTestId("show-ui").click();
    expect(await audioAttributes(page)).toEqual(beforeHide);

    // Avatar State switches and UI toggles are silent: no new cue is emitted.
    const cuesBefore = Number(await body.getAttribute("data-audio-cues"));
    await page.getByTestId("dock-avatar-state").click();
    await expect(page.getByTestId("avatar-sheet")).toBeVisible();
    await page.getByTestId("avatar-state-reading").click();
    await expect(body).toHaveAttribute("data-avatar-state", "reading");
    await page.getByTestId("avatar-sheet-close").click();
    expect(Number(await body.getAttribute("data-audio-cues"))).toBe(cuesBefore);

    await expect(body).toHaveAttribute("data-audio-chimes", "false");
    await expect(body).toHaveAttribute("data-audio-hum", "false");
    await expect(body).toHaveAttribute("data-audio-ambient", "true");

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("crossfades the Courtyard, On the Road and Campsite ambient beds", async ({ page }) => {
    const { consoleErrors, pageErrors } = watchErrors(page);
    await enterConnectedCourtyard(page);

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-audio-bed", "courtyard");

    await signIn(page, "Noor");
    await createCaravan(page, "Soundscape Caravan");
    await expect(body).toHaveAttribute("data-audio-bed", "road");

    await page.getByTestId("scene-switch-campsite").click();
    await expect(body).toHaveAttribute("data-audio-bed", "campsite");

    await page.getByTestId("scene-switch-road").click();
    await expect(body).toHaveAttribute("data-audio-bed", "road");

    await page.getByTestId("mode-station").click();
    await expect(body).toHaveAttribute("data-mode", "station");
    await expect(body).toHaveAttribute("data-audio-bed", "courtyard");

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});