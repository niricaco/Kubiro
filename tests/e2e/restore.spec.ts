import { expect, test } from "@playwright/test";
import { cameraAtRest } from "./camera";

// Opening files while the ones of the last visit are still coming back.

test.use({ serviceWorkers: "block" }); // the engine file is held back below; a service worker would answer from its cache

test("a file opened while the last session is still being restored joins it, and the view shows both", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("kubiro_keep_models", "1"));
  await page.goto("/");
  const names = page.getByTestId("file-name");
  const camera = () => page.locator("main canvas").first().evaluate((c) => ({ dist: Number(c.dataset.camDist), pos: c.dataset.camPos }));
  await page.setInputFiles("input[type=file]", "tests/fixtures/coloured-parts.FCStd");
  await expect(names).toHaveText([/coloure.*FCStd/], { timeout: 30_000 });
  await cameraAtRest(page);
  await page.waitForTimeout(1000); // the working state is saved half a second after the last change
  const before = await camera();

  // the FreeCAD file needs the solids engine: its download takes 3 s this time, so the restore is surely still running
  let asked = false;
  await page.route(/occt-import-js.*\.wasm/, async (route) => {
    asked = true;
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue();
  });
  await page.reload();
  await expect.poll(() => asked, { timeout: 30_000 }).toBe(true);
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(names).toHaveText([/coloure.*FCStd/, /storeys\.ifc/], { timeout: 30_000 });
  // the storeys are far larger than the parts: the camera of the last visit would stand inside them
  await expect.poll(async () => (await camera()).dist, { timeout: 15_000 }).toBeGreaterThan(before.dist * 1.5);
});
