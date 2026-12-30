import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, width = 1440, address = "/") => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(address);
  await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 30_000 });
};

// with a model open the header has one more button, and the Hungarian texts are longer
for (const width of [1366, 1440, 1536, 1600]) {
  test(`the header in Hungarian at ${width} px shows whole buttons only, with a model open`, async ({ page }) => {
    await open(page, width, "/?lang=hu");
    await page.setInputFiles("input[type=file]", "tests/fixtures/two-boxes.obj");
    await expect(page.getByTestId("export-quantities")).toBeAttached({ timeout: 30_000 });
    // the commit in the version label is wider or narrower from build to build: take a wide one
    const cut = await page.evaluate(() => {
      for (const el of document.querySelectorAll("header a span")) if (!el.children.length) el.textContent = el.textContent!.replace(/· \w{7} ·/, "· ddddddd ·");
      return [...document.querySelectorAll("header *")]
        .filter((el) => /auto|hidden|scroll/.test(getComputedStyle(el).overflowX) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
        .map((el) => `${el.tagName} ${el.scrollWidth}>${el.clientWidth}`);
    });
    expect(cut).toEqual([]);
  });
}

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
