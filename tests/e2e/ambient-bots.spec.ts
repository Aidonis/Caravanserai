import { expect, test } from "@playwright/test";

test.use({ timezoneId: "Europe/London" });

const COUNTER_PATTERN = /\b\d+\s*(visitors?|people|online|members?|lanterns?|bots?|days?|streak)\b/i;

test.describe("AMBIENT_BOTS Courtyard warmth", () => {
  test("default arrival shows quiet company and warm seeded lanterns without counters", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/");
    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 25_000,
    });

    await expect(body).toHaveAttribute("data-ambient-bots", "true");

    // Ten to fourteen nameless silhouettes surround the visitor, never a label.
    await expect
      .poll(async () => Number((await body.getAttribute("data-presence-count")) ?? 0), {
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(11);
    const presenceCount = Number(await body.getAttribute("data-presence-count"));
    expect(presenceCount).toBeLessThanOrEqual(15);

    // Four to six fleeting lanterns already glow on the sixteen hooks and board.
    await expect
      .poll(async () => Number((await body.getAttribute("data-lit-lanterns")) ?? 0), {
        timeout: 15_000,
      })
      .toBeGreaterThanOrEqual(4);
    // Other suites may add a lantern to this shared Station, so the E2E seam
    // proves warmth is present; the worker seam proves the exact 4–6 seed on a
    // fresh Station.
    const litLanterns = Number(await body.getAttribute("data-lit-lanterns"));
    expect(litLanterns).toBeGreaterThanOrEqual(4);

    // The public scene never names a bot or exposes a numeric headcount.
    const rendered = await body.innerText();
    expect(rendered).not.toMatch(COUNTER_PATTERN);
    expect(rendered).not.toMatch(/\bbots?\b/i);
    expect(rendered).not.toMatch(/\b\d+\s*\/\s*16\b/);

    expect(pageErrors).toEqual([]);
  });

  test("?bots=0 arrives in a completely clean, quiet Courtyard", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    // Arabian Gulf is kept pristine by every other suite, so this proves the
    // opt-out itself leaves both silhouettes and lanterns empty.
    await page.addInitScript(() => {
      try {
        localStorage.setItem("caravan:preferredStationId", JSON.stringify("arabian-gulf"));
      } catch {
        // A fresh origin may not expose storage before the first navigation.
      }
    });
    await page.goto("/?bots=0");

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 25_000,
    });
    await expect(body).toHaveAttribute("data-ambient-bots", "false");
    await expect(body).toHaveAttribute("data-presence-count", "1");
    await expect(body).toHaveAttribute("data-lit-lanterns", "0");

    await page.getByTestId("dock-board").click();
    await expect(page.getByTestId("lantern-board")).toBeVisible();
    await expect(body).toHaveAttribute("data-board-rows", "0");
    await expect(page.locator('[data-testid="lantern-board-row"]')).toHaveCount(0);
    await page.getByTestId("lantern-board-close").click();

    const rendered = await body.innerText();
    expect(rendered).not.toMatch(COUNTER_PATTERN);
    expect(rendered).not.toMatch(/\bbots?\b/i);

    expect(pageErrors).toEqual([]);
  });
});
