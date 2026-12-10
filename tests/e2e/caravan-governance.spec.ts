import { expect, request as playwrightRequest, test, type Page } from "@playwright/test";

const BASE_URL = `http://127.0.0.1:${process.env.VITE_PORT || 5173}`;
const STYLE = { headwearId: 6, garmentId: 2, scarfId: 3, paletteId: 5 };

function uniqueEmail(): string {
  return `caravan-gov-e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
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

async function inviteCode(page: Page): Promise<string> {
  await page.getByTestId("caravan-invite-open").click();
  await expect(page.getByTestId("caravan-sheet")).toBeVisible();
  const link = await page.getByTestId("caravan-invite-link").inputValue();
  expect(link).toMatch(/\/join\/cav_.+\./);
  await page.getByTestId("caravan-sheet-close").click();
  return link.split("/join/")[1];
}

async function joinFromInvite(page: Page, code: string, displayName: string): Promise<void> {
  await page.goto(`${BASE_URL}/join/${code}?bots=0`);
  const preview = page.getByTestId("caravan-sheet");
  await expect(preview).toBeVisible();
  await expect(page.getByTestId("caravan-preview-status")).toHaveText("A spot is open");

  await page.getByTestId("caravan-preview-join").click();
  await signIn(page, displayName);
  await expect(page.getByTestId("caravan-preview-join")).toHaveText("Join this Caravan");
  await page.getByTestId("caravan-preview-join").click();

  await expect(page.locator("body")).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
  await expect(page.locator("body")).toHaveAttribute("data-caravan-state", "connected", {
    timeout: 20_000,
  });
  await expect(page.getByTestId("caravan-presence")).toContainText(displayName);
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

test.describe("Caravan Keeper governance, succession & gentle departure", () => {
  test("keeper controls, handoff acceptance, calm removal and auto-dissolution", async ({
    page,
    browser,
  }) => {
    // Two live contexts plus a fresh sign-in on each; a cold Worker can push
    // this over Playwright's default 60s cap on the mobile project.
    test.setTimeout(120_000);

    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await signIn(page, "Layla");
    await createCaravan(page, "Lantern Circle");
    const code = await inviteCode(page);

    const companionContext = await browser.newContext({
      baseURL: BASE_URL,
      viewport: { width: 390, height: 844 },
    });
    const companionPage = await companionContext.newPage();
    const companionErrors: string[] = [];
    companionPage.on("pageerror", (error) => companionErrors.push(error.message));

    try {
      await joinFromInvite(companionPage, code, "Yusuf");
      await expect(page.getByTestId("caravan-member-list")).toContainText("Yusuf", {
        timeout: 20_000,
      });

      // The Keeper sees governance controls; a non-Keeper does not.
      await page.getByTestId("caravan-invite-open").click();
      await expect(page.getByTestId("caravan-governance")).toBeVisible();
      await expect(page.getByTestId("caravan-rename-input")).toBeVisible();
      await expect(page.getByTestId("caravan-rotate-invite")).toBeVisible();
      await expect(page.getByTestId("caravan-governance-members")).toContainText("Yusuf");
      await expect(page.getByTestId("caravan-rotate-on-remove")).toBeChecked();

      await companionPage.getByTestId("caravan-invite-open").click();
      await expect(companionPage.getByTestId("caravan-sheet")).toBeVisible();
      await expect(companionPage.getByTestId("caravan-invite-link")).toBeVisible();
      await expect(companionPage.getByTestId("caravan-governance")).toBeHidden();
      await companionPage.getByTestId("caravan-sheet-close").click();

      // Rename is reflected for every member.
      await page.getByTestId("caravan-rename-input").fill("Moonlit Circle");
      await page.getByTestId("caravan-rename-submit").click();
      await expect(page.locator("body")).toHaveAttribute("data-caravan-name", "Moonlit Circle");
      await expect(page.getByTestId("caravan-invite-name")).toHaveText("Moonlit Circle");
      await expect(companionPage.locator("body")).toHaveAttribute(
        "data-caravan-name",
        "Moonlit Circle",
        { timeout: 20_000 },
      );
      await expect(companionPage.getByTestId("caravan-place-name")).toHaveText("Moonlit Circle");

      // Rotating the link immediately retires the old invite.
      const oldLink = await page.getByTestId("caravan-invite-link").inputValue();
      const oldCode = oldLink.split("/join/")[1];
      await page.getByTestId("caravan-rotate-invite").click();
      await expect
        .poll(async () => page.getByTestId("caravan-invite-link").inputValue())
        .not.toBe(oldLink);
      const rotatedLink = await page.getByTestId("caravan-invite-link").inputValue();
      expect(rotatedLink.split("/join/")[1]).not.toBe(oldCode);
      const stalePreview = await page.request.get(
        `/api/invites/${encodeURIComponent(oldCode)}`,
      );
      expect(await stalePreview.json()).toEqual({ caravanName: "Moonlit Circle", status: "expired" });

      // Revoking closes the link without minting a replacement; the drawer
      // shows the closed state until "Create new link" is tapped.
      const rotatedCode = rotatedLink.split("/join/")[1];
      await page.getByTestId("caravan-revoke-invite").click();
      await expect(page.getByTestId("caravan-invite-link")).toBeHidden();
      await expect(page.getByTestId("caravan-rotate-invite")).toHaveText("Create new link");
      const revokedPreview = await page.request.get(
        `/api/invites/${encodeURIComponent(rotatedCode)}`,
      );
      expect(await revokedPreview.json()).toEqual({ caravanName: "Moonlit Circle", status: "expired" });

      await page.getByTestId("caravan-rotate-invite").click();
      await expect(page.getByTestId("caravan-invite-link")).toBeVisible();
      const recreatedLink = await page.getByTestId("caravan-invite-link").inputValue();
      expect(recreatedLink.split("/join/")[1]).not.toBe(rotatedCode);

      // Offer the Keeper role to Yusuf; the offer is cancellable and only
      // transfers when the recipient accepts.
      await page.getByTestId("caravan-offer-keeper").click();
      await expect(companionPage.getByTestId("caravan-handoff")).toBeVisible({
        timeout: 20_000,
      });
      await expect(companionPage.getByTestId("caravan-handoff")).toContainText(
        "The Keeper role is offered to you",
      );

      await companionPage.getByTestId("caravan-handoff-accept").click();
      await expect(companionPage.getByTestId("caravan-presence")).toContainText("Yusuf · Keeper", {
        timeout: 20_000,
      });
      await expect(page.getByTestId("caravan-presence")).toContainText("Yusuf · Keeper", {
        timeout: 20_000,
      });

      // The old Keeper's already-open drawer refreshes from the live snapshot
      // and drops governance immediately, with no close/reopen stale 403 path.
      await expect(page.getByTestId("caravan-governance")).toBeHidden({ timeout: 20_000 });

      // The new Keeper sees governance; the old Keeper no longer does.
      await page.getByTestId("caravan-sheet-close").click();

      await companionPage.getByTestId("caravan-invite-open").click();
      await expect(companionPage.getByTestId("caravan-governance")).toBeVisible();
      await expect(companionPage.getByTestId("caravan-rotate-on-remove")).toBeChecked();
      await companionPage.getByTestId("caravan-remove-member").click();

      // The removed member keeps their account and lands at the Station with
      // calm, zero-guilt departure copy — never "kicked" or "banned".
      const departure = page.getByTestId("caravan-departure");
      await expect(departure).toBeVisible({ timeout: 20_000 });
      await expect(departure).toHaveText(
        "You're no longer travelling with Moonlit Circle — you can start or join another Caravan anytime",
      );
      expect(await departure.innerText()).not.toMatch(/kicked|banned/i);
      await expect(page.locator("body")).toHaveAttribute("data-mode", "station", {
        timeout: 20_000,
      });
      await expect(page.locator("body")).toHaveAttribute("data-auth-state", "signed-in");

      // The last member leaving dissolves the Caravan automatically.
      const beforeSwitch = await companionPage.request.get("/api/caravans/current");
      const beforeBody = (await beforeSwitch.json()) as {
        caravan: { caravanId: string; inviteCode: string };
      };
      const oldInvite = beforeBody.caravan.inviteCode;
      expect(beforeBody.caravan.caravanId).toMatch(/^cav_/);

      const otherKeeper = await apiSignIn("Other Keeper");
      const created = await otherKeeper.post("/api/caravans", { data: { name: "Other Circle" } });
      expect(created.status()).toBe(200);
      const other = (await created.json()) as { caravan: { inviteCode: string } };

      const switched = await companionPage.request.post(
        `/api/invites/${encodeURIComponent(other.caravan.inviteCode)}/join`,
        { data: { confirmSwitch: true } },
      );
      expect(switched.status()).toBe(200);
      expect(((await switched.json()) as { status: string }).status).toBe("joined");

      await companionPage.reload();
      await expect(companionPage.locator("body")).toHaveAttribute("data-mode", "caravan", {
        timeout: 20_000,
      });
      await expect(companionPage.locator("body")).toHaveAttribute(
        "data-caravan-name",
        "Other Circle",
      );

      const dissolvedPreview = await companionPage.request.get(
        `/api/invites/${encodeURIComponent(oldInvite)}`,
      );
      expect(await dissolvedPreview.json()).toEqual({ caravanName: null, status: "expired" });

      await otherKeeper.dispose();
      expect(companionErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await companionContext.close();
    }
  });
});
