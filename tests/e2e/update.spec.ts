import { expect, test, type Page } from "@playwright/test";

// The desktop app's update notice. The bridge the desktop window gets from Electron is replaced by a fake one.
type Win = Window & { tellUpdate: (s: unknown) => void; answers: string[] };

const open = async (page: Page, kind: "install" | "download" = "install") => {
  page.on("pageerror", (e) => {
    throw new Error("page error: " + e.message);
  });
  await page.addInitScript(() => {
    const w = window as unknown as Win & { kubiroDesktop: unknown };
    w.answers = [];
    w.kubiroDesktop = {
      onUpdate: (cb: (s: unknown) => void) => {
        w.tellUpdate = cb;
        cb(null);
        return () => undefined;
      },
      answerUpdate: (a: string) => w.answers.push(a),
    };
  });
  await page.goto("/");
  await expect(page.locator("header")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("update-chip")).toHaveCount(0);
  await page.evaluate((k) => (window as unknown as Win).tellUpdate({ kind: k, version: "9.8.7", current: "1.2.3" }), kind);
  await expect(page.getByTestId("update-chip")).toBeVisible();
};
const answers = (page: Page) => page.evaluate(() => (window as unknown as Win).answers);

for (const width of [960, 1280, 1920]) {
  test(`a new version is told by a button in the header and opens nothing by itself (${width} px)`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 720 });
    await open(page);
    await expect(page.getByTestId("update-chip")).toContainText("9.8.7");
    await expect(page.getByTestId("update-panel")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), "no sideways scrolling").toBe(false);
    // the main action stays in the window
    const main = (await page.locator("header").getByRole("button").last().boundingBox())!;
    expect(main.x + main.width).toBeLessThanOrEqual(width);
    await page.getByTestId("update-chip").click();
    await expect(page.getByTestId("update-panel")).toBeInViewport({ ratio: 1 });
    await info.attach(`update ${width}`, { body: await page.screenshot(), contentType: "image/png" });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("update-panel")).toHaveCount(0);
    await expect(page.getByTestId("update-chip")).toBeVisible();
    expect(await answers(page)).toEqual([]);
  });
}

test("each of the four choices is sent back", async ({ page }) => {
  await open(page);
  for (const a of ["now", "later", "week", "skip"]) {
    await page.getByTestId("update-chip").click();
    await page.getByTestId(`update-${a}`).click();
    await expect(page.getByTestId("update-panel")).toHaveCount(0);
  }
  expect(await answers(page)).toEqual(["now", "later", "week", "skip"]);
});

test("a build that cannot update itself offers the download page instead of a restart", async ({ page }) => {
  await open(page, "download");
  await page.getByTestId("update-chip").click();
  await expect(page.getByTestId("update-now")).toHaveText("Open the download page");
});

test("restart now waits while something is not stored yet", async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.addEventListener("beforeunload", (e) => e.preventDefault(), { once: true }));
  await page.getByTestId("update-chip").click();
  await page.getByTestId("update-now").click();
  await expect(page.getByTestId("update-panel").getByRole("alert")).toBeVisible();
  expect(await answers(page)).toEqual([]);
  await page.getByTestId("update-now").click();
  expect(await answers(page)).toEqual(["now"]);
});
