import { expect, test } from "@playwright/test";

const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
};

test.describe("Courtyard Pass Tea & Dates", () => {
  test("dock and Hide UI tray fixture share one calm hospitality ripple", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-warmth-pulses", "0");

    const dockButton = page.getByTestId("dock-pass-tea");
    await expect(dockButton).toBeVisible();
    await expect(dockButton).toContainText("Pass Tea");

    await dockButton.click();

    await expect(body).toHaveAttribute("data-warmth-pulses", "1");
    await expect(page.getByTestId("warmth-ripple")).toHaveClass(/is-active/);
    const toast = page.getByTestId("hospitality-toast");
    await expect(toast).toBeVisible();
    await expect(toast).toHaveText("Tea is shared");

    // The dock feedback stays present-tense hospitality with zero numeric counters.
    expect(await dockButton.innerText()).not.toMatch(/\d/);
    expect(await toast.innerText()).not.toMatch(/\d/);

    // Under Hide UI the foreground Majlis tea & dates tray keeps a subtle glint.
    await page.getByTestId("hide-ui").click();
    await expect(page.getByTestId("hud")).toBeHidden();
    const trayGlint = page.getByTestId("tea-tray-glint");
    await expect(trayGlint).toBeVisible({ timeout: 10_000 });
    await expect(trayGlint).toHaveAttribute("aria-label", /Pass Tea/);

    await trayGlint.click();
    await expect(body).toHaveAttribute("data-warmth-pulses", "2");
    await expect(toast).toHaveText("Tea is shared");

    // Hospitality itself never renders a numeric counter (prayer times may).
    const hospitalityCopy = [
      await dockButton.innerText(),
      await toast.innerText(),
      (await body.getAttribute("data-hospitality")) ?? "",
    ].join(" ");
    expect(hospitalityCopy).not.toMatch(/\d/);

    expect(pageErrors).toEqual([]);
  });

  test("Quiet Mode suppresses incoming Pass Tea and releases it when turned off", async ({ browser }) => {
    const contextA = await browser.newContext(MOBILE);
    const contextB = await browser.newContext(MOBILE);
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    const pageErrors: string[] = [];
    pageA.on("pageerror", (error) => pageErrors.push(`A: ${error.message}`));
    pageB.on("pageerror", (error) => pageErrors.push(`B: ${error.message}`));

    try {
      await pageA.goto("/?bots=0");
      await expect(pageA.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
        timeout: 20_000,
      });
      await pageB.goto("/?bots=0");
      await expect(pageB.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
        timeout: 20_000,
      });

      const bodyA = pageA.locator("body");
      const bodyB = pageB.locator("body");

      // Fill-first routing gathers both visitors into one shared Courtyard.
      await expect(bodyA).toHaveAttribute("data-courtyard-id", (await bodyB.getAttribute("data-courtyard-id"))!);

      await pageB.getByTestId("quiet-mode").click();
      await expect(bodyB).toHaveAttribute("data-quiet-mode", "true");
      await expect(bodyB).toHaveAttribute("data-quiet-buffered", "0");

      await pageA.getByTestId("dock-pass-tea").click();
      await expect(bodyA).toHaveAttribute("data-warmth-pulses", "1");

      // B holds the hospitality silently: no popup, no warmth pulse, no shame copy.
      await expect(bodyB).toHaveAttribute("data-quiet-buffered", "1");
      await expect(bodyB).toHaveAttribute("data-warmth-pulses", "0");
      await expect(pageB.getByTestId("hospitality-toast")).toBeHidden();
      const heldCopy = await pageB.locator("main").innerText();
      expect(heldCopy).not.toMatch(/missed|ignored|rejected|you were away/i);

      // Turning Quiet Mode off releases the held warmth calmly.
      await pageB.getByTestId("quiet-mode").click();
      await expect(bodyB).toHaveAttribute("data-quiet-mode", "false");
      await expect(bodyB).toHaveAttribute("data-quiet-buffered", "0");
      await expect(bodyB).toHaveAttribute("data-warmth-pulses", "1");
      await expect(pageB.getByTestId("hospitality-toast")).toHaveText("Tea is shared");

      expect(pageErrors).toEqual([]);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
