import { expect, test, type Page } from "@playwright/test";

test.use({ timezoneId: "Europe/London" });

const FIXED_NOW = new Date("2026-12-09T16:05:00Z");

const LONDON_TIMINGS = {
  Fajr: "06:12",
  Sunrise: "07:38",
  Dhuhr: "12:10",
  Asr: "14:23",
  Maghrib: "16:41",
  Isha: "18:07",
};

// At 16:05 UTC Riyadh is 19:05 local, so this fixture sits just inside Iftar Glow.
const RIYADH_TIMINGS = {
  Fajr: "05:10",
  Sunrise: "06:30",
  Dhuhr: "11:50",
  Asr: "16:30",
  Maghrib: "18:45",
  Isha: "20:00",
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

async function stubAladhan(page: Page, healthy = true): Promise<void> {
  await page.route("https://api.aladhan.com/**", async (route) => {
    if (!healthy) {
      // A resolved-but-unusable payload exercises the same parse/offline
      // fallback path without a spurious browser "failed resource" console log.
      await route.fulfill({
        status: 200,
        headers: { "access-control-allow-origin": "*" },
        contentType: "application/json",
        body: JSON.stringify({ code: 503, status: "ERROR", data: null }),
      });
      return;
    }

    const url = new URL(route.request().url());
    const longitude = Number(url.searchParams.get("longitude"));
    // Riyadh's anchor longitude is ~46.7; London's is ~-0.1.
    const timings = longitude > 40 ? RIYADH_TIMINGS : LONDON_TIMINGS;
    await route.fulfill({
      status: 200,
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/json",
      body: JSON.stringify(aladhanPayload(timings)),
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

const COUNTER_PATTERN = /\b\d+\s*(visitors?|people|online|members?|lanterns?|days?|streak)\b/i;

test.describe("Regional Stations & prayer clock", () => {
  test("auto-detects the London Station and switches to the Arabian Gulf clock", async ({ page }) => {
    const { consoleErrors, pageErrors } = watchErrors(page);
    await stubAladhan(page);
    await page.clock.install({ time: FIXED_NOW });
    await page.goto("/?bots=0");

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });

    // Zero-geolocation auto-detection from the browser's IANA zone.
    await expect(body).toHaveAttribute("data-station-id", "uk-west-europe");
    await expect(body).toHaveAttribute("data-station-mode", "auto");
    await expect(body).toHaveAttribute("data-prayer-source", "aladhan");

    const pill = page.getByTestId("horizon-pill");
    await expect(pill).toBeVisible();
    await expect(pill).toHaveText("Iftar in 36m");
    await expect(pill).not.toContainText(/\d{1,2}:\d{2}:\d{2}/);

    // Visit the Gulf Station: the clock adopts Riyadh's anchor city.
    await page.getByTestId("place-pill").click();
    await expect(page.getByTestId("station-sheet")).toBeVisible();
    await page.getByTestId("station-option-arabian-gulf").click();

    await expect(body).toHaveAttribute("data-station-id", "arabian-gulf");
    await expect(body).toHaveAttribute("data-station-mode", "manual");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });
    await expect(pill).toHaveText("Iftar · Maghrib");

    // Return to the auto-detected Station.
    await page.getByTestId("place-pill").click();
    await page.getByTestId("station-auto").click();
    await expect(body).toHaveAttribute("data-station-id", "uk-west-europe");
    await expect(body).toHaveAttribute("data-station-mode", "auto");
    await expect(pill).toHaveText("Iftar in 36m");

    // Horizon pill preference persists in localStorage.
    await page.getByTestId("place-pill").click();
    await page.getByTestId("horizon-mode-within").click();
    await expect(body).toHaveAttribute("data-horizon-mode", "within-minutes");
    expect(await page.evaluate(() => localStorage.getItem("caravan:horizonPillMode"))).toBe('"within-minutes"');
    await page.getByTestId("station-sheet-close").click();
    await expect(page.getByTestId("station-sheet")).toBeHidden();

    const rendered = await body.innerText();
    expect(rendered).not.toMatch(COUNTER_PATTERN);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("falls back to deterministic solar/lunar math when AlAdhan fails", async ({ page }) => {
    const { consoleErrors, pageErrors } = watchErrors(page);
    await stubAladhan(page, false);
    await page.clock.install({ time: FIXED_NOW });
    await page.goto("/?bots=0");

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-station-id", "uk-west-europe");
    await expect(body).toHaveAttribute("data-prayer-source", "fallback");

    const pill = page.getByTestId("horizon-pill");
    await expect(pill).toBeVisible();
    await expect(pill).toHaveText(
      /^(Suhoor in \d+m|Suhoor · Fajr|Iftar in \d+m|Iftar · Maghrib|(Fajr|Sunrise|Dhuhr|Asr|Maghrib|Isha) · \d{1,2}:\d{2} (AM|PM))$/,
    );

    const illumination = Number(await body.getAttribute("data-lunar-illumination"));
    expect(illumination).toBeGreaterThanOrEqual(0);
    expect(illumination).toBeLessThanOrEqual(1);

    // Station switching keeps working offline and still uses the fallback.
    await page.getByTestId("place-pill").click();
    await page.getByTestId("station-option-south-asia").click();
    await expect(body).toHaveAttribute("data-station-id", "south-asia");
    await expect(body).toHaveAttribute("data-prayer-source", "fallback");
    await expect(pill).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
