import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./camera";

// Leaving full screen soon after it was switched on. The browser's part is played by the test: a headless browser has no
// Esc of its own that ends full screen.

/** Full screen that starts `enterMs` after it was asked for; `window.__userLeaves()` is the user's Esc in the browser. */
const fakeFullscreen = (page: Page, enterMs: number) =>
  page.addInitScript((ms) => {
    let el: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => el });
    const set = (to: Element | null) => {
      el = to;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    Element.prototype.requestFullscreen = function () {
      return new Promise((done) => setTimeout(() => { set(this); done(); }, ms));
    };
    document.exitFullscreen = () => (el ? new Promise((done) => setTimeout(() => { set(null); done(); }, 50)) : Promise.reject(new TypeError("not in full screen")));
    (window as unknown as { __userLeaves: () => void }).__userLeaves = () => set(null);
  }, enterMs);

const inFullscreen = (page: Page) => page.evaluate(() => !!document.fullscreenElement);

test("Esc right after full screen started brings the header and the panel back", async ({ page }) => {
  await fakeFullscreen(page, 20);
  await openApp(page);
  await page.getByTestId("zen-toggle").click();
  // the moment it has started, the user presses Esc, which the browser itself handles
  await page.evaluate(async () => {
    while (!document.fullscreenElement) await new Promise((r) => setTimeout(r, 5));
    (window as unknown as { __userLeaves: () => void }).__userLeaves();
  });
  await expect(page.locator("header")).toHaveCount(1);
  await expect(page.getByTestId("zen-exit")).toHaveCount(0);
});

test("Esc that reaches the page while full screen is on ends both", async ({ page }) => {
  await fakeFullscreen(page, 20);
  await openApp(page);
  await page.getByTestId("zen-toggle").click();
  await expect.poll(() => inFullscreen(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("header")).toHaveCount(1);
  await expect.poll(() => inFullscreen(page)).toBe(false);
});

test("switched off before the browser got there: full screen does not stay on", async ({ page }) => {
  await fakeFullscreen(page, 500);
  await openApp(page);
  await page.keyboard.press("Shift+F");
  await expect(page.locator("header")).toHaveCount(0);
  await page.keyboard.press("Shift+F");
  await expect(page.locator("header")).toHaveCount(1);
  await page.waitForTimeout(800); // the first request has been answered by now
  await expect.poll(() => inFullscreen(page)).toBe(false);
  await expect(page.locator("header")).toHaveCount(1);
});
