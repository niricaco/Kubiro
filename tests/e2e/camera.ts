import { expect, type Page } from "@playwright/test";

// It waits for the camera to come to rest (not for a fixed time): on a loaded machine the load, the fit and the frames
// take longer, and a click aimed at a pixel must land after the picture has settled.
export const cameraAtRest = async (page: Page) => {
  const read = () => page.locator("main canvas").first().evaluate((c) => [c.dataset.camPos, c.dataset.camTarget].join("|"));
  // a frame can stall for a moment on a busy machine, so one equal pair is not rest: three in a row are
  await expect
    .poll(async () => {
      const a = await read();
      await page.waitForTimeout(450);
      const b = await read();
      await page.waitForTimeout(450);
      return a === b && b === (await read());
    }, { timeout: 40_000 })
    .toBe(true);
  // and a frame has really been drawn since
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
};
// A freshly loaded model is framed by the app a moment after it is listed (later on a busy machine). What a test
// aims at must be looked at after that: first wait for the framing to start, then for the camera to be at rest.
export const afterFraming = async (page: Page) => {
  const read = () => page.locator("main canvas").first().evaluate((c) => [c.dataset.camPos, c.dataset.camTarget].join("|"));
  const first = await read();
  await expect.poll(async () => (await read()) !== first, { timeout: 15_000 }).toBe(true).catch(() => undefined);
  await cameraAtRest(page);
};

/** The app's first start can take well over 5 s on a busy CI runner (WASM, service worker, other workers): after every navigation wait once, with a start-up allowance, for the header; the checks after it keep their short timeouts. */
export const openApp = async (page: Page, url = "/") => {
  await page.goto(url);
  await expect(page.locator("header")).toBeVisible({ timeout: 40_000 });
};
export const reloadApp = async (page: Page) => {
  await page.reload();
  await expect(page.locator("header")).toBeVisible({ timeout: 40_000 });
};
