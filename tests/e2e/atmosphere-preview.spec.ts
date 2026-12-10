import { expect, test, type Page } from "@playwright/test";

test.use({ timezoneId: "Europe/London", deviceScaleFactor: 1 });
test.describe.configure({ timeout: 90_000 });

const FIXED_NOW = new Date("2026-12-09T16:05:00Z");

const LONDON_TIMINGS = {
  Fajr: "06:12",
  Sunrise: "07:38",
  Dhuhr: "12:10",
  Asr: "14:23",
  Maghrib: "16:41",
  Isha: "18:07",
};

function aladhanPayload(timings: Record<string, string>): unknown {
  return {
    code: 200,
    status: "OK",
    data: {
      timings,
      date: { gregorian: { date: "09-12-2026" } },
      meta: { timezone: "Europe/London" },
    },
  };
}

async function stubAladhan(page: Page): Promise<void> {
  await page.route("https://api.aladhan.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/json",
      body: JSON.stringify(aladhanPayload(LONDON_TIMINGS)),
    });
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

test.describe("Atmosphere Preview, Hijri lunar lighting & GLSL3 sky", () => {
  test("scrubs five-prayer presets and lunar phases, then Auto-resets in one tap", async ({ page }) => {
    const { consoleErrors, pageErrors } = watchErrors(page);
    await stubAladhan(page);
    await page.clock.install({ time: FIXED_NOW });
    await page.goto("/?bots=0");

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-atmosphere-preview", "auto");

    // A live WebGL2 context is the single forward pass, never a composer chain.
    const webgl = await page.getByTestId("scene-canvas").evaluate((element) => {
      if (!(element instanceof HTMLCanvasElement)) return null;
      const context = element.getContext("webgl2");
      return context ? context.getParameter(context.VERSION) : null;
    });
    expect(webgl).not.toBeNull();

    await page.getByTestId("atmosphere-open").click();
    const sheet = page.getByTestId("atmosphere-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(/preview/i)).toBeVisible();

    // Five-prayer presets.
    for (const preset of ["fajr", "duha", "dhuhr", "asr", "maghrib", "isha"]) {
      await expect(page.getByTestId(`atmosphere-preset-${preset}`)).toBeVisible();
    }

    await page.getByTestId("atmosphere-preset-maghrib").click();
    await expect(body).toHaveAttribute("data-atmosphere-preview", "active");
    await expect(body).toHaveAttribute("data-atmosphere-preset", "maghrib");
    await expect(body).toHaveAttribute("data-atmosphere-hour", "19.1");
    await expect(page.getByTestId("atmosphere-preset-maghrib")).toHaveAttribute("aria-pressed", "true");

    const cue = page.getByTestId("preview-auto");
    await expect(cue).toBeVisible();
    await expect(cue).toContainText("Preview · Auto");

    // Suhoor Glow and Iftar Glow preset lobes.
    await page.getByTestId("atmosphere-preset-suhoor").click();
    await expect(body).toHaveAttribute("data-atmosphere-preset", "suhoor");
    const suhoor = Number(await body.getAttribute("data-suhoor-glow"));
    expect(suhoor).toBeGreaterThan(0.5);
    await page.getByTestId("atmosphere-preset-iftar").click();
    const iftar = Number(await body.getAttribute("data-iftar-glow"));
    expect(iftar).toBeGreaterThan(0.5);

    // Hour scrubber drives the same uniforms.
    const scrubber = page.getByTestId("atmosphere-hour");
    await scrubber.fill("14.5");
    await expect(body).toHaveAttribute("data-atmosphere-hour", "14.5");

    // Real Hijri lunar phases: New -> Crescent -> Quarter -> Full Badr -> Waning.
    for (const phase of ["new", "crescent", "quarter", "badr", "waning"]) {
      await expect(page.getByTestId(`atmosphere-lunar-${phase}`)).toBeVisible();
    }
    await page.getByTestId("atmosphere-lunar-new").click();
    expect(Number(await body.getAttribute("data-lunar-illumination"))).toBeLessThan(0.05);
    await page.getByTestId("atmosphere-lunar-badr").click();
    await expect(body).toHaveAttribute("data-lunar-phase-label", "Full Moon (Badr)");
    expect(Number(await body.getAttribute("data-lunar-illumination"))).toBeGreaterThan(0.95);
    const badrAmbient = Number(await body.getAttribute("data-lunar-ambient"));
    expect(badrAmbient).toBeGreaterThan(0.3);
    expect(badrAmbient).toBeLessThanOrEqual(0.401);

    // 1-tap Auto reset returns to live local time immediately.
    await page.getByTestId("atmosphere-sheet-close").click();
    await cue.click();
    await expect(body).toHaveAttribute("data-atmosphere-preview", "auto");
    await expect(cue).toBeHidden();
    const localHour = Number(await body.getAttribute("data-atmosphere-hour"));
    expect(localHour).toBeGreaterThanOrEqual(15.9);
    expect(localHour).toBeLessThanOrEqual(16.2);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("persists preview across a Station switch and clears it on reload", async ({ page }) => {
    const { consoleErrors, pageErrors } = watchErrors(page);
    await stubAladhan(page);
    await page.clock.install({ time: FIXED_NOW });
    await page.goto("/?bots=0");

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });

    await page.getByTestId("atmosphere-open").click();
    await page.getByTestId("atmosphere-preset-fajr").click();
    await page.getByTestId("atmosphere-lunar-crescent").click();
    await expect(body).toHaveAttribute("data-atmosphere-preview", "active");
    await expect(body).toHaveAttribute("data-atmosphere-preset", "fajr");
    const previewIllumination = await body.getAttribute("data-lunar-illumination");
    expect(Number(previewIllumination)).toBeLessThan(0.2);
    await page.getByTestId("atmosphere-sheet-close").click();

    // Moving between Courtyard/Station scenes keeps the override alive.
    await page.getByTestId("place-pill").click();
    await page.getByTestId("station-option-arabian-gulf").click();
    await expect(body).toHaveAttribute("data-station-id", "arabian-gulf");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-atmosphere-preview", "active");
    await expect(body).toHaveAttribute("data-atmosphere-preset", "fajr");
    await expect(page.getByTestId("preview-auto")).toBeVisible();

    // A page reload clears the session override and re-syncs to local time.
    await page.reload();
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-atmosphere-preview", "auto");
    await expect(page.getByTestId("preview-auto")).toBeHidden();
    const restored = Number(await body.getAttribute("data-lunar-illumination"));
    expect(restored).not.toBe(previewIllumination);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
