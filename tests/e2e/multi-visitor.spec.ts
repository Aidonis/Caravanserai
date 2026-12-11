import { expect, test } from "@playwright/test";

const MOBILE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
};

test.describe("multi-visitor Courtyard presence", () => {
  test("two live visitors share one Courtyard and see each other join and leave", async ({ browser }) => {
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

      const connectionA = await bodyA.getAttribute("data-connection-id");
      const connectionB = await bodyB.getAttribute("data-connection-id");
      expect(connectionA).toBeTruthy();
      expect(connectionB).toBeTruthy();
      expect(connectionA).not.toBe(connectionB);

      // Both visitors land in the same Courtyard and, fill-first, in different seats.
      await expect(bodyA).toHaveAttribute("data-courtyard-id", (await bodyB.getAttribute("data-courtyard-id"))!);
      expect(`${await bodyA.getAttribute("data-majlis-index")}:${await bodyA.getAttribute("data-seat-index")}`).not.toBe(
        `${await bodyB.getAttribute("data-majlis-index")}:${await bodyB.getAttribute("data-seat-index")}`,
      );

      // Each live snapshot carries the other visitor's anonymous presence id.
      await expect
        .poll(async () => ((await bodyA.getAttribute("data-presence-ids")) ?? "").split(" ").includes(connectionB!))
        .toBe(true);
      await expect
        .poll(async () => ((await bodyB.getAttribute("data-presence-ids")) ?? "").split(" ").includes(connectionA!))
        .toBe(true);

      // Presence is nameless: no display name, user id or email reaches the page.
      const presence = await bodyA.getAttribute("data-presence-ids");
      expect(presence ?? "").not.toMatch(/@|displayName|userId/i);

      // When one visitor leaves, the other's live snapshot drops them.
      await contextA.close();
      await expect
        .poll(async () => ((await bodyB.getAttribute("data-presence-ids")) ?? "").split(" ").includes(connectionA!))
        .toBe(false);

      expect(pageErrors).toEqual([]);
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });
});
