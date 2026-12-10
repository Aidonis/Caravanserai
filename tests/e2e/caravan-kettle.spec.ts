import { expect, test, type BrowserContext, type Page } from "@playwright/test";

function uniqueEmail(): string {
  return `caravan-kettle-e2e-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}@example.com`;
}

function trackErrors(page: Page, label: string, errors: string[]): void {
  page.on("pageerror", (error) => errors.push(`${label}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`${label} console: ${message.text()}`);
  });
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
  await expect(page.getByTestId("caravan-sheet")).toBeVisible();

  await page.getByTestId("caravan-create-name").fill(name);
  await page.getByTestId("caravan-create-submit").click();

  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-name", name);
}

async function inviteCode(page: Page): Promise<string> {
  await page.getByTestId("place-pill").click();
  await expect(page.getByTestId("caravan-sheet")).toBeVisible();
  await expect(page.getByTestId("caravan-invite-qr").locator("svg")).toBeVisible();
  const link = await page.getByTestId("caravan-invite-link").inputValue();
  expect(link).toMatch(/\/join\/cav_.+\./);
  const code = link.split("/join/")[1]!;
  await page.getByTestId("caravan-sheet-close").click();
  return code;
}

async function signInOnStation(page: Page, displayName: string): Promise<void> {
  await page.goto("/?bots=0");
  await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
    timeout: 20_000,
  });
  await signIn(page, displayName);
}

async function joinFromInvite(page: Page, code: string, displayName: string): Promise<void> {
  await signInOnStation(page, displayName);
  await page.goto(`/join/${code}?bots=0`);
  await expect(page.getByTestId("caravan-preview-status")).toHaveText("A spot is open");
  await page.getByTestId("caravan-preview-join").click();

  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
}

function expectNoNumericCounters(text: string): void {
  expect(text).not.toMatch(
    /\b\d+\s*(visitors?|people|online|members?|lanterns?|days?|streak|hosts?|cups?|guests?|kettles?)\b/i,
  );
  expect(text).not.toMatch(/\b\d+\s*\/\s*\d+\b/);
  expect(text).not.toMatch(/\b(?:just now|moments? ago|minutes? ago|hours? ago)\b/i);
}

async function sendTeaAndAwaitRipple(sender: Page, observer: Page): Promise<void> {
  const observerBody = observer.locator("body");
  const before = Number((await observerBody.getAttribute("data-warmth-pulses")) ?? "0");
  await sender.getByTestId("dock-pass-tea").click();
  await expect
    .poll(async () => Number((await observerBody.getAttribute("data-warmth-pulses")) ?? "0"))
    .toBeGreaterThan(before);
}

async function openLaylaPage(context: BrowserContext, errors: string[]): Promise<Page> {
  const page = await context.newPage();
  trackErrors(page, "Layla", errors);
  await page.goto("/?bots=0");
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
  await expect(body).toHaveAttribute("data-caravan-state", "connected", { timeout: 20_000 });
  return page;
}

test.describe("Caravan Welcome Kettle", () => {
  test.describe.configure({ timeout: 180_000 });

  test("Pass Tea ripples across two online Caravan tabs without warming either kettle", async ({
    page,
    browser,
  }) => {
    const errors: string[] = [];
    trackErrors(page, "Amina", errors);

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await signIn(page, "Amina");
    await createCaravan(page, "Ripple Circle");
    const code = await inviteCode(page);

    const companionContext: BrowserContext = await browser.newContext();
    const companionPage = await companionContext.newPage();
    trackErrors(companionPage, "Tariq", errors);

    try {
      await joinFromInvite(companionPage, code, "Tariq");

      const hostBody = page.locator("body");
      const companionBody = companionPage.locator("body");
      await expect(hostBody).toHaveAttribute("data-caravan-online-count", "2", {
        timeout: 20_000,
      });

      await sendTeaAndAwaitRipple(page, companionPage);

      // Both members are online, so neither kettle receives a pending entry.
      await expect(hostBody).toHaveAttribute("data-kettle-tier", "idle");
      await expect(companionBody).toHaveAttribute("data-kettle-tier", "idle");
      await expect(page.getByTestId("welcome-kettle-pill")).toBeHidden();
      await expect(companionPage.getByTestId("welcome-kettle-pill")).toBeHidden();

      // Quiet Mode holds an incoming ripple silently, then releases it calmly.
      await companionPage.getByTestId("quiet-mode").click();
      await expect(companionBody).toHaveAttribute("data-quiet-mode", "true");
      const heldPulses = Number((await companionBody.getAttribute("data-warmth-pulses")) ?? "0");
      await page.getByTestId("dock-pass-tea").click();
      await expect(companionBody).toHaveAttribute("data-quiet-buffered", "1");
      await expect(companionBody).toHaveAttribute(
        "data-warmth-pulses",
        String(heldPulses),
      );
      const heldCopy = await companionPage.locator("main").innerText();
      expect(heldCopy).not.toMatch(/missed|ignored|rejected|you were away/i);

      await companionPage.getByTestId("quiet-mode").click();
      await expect(companionBody).toHaveAttribute("data-quiet-buffered", "0");
      await expect
        .poll(async () => Number((await companionBody.getAttribute("data-warmth-pulses")) ?? "0"))
        .toBeGreaterThan(heldPulses);
      await expect(companionBody).toHaveAttribute("data-kettle-tier", "idle");

      // Reconnecting after being online during Pass Tea still finds it idle.
      await companionPage.reload();
      await expect(companionBody).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
      await expect(companionBody).toHaveAttribute("data-caravan-state", "connected", {
        timeout: 20_000,
      });
      await expect(companionBody).toHaveAttribute("data-kettle-tier", "idle");
      await expect(companionPage.getByTestId("welcome-kettle-pill")).toBeHidden();

      expectNoNumericCounters(await companionBody.innerText());
      expect(errors).toEqual([]);
    } finally {
      await companionContext.close();
    }
  });

  test("an away member returns through all three qualitative tiers, dismisses, reloads and pours", async ({
    page,
    browser,
  }) => {
    const errors: string[] = [];
    trackErrors(page, "Amina", errors);

    await page.goto("/?bots=0");
    await expect(page.locator("body")).toHaveAttribute("data-courtyard-state", "connected", {
      timeout: 20_000,
    });
    await signIn(page, "Amina");
    await createCaravan(page, "Welcome Hearth");
    const code = await inviteCode(page);

    const hostBody = page.locator("body");
    const memberContexts: BrowserContext[] = [];
    const memberPages: Page[] = [];
    let laylaContext: BrowserContext | null = null;
    let laylaPage: Page | null = null;

    const addMember = async (
      name: string,
    ): Promise<{ context: BrowserContext; page: Page }> => {
      const context = await browser.newContext();
      memberContexts.push(context);
      const memberPage = await context.newPage();
      trackErrors(memberPage, name, errors);
      await joinFromInvite(memberPage, code, name);
      memberPages.push(memberPage);
      return { context, page: memberPage };
    };

    try {
      const tariq = await addMember("Tariq");
      const yusuf = await addMember("Yusuf");
      const idris = await addMember("Idris");
      const noor = await addMember("Noor");
      const layla = await addMember("Layla");
      laylaContext = layla.context;
      laylaPage = layla.page;

      await expect(hostBody).toHaveAttribute("data-caravan-online-count", "6", {
        timeout: 20_000,
      });

      // Layla becomes away. Noor stays online as a quiet witness so each
      // hospitality gesture can be observed without echo guarding.
      await laylaPage.close();
      laylaPage = null;
      await expect(hostBody).toHaveAttribute("data-caravan-online-count", "5", {
        timeout: 20_000,
      });

      // Tier one: a single host -> Gently Warm.
      await sendTeaAndAwaitRipple(page, noor.page);
      laylaPage = await openLaylaPage(laylaContext!, errors);
      await expect(laylaPage.locator("body")).toHaveAttribute("data-kettle-tier", "gently_warm");
      const gentlyPill = laylaPage.getByTestId("welcome-kettle-pill");
      await expect(gentlyPill).toBeVisible();
      await expect(gentlyPill).toHaveText("The kettle is gently warm");
      expectNoNumericCounters(await gentlyPill.innerText());

      // The upper-middle pill opens the Pour Card and lists the host warmly.
      await gentlyPill.click();
      await expect(laylaPage.getByTestId("kettle-sheet")).toBeVisible();
      await expect(laylaPage.getByTestId("kettle-status")).toHaveText("The kettle is gently warm");
      await expect(laylaPage.getByTestId("kettle-hosts")).toHaveText("Warmth left by Amina");
      expectNoNumericCounters(await laylaPage.getByTestId("kettle-sheet").innerText());
      await laylaPage.getByTestId("kettle-sheet-close").click();
      await expect(laylaPage.getByTestId("kettle-sheet")).toBeHidden();
      await expect(gentlyPill).toBeVisible();

      await laylaPage.close();
      laylaPage = null;
      await expect(hostBody).toHaveAttribute("data-caravan-online-count", "5", {
        timeout: 20_000,
      });

      // Tier two: two unique hosts -> Steaming. The dock opens the same card.
      await sendTeaAndAwaitRipple(tariq.page, noor.page);
      laylaPage = await openLaylaPage(laylaContext!, errors);
      await expect(laylaPage.locator("body")).toHaveAttribute("data-kettle-tier", "steaming");
      const steamingPill = laylaPage.getByTestId("welcome-kettle-pill");
      await expect(steamingPill).toBeVisible();
      await expect(steamingPill).toHaveText("The kettle is steaming warmly");
      expectNoNumericCounters(await steamingPill.innerText());

      await laylaPage.getByTestId("dock-kettle").click();
      await expect(laylaPage.getByTestId("kettle-sheet")).toBeVisible();
      await expect(laylaPage.getByTestId("kettle-status")).toHaveText(
        "The kettle is steaming warmly",
      );
      await expect(laylaPage.getByTestId("kettle-hosts")).toContainText("Tariq");
      await expect(laylaPage.getByTestId("kettle-hosts")).toContainText("Amina");
      await laylaPage.getByTestId("kettle-sheet-close").click();

      await laylaPage.close();
      laylaPage = null;
      await expect(hostBody).toHaveAttribute("data-caravan-online-count", "5", {
        timeout: 20_000,
      });

      // A third unique host is still Steaming; a fourth moves to Brimming.
      await sendTeaAndAwaitRipple(page, noor.page);
      await sendTeaAndAwaitRipple(tariq.page, noor.page);
      await sendTeaAndAwaitRipple(yusuf.page, noor.page);
      await sendTeaAndAwaitRipple(idris.page, noor.page);

      laylaPage = await openLaylaPage(laylaContext!, errors);
      await expect(laylaPage.locator("body")).toHaveAttribute("data-kettle-tier", "brimming");
      const brimmingPill = laylaPage.getByTestId("welcome-kettle-pill");
      await expect(brimmingPill).toBeVisible();
      await expect(brimmingPill).toHaveText("The kettle is brimming with warmth");
      expectNoNumericCounters(await brimmingPill.innerText());

      // Hide UI hides the pill while the diegetic fixture glint still opens the
      // same Pour Card with every coalesced host listed.
      await laylaPage.getByTestId("hide-ui").click();
      await expect(brimmingPill).toBeHidden();
      const kettleGlint = laylaPage.getByTestId("kettle-glint");
      await expect(kettleGlint).toBeVisible({ timeout: 10_000 });
      await kettleGlint.click();
      await expect(laylaPage.getByTestId("kettle-sheet")).toBeVisible();
      await expect(laylaPage.getByTestId("kettle-status")).toHaveText(
        "The kettle is brimming with warmth",
      );
      const hostsCopy = await laylaPage.getByTestId("kettle-hosts").innerText();
      for (const name of ["Amina", "Tariq", "Yusuf", "Idris"]) {
        expect(hostsCopy).toContain(name);
      }
      expectNoNumericCounters(await laylaPage.getByTestId("kettle-sheet").innerText());
      await laylaPage.getByTestId("kettle-sheet-close").click();
      await laylaPage.getByTestId("show-ui").click();
      await expect(brimmingPill).toBeVisible();

      // Ignoring the card leaves the kettle warmly waiting across a reload.
      await brimmingPill.click();
      await expect(laylaPage.getByTestId("kettle-sheet")).toBeVisible();
      await laylaPage.getByTestId("kettle-sheet-close").click();
      await laylaPage.reload();
      await expect(laylaPage.locator("body")).toHaveAttribute("data-mode", "caravan", {
        timeout: 20_000,
      });
      await expect(laylaPage.locator("body")).toHaveAttribute("data-caravan-state", "connected", {
        timeout: 20_000,
      });
      await expect(laylaPage.locator("body")).toHaveAttribute("data-kettle-tier", "brimming");
      await expect(laylaPage.getByTestId("welcome-kettle-pill")).toBeVisible();
      expectNoNumericCounters(await laylaPage.locator("body").innerText());

      // Pouring clears the pill and pending state, blooms steam, and stays calm
      // across one more reload.
      await laylaPage.getByTestId("welcome-kettle-pill").click();
      await expect(laylaPage.getByTestId("kettle-sheet")).toBeVisible();
      await laylaPage.getByTestId("kettle-pour").click();
      await expect(laylaPage.getByTestId("kettle-sheet")).toBeHidden();
      const laylaBody = laylaPage.locator("body");
      await expect(laylaBody).toHaveAttribute("data-kettle-poured", "true");
      await expect(laylaBody).toHaveAttribute("data-kettle-tier", "idle");
      await expect(laylaBody).toHaveAttribute("data-kettle-blooms", "1");
      await expect(laylaPage.getByTestId("welcome-kettle-pill")).toBeHidden();

      await laylaPage.reload();
      await expect(laylaBody).toHaveAttribute("data-mode", "caravan", { timeout: 20_000 });
      await expect(laylaBody).toHaveAttribute("data-caravan-state", "connected", {
        timeout: 20_000,
      });
      await expect(laylaBody).toHaveAttribute("data-kettle-tier", "idle");
      await expect(laylaPage.getByTestId("welcome-kettle-pill")).toBeHidden();

      expect(errors).toEqual([]);
    } finally {
      if (laylaPage) await laylaPage.close().catch(() => undefined);
      for (const memberContext of memberContexts) {
        await memberContext.close();
      }
      if (laylaContext && !memberContexts.includes(laylaContext)) {
        await laylaContext.close();
      }
    }
  });
});
