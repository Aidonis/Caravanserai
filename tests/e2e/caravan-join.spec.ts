import { expect, request as playwrightRequest, test, type Page } from "@playwright/test";

const BASE_URL = `http://127.0.0.1:${process.env.VITE_PORT || 5173}`;
const STYLE = { headwearId: 6, garmentId: 2, scarfId: 3, paletteId: 5 };

function uniqueEmail(): string {
  return `caravan-e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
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
  await expect(sheet).toContainText("Start or Join a Caravan");

  await page.getByTestId("caravan-create-name").fill(name);
  await page.getByTestId("caravan-create-submit").click();

  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-name", name);
}

async function inviteCode(page: Page): Promise<string> {
  await page.getByTestId("caravan-invite-open").click();
  await expect(page.getByTestId("caravan-sheet")).toBeVisible();
  await expect(page.getByTestId("caravan-invite-qr").locator("svg")).toBeVisible();
  const link = await page.getByTestId("caravan-invite-link").inputValue();
  expect(link).toMatch(/\/join\/cav_.+\./);
  const code = link.split("/join/")[1];
  await page.getByTestId("caravan-sheet-close").click();
  return code;
}

async function apiSignIn(displayName: string) {
  const context = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const email = uniqueEmail();
  const requested = await context.post("/api/auth/request-code", { data: { email } });
  const { demoCode } = (await requested.json()) as { demoCode: string };
  const verified = await context.post("/api/auth/verify-code", {
    data: { email, code: demoCode, avatarStyle: STYLE },
  });
  expect(verified.status()).toBe(200);
  await context.patch("/api/auth/display-name", { data: { displayName } });
  return context;
}

function expectNoHeadcount(text: string): void {
  expect(text).not.toMatch(/\b\d+\s*\/\s*\d+\b/);
}

test.describe("Caravan creation, invite links & the Caravan | Station switcher", () => {
  test("creates a solo Caravan, shows a QR invite, and lands returning members straight in it", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });

    await signIn(page, "Layla");
    await createCaravan(page, "Lantern Circle");

    const presence = page.getByTestId("caravan-presence");
    await expect(presence).toBeVisible();
    await expect(presence).toContainText("Layla");
    await expect(presence).toContainText("Keeper");
    await expect(page.getByTestId("place-pill")).toContainText("Lantern Circle");
    await expect(page.getByTestId("mode-caravan")).toHaveAttribute("aria-pressed", "true");

    const code = await inviteCode(page);
    expect(code.length).toBeGreaterThan(10);

    expectNoHeadcount(await presence.innerText());
    expectNoHeadcount(await page.getByTestId("caravan-sheet").innerText());

    await page.reload();
    await expect(page.locator("body")).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
    await expect(page.locator("body")).toHaveAttribute("data-caravan-name", "Lantern Circle");
    await expect(page.locator("body")).toHaveAttribute("data-caravan-state", "connected", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("caravan-sheet")).toBeHidden();
    await expect(page.getByTestId("caravan-presence")).toContainText("Layla");

    expect(pageErrors).toEqual([]);
  });

  test("joins from a /join/<code> link and appears beside the first member", async ({ page, browser }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await signIn(page, "Layla");
    await createCaravan(page, "Desert Rose");
    const code = await inviteCode(page);

    const guestPage = await browser.newPage();
    const guestErrors: string[] = [];
    guestPage.on("pageerror", (error) => guestErrors.push(error.message));
    try {
      await guestPage.goto(`${BASE_URL}/join/${code}?bots=0`);

      const preview = guestPage.getByTestId("caravan-sheet");
      await expect(preview).toBeVisible();
      await expect(guestPage.getByTestId("caravan-preview-name")).toHaveText("Desert Rose");
      await expect(guestPage.getByTestId("caravan-preview-status")).toHaveText("A spot is open");

      const previewText = await guestPage.getByTestId("caravan-sheet").innerText();
      expect(previewText).not.toContain("Layla");
      expectNoHeadcount(previewText);

      // Signed-out visitors can preview, then sign in to join.
      await guestPage.getByTestId("caravan-preview-join").click();
      await expect(guestPage.getByTestId("auth-sheet")).toBeVisible();
      await signIn(guestPage, "Yusuf");

      await expect(guestPage.getByTestId("caravan-preview-join")).toHaveText("Join this Caravan");
      await guestPage.getByTestId("caravan-preview-join").click();

      await expect(guestPage.locator("body")).toHaveAttribute("data-mode", "caravan", {
        timeout: 20_000,
      });
      await expect(guestPage.locator("body")).toHaveAttribute("data-caravan-state", "connected", {
        timeout: 20_000,
      });
      await expect(guestPage.getByTestId("caravan-presence")).toContainText("Yusuf");

      // The first member sees the companion arrive over the Caravan socket.
      await expect(page.getByTestId("caravan-member-list")).toContainText("Yusuf", {
        timeout: 20_000,
      });
      expectNoHeadcount(await page.getByTestId("caravan-presence").innerText());
      expect(guestErrors).toEqual([]);
    } finally {
      await guestPage.close();
    }
  });

  test("offers warm Station and Start-your-own fallbacks when the circle is full or the link expired", async ({
    page,
  }) => {
    const keeper = await apiSignIn("Keeper");
    const created = await keeper.post("/api/caravans", { data: { name: "Full Circle" } });
    expect(created.status()).toBe(200);
    const { caravan } = (await created.json()) as {
      caravan: { caravanId: string; inviteCode: string };
    };

    for (let index = 0; index < 7; index++) {
      const companion = await apiSignIn(`Companion ${index}`);
      const joined = await companion.post(`/api/invites/${encodeURIComponent(caravan.inviteCode)}/join`, {
        data: {},
      });
      expect(joined.status()).toBe(200);
      await companion.dispose();
    }

    await page.goto(`/join/${caravan.inviteCode}?bots=0`);
    const sheet = page.getByTestId("caravan-sheet");
    await expect(sheet).toBeVisible();
    await expect(page.getByTestId("caravan-preview-status")).toHaveText("This Caravan is full");
    await expect(page.getByTestId("caravan-enter-station")).toBeVisible();
    await expect(page.getByTestId("caravan-start-own")).toBeVisible();

    const fullText = await sheet.innerText();
    expect(fullText).not.toContain("Keeper");
    expect(fullText).not.toContain("Companion");
    expectNoHeadcount(fullText);

    await page.getByTestId("caravan-enter-station").click();
    await expect(page.locator("body")).toHaveAttribute("data-mode", "station");
    await expect(page).toHaveURL(`${BASE_URL}/`);

    await page.goto(`/join/${caravan.caravanId}.expired-token?bots=0`);
    await expect(page.getByTestId("caravan-preview-status")).toHaveText("This invite link has expired");
    await expect(page.getByTestId("caravan-enter-station")).toBeVisible();
    await expect(page.getByTestId("caravan-start-own")).toBeVisible();

    await keeper.dispose();
  });

  test("switches Caravan and Station over one active socket while carrying Avatar State and Quiet Mode", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await signIn(page, "Traveller");
    await createCaravan(page, "Quiet Company");

    await page.getByTestId("dock-avatar-state").click();
    await page.getByTestId("avatar-state-reading").click();
    await page.getByTestId("avatar-sheet-close").click();
    await page.getByTestId("quiet-mode").click();

    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-avatar-state", "reading");
    await expect(body).toHaveAttribute("data-quiet-mode", "true");

    await page.getByTestId("mode-station").click();
    await expect(body).toHaveAttribute("data-mode", "station");
    await expect(body).toHaveAttribute("data-courtyard-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-avatar-state", "reading");
    await expect(body).toHaveAttribute("data-quiet-mode", "true");
    await expect(body).toHaveAttribute("data-ws-mode", "courtyard");
    await expect(body).toHaveAttribute("data-ws-connections", "1");
    await expect(page.getByTestId("mode-station")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("mode-caravan").click();
    await expect(body).toHaveAttribute("data-mode", "caravan");
    await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
    await expect(body).toHaveAttribute("data-avatar-state", "reading");
    await expect(body).toHaveAttribute("data-quiet-mode", "true");
    await expect(body).toHaveAttribute("data-ws-mode", "caravan");
    await expect(body).toHaveAttribute("data-ws-connections", "1");
    await expect(page.getByTestId("mode-caravan")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("caravan-presence")).toContainText("Reading");

    expect(pageErrors).toEqual([]);
  });
});
