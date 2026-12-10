import { expect, test } from "@playwright/test";

test.describe("Courtyard walking skeleton", () => {
  test("lands directly in a live, anonymous Courtyard", async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");

    const canvas = page.getByTestId("scene-canvas");
    await expect(canvas).toBeVisible();

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);

    const webgl = await canvas.evaluate((element) => {
      if (!(element instanceof HTMLCanvasElement)) return null;
      const context = element.getContext("webgl2");
      if (!context) return null;
      return {
        version: context.getParameter(context.VERSION) as string,
        width: element.width,
        height: element.height,
      };
    });
    expect(webgl).not.toBeNull();
    expect(webgl!.version.toLowerCase()).toContain("webgl");
    expect(webgl!.width).toBeGreaterThan(0);
    expect(webgl!.height).toBeGreaterThan(0);

    // No sign-in wall or onboarding modal in the anonymous Station.
    await expect(page.getByText(/sign in|create account|onboarding|continue with/i)).toHaveCount(0);

    // The live CourtyardDO connection is established end to end.
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    const placePill = page.getByTestId("place-pill");
    await expect(placePill).toBeVisible();
    await expect(placePill).toContainText("Courtyard");

    // Place identity and Hide UI stay counter-free; the horizon pill may show
    // calm minute-level prayer copy but never a numeric headcount/streak.
    const placeText = await page.getByTestId("place-pill").innerText();
    expect(placeText).not.toMatch(/\d/);
    const hideText = await page.getByTestId("hide-ui").innerText();
    expect(hideText).not.toMatch(/\d/);
    const rendered = await page.locator("body").innerText();
    expect(rendered).not.toMatch(/\b\d+\s*(visitors?|people|online|members?|lanterns?|days?|streak)\b/i);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("Hide UI collapses every overlay while the scene stays interactive", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.getByTestId("place-pill")).toBeVisible();

    await page.getByTestId("hide-ui").click();

    await expect(page.getByTestId("place-pill")).toBeHidden();
    await expect(page.getByTestId("hud")).toBeHidden();
    await expect(page.getByTestId("show-ui")).toBeVisible();

    const canvas = page.getByTestId("scene-canvas");
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    await canvas.click({ position: { x: box!.width / 2, y: box!.height * 0.62 } });

    await expect(page.locator("body")).toHaveAttribute("data-warmth-pulses", "1");
    await expect(page.getByTestId("warmth-ripple")).toHaveClass(/is-active/);

    // The canvas still owns a live WebGL2 context after the HUD collapses.
    expect(
      await canvas.evaluate((element) =>
        element instanceof HTMLCanvasElement ? Boolean(element.getContext("webgl2")) : false,
      ),
    ).toBe(true);

    await page.getByTestId("show-ui").click();
    await expect(page.getByTestId("place-pill")).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});