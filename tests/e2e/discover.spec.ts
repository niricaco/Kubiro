import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, width = 1440) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/");
  await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 30_000 });
};

test.describe("in a Hungarian browser", () => {
  test.use({ locale: "hu-HU" });

  test("the app starts in Hungarian, and a language picked in the app stays", async ({ page }) => {
    await open(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "hu");
    await page.locator("header").getByRole("button", { name: "EN", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.reload();
    await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });

  // with a model open the header has one more button, and the Hungarian texts are longer
  for (const width of [1366, 1440, 1536, 1600]) {
    test(`the header at ${width} px shows whole buttons only, with a model open`, async ({ page }) => {
      await open(page, width);
      await page.setInputFiles("input[type=file]", "tests/fixtures/two-boxes.obj");
      await expect(page.getByTestId("export-quantities")).toBeAttached({ timeout: 30_000 });
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll("header *")]
          .filter((el) => /auto|hidden|scroll/.test(getComputedStyle(el).overflowX) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
          .map((el) => `${el.tagName} ${el.scrollWidth}>${el.clientWidth}`),
      );
      expect(cut).toEqual([]);
    });
  }
});

test("the Modules window says what is in development; own links are behind Advanced and still work", async ({ page }) => {
  await open(page);
  await page.getByTestId("nav-modules").click();
  const dialog = page.getByTestId("modules-dialog");
  await expect(dialog.getByText("In development", { exact: true })).toHaveCount(4);
  const field = dialog.getByRole("textbox", { name: /cloud/ });
  await expect(field).toBeHidden();
  await dialog.getByTestId("modules-advanced").locator("summary").click();
  await field.fill("https://example.com/");
  await field.press("Enter");
  await expect(dialog.getByTestId("module-open-cloud")).toHaveAttribute("href", "https://example.com/");
  await expect(dialog.getByText("In development", { exact: true })).toHaveCount(3);
});
