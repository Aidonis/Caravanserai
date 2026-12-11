import { expect, test } from "@playwright/test";

test.describe("Avatar States, modular customization & Quiet Mode", () => {
  test("switches Avatar State in one tap with no confirmation and no banned states", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    const body = page.locator("body");
    const dockButton = page.getByTestId("dock-avatar-state");
    await expect(dockButton).toBeVisible();
    await expect(dockButton).toContainText("Travelling");

    await dockButton.click();
    const sheet = page.getByTestId("avatar-sheet");
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId("avatar-state-travelling")).toHaveAttribute("aria-pressed", "true");
    await expect(sheet.getByText(/fasting|exempt/i)).toHaveCount(0);

    await page.getByTestId("avatar-state-reading").click();
    await expect(body).toHaveAttribute("data-avatar-state", "reading");
    await expect(page.getByTestId("avatar-state-reading")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText(/are you sure|please confirm|confirm change/i)).toHaveCount(0);

    await page.getByTestId("avatar-state-working").click();
    await expect(body).toHaveAttribute("data-avatar-state", "working");
    await expect(dockButton).toContainText("Working");

    await page.getByTestId("avatar-sheet-close").click();
    await expect(sheet).toBeHidden();

    expect(pageErrors).toEqual([]);
  });

  test("persists a modular silhouette across reload", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    await page.getByTestId("dock-avatar-state").click();
    await expect(page.getByTestId("avatar-sheet")).toBeVisible();

    await page.getByTestId("avatar-headwear-6").click();
    await page.getByTestId("avatar-garment-2").click();
    await page.getByTestId("avatar-scarf-3").click();
    await page.getByTestId("avatar-palette-5").click();

    await expect(page.getByTestId("avatar-headwear-6")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("avatar-garment-2")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("avatar-scarf-3")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("avatar-palette-5")).toHaveAttribute("aria-pressed", "true");

    const stored = await page.evaluate(() => localStorage.getItem("caravan:avatarStyle"));
    expect(stored).not.toBeNull();
    expect(JSON.parse(stored!)).toEqual({ headwearId: 6, garmentId: 2, scarfId: 3, paletteId: 5 });

    await page.reload();
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await expect(page.locator("body")).toHaveAttribute("data-avatar-style", JSON.stringify({
      headwearId: 6,
      garmentId: 2,
      scarfId: 3,
      paletteId: 5,
    }));

    await page.getByTestId("dock-avatar-state").click();
    await expect(page.getByTestId("avatar-headwear-6")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("avatar-garment-2")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("avatar-scarf-3")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("avatar-palette-5")).toHaveAttribute("aria-pressed", "true");

    expect(pageErrors).toEqual([]);
  });
test("opens the Avatar State sheet from a diegetic tap while Hide UI is active", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    await page.getByTestId("hide-ui").click();
    await expect(page.getByTestId("hud")).toBeHidden();
    await expect(page.getByTestId("show-ui")).toBeVisible();

    const glint = page.getByTestId("diegetic-glint");
    await expect(glint).toBeVisible({ timeout: 10_000 });

    await glint.click();
    const sheet = page.getByTestId("avatar-sheet");
    await expect(sheet).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-sheet-open", "true");

    await page.getByTestId("avatar-state-reflecting").click();
    await expect(page.locator("body")).toHaveAttribute("data-avatar-state", "reflecting");

    await page.getByTestId("avatar-sheet-close").click();
    await expect(sheet).toBeHidden();
    await expect(page.locator("body")).toHaveAttribute("data-sheet-open", "false");
    await expect(glint).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test("toggles Quiet Mode from the top HUD and the sheet in sync", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    const body = page.locator("body");
    const quietButton = page.getByTestId("quiet-mode");
    await expect(quietButton).toBeVisible();
    await expect(quietButton).toHaveAttribute("aria-pressed", "false");
    await expect(body).toHaveAttribute("data-quiet-mode", "false");

    await quietButton.click();
    await expect(quietButton).toHaveAttribute("aria-pressed", "true");
    await expect(body).toHaveAttribute("data-quiet-mode", "true");
    await expect(body).toHaveAttribute("data-quiet-buffered", "0");

    await page.getByTestId("dock-avatar-state").click();
    const sheetQuiet = page.getByTestId("sheet-quiet-toggle");
    await expect(sheetQuiet).toHaveAttribute("aria-pressed", "true");

    await sheetQuiet.click();
    await expect(body).toHaveAttribute("data-quiet-mode", "false");
    await expect(quietButton).toHaveAttribute("aria-pressed", "false");

    await sheetQuiet.click();
    await expect(body).toHaveAttribute("data-quiet-mode", "true");
    await expect(quietButton).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("avatar-sheet-close").click();
    await quietButton.click();
    await expect(body).toHaveAttribute("data-quiet-mode", "false");
    await expect(quietButton).toHaveAttribute("aria-pressed", "false");

    expect(pageErrors).toEqual([]);
  });
});
