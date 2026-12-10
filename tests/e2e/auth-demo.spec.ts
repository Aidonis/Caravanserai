import { expect, test, type Page } from "@playwright/test";

function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
}

async function openAccount(page: Page): Promise<void> {
  await page.getByTestId("account-button").click();
  await expect(page.getByTestId("auth-sheet")).toBeVisible();
}

async function signInWithCode(page: Page, email: string): Promise<string> {
  await openAccount(page);
  await expect(page.getByTestId("auth-step-email")).toBeVisible();

  await page.getByTestId("auth-email-input").fill(email);
  await page.getByTestId("auth-email-submit").click();

  const banner = page.getByTestId("auth-demo-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/Demo mode — your sign-in code is/);

  const code = (await page.getByTestId("auth-demo-code").innerText()).trim();
  expect(code).toMatch(/^\d{6}$/);

  await page.getByTestId("auth-demo-fill").click();
  await expect(page.getByTestId("auth-code-input")).toHaveValue(code);

  await page.getByTestId("auth-verify-submit").click();
  return code;
}

test.describe("Demo-mode passwordless auth", () => {
  test("keeps anonymous arrival zero-wall and offers a quiet account entry", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-auth-state", "anonymous");
    await expect(page.getByTestId("auth-sheet")).toBeHidden();
    await expect(page.getByTestId("account-button")).toBeVisible();
    await expect(page.getByTestId("auth-email-input")).toBeHidden();

    // Public presence stays anonymous: no Display Name anywhere in the Station HUD.
    const hudText = await page.getByTestId("hud").innerText();
    expect(hudText).not.toMatch(/display name|@/i);

    expect(pageErrors).toEqual([]);
  });

  test("signs in with a 1-tap demo code, sets a Display Name and skips the prompt on reload", async ({
    page,
    context,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    const email = uniqueEmail();
    await signInWithCode(page, email);

    const prompt = page.getByTestId("auth-step-display-name");
    await expect(prompt).toBeVisible();
    await expect(page.getByTestId("auth-display-name-input")).toHaveAttribute("maxlength", "20");

    await page.getByTestId("auth-display-name-input").fill("Layla");
    await page.getByTestId("auth-display-name-save").click();

    await expect(page.getByTestId("auth-step-account")).toBeVisible();
    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-auth-state", "signed-in");
    await expect(body).toHaveAttribute("data-display-name-set", "true");

    // The 30-day session cookie is HttpOnly and SameSite=Lax.
    const cookies = await context.cookies();
    const session = cookies.find((cookie) => cookie.name === "caravan_session");
    expect(session).toBeTruthy();
    expect(session!.httpOnly).toBe(true);
    expect(session!.sameSite).toBe("Lax");
    const lifetimeDays = (session!.expires * 1000 - Date.now()) / (24 * 60 * 60 * 1000);
    expect(lifetimeDays).toBeGreaterThan(29);

    // The Display Name never appears in the public Station HUD.
    await page.getByTestId("auth-close").click();
    await expect(page.getByTestId("auth-sheet")).toBeHidden();
    const hudText = await page.getByTestId("hud").innerText();
    expect(hudText).not.toContain("Layla");

    // A returning signed-in visitor keeps the Display Name and is never prompted again.
    await page.reload();
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await expect(page.locator("body")).toHaveAttribute("data-auth-state", "signed-in");
    await expect(page.locator("body")).toHaveAttribute("data-display-name-set", "true");

    await openAccount(page);
    await expect(page.getByTestId("auth-step-account")).toBeVisible();
    await expect(page.getByTestId("auth-step-display-name")).toBeHidden();
    await expect(page.getByTestId("auth-account-name")).toHaveText("Layla");

    expect(pageErrors).toEqual([]);
  });

  test("signs out cleanly back to the anonymous Station without touching membership", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    await signInWithCode(page, uniqueEmail());
    await page.getByTestId("auth-display-name-input").fill("Yusuf");
    await page.getByTestId("auth-display-name-save").click();
    await expect(page.getByTestId("auth-step-account")).toBeVisible();

    await page.getByTestId("auth-sign-out").click();

    await expect(page.getByTestId("auth-sheet")).toBeHidden();
    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-auth-state", "anonymous");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected");

    const me = await page.request.get("/api/auth/me");
    expect(await me.json()).toEqual({ user: null });

    const cookies = await page.context().cookies();
    expect(cookies.find((cookie) => cookie.name === "caravan_session")).toBeFalsy();

    await openAccount(page);
    await expect(page.getByTestId("auth-step-email")).toBeVisible();

    expect(pageErrors).toEqual([]);
  });
});
