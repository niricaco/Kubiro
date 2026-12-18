import { expect, test } from "@playwright/test";

// K-12: the installed web app starts and opens an IFC file without a network (service worker + precached WASM).
test("offline: after one visit the app starts and opens an IFC file with no network", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  // wait until the precache holds the IFC engine, the one big file the app needs to open a model
  await expect
    .poll(
      async () =>
        page.evaluate(async () => {
          for (const name of await caches.keys()) {
            const keys = await (await caches.open(name)).keys();
            if (keys.some((r) => /\/wasm\/web-ifc\.wasm/.test(r.url))) return true;
          }
          return false;
        }),
      { timeout: 60_000, message: "web-ifc.wasm is precached" },
    )
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: /Open Models|Load Sample Project/ }).first()).toBeVisible({ timeout: 30_000 });
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("main canvas").first()).toBeVisible();
});
