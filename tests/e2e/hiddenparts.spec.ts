import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./camera";

// links.FCStd holds nine objects; "Hidden helper", one of its two boxes, is hidden in FreeCAD.
const FILE = "tests/fixtures/links.FCStd";

const tab = (page: Page, name: RegExp) => page.getByRole("complementary").getByRole("button", { name }).first().click();
const load = async (page: Page) => {
  await page.setInputFiles("input[type=file]", FILE);
  await expect(page.getByTestId("file-name")).toHaveText([/links/], { timeout: 30_000 });
};
const helper = (page: Page) => page.getByTestId("tree-element").filter({ hasText: "Hidden helper" });
const openTree = async (page: Page) => {
  await tab(page, /^Tree/);
  if ((await helper(page).count()) > 0) return;
  await page.getByTestId("tree-model").click();
  await page.getByTestId("tree-level").click();
  for (const category of await page.getByTestId("tree-category").all()) await category.click();
  await expect(helper(page)).toHaveCount(1);
};
/** The counts of the layer row and of the level row the hidden box belongs to. */
const counts = async (page: Page, boxes: number, level: number) => {
  await tab(page, /^Layers \d/);
  await expect(page.locator('[data-nav^="type:"]').filter({ hasText: "Box" })).toHaveText(new RegExp(`Box\\D*${boxes}\\D*$`));
  await expect(page.locator('[data-nav^="storey:"]')).toHaveCount(1);
  await expect(page.locator('[data-nav^="storey:"]')).toHaveText(new RegExp(`\\D${level}\\D*$`));
};
const FILE_STATE: [boxes: number, level: number] = [1, 8];
const ALL_ON: [boxes: number, level: number] = [2, 9];

test("an object hidden in its file starts hidden, counts once it is switched on, and Show all goes back to the file", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await openApp(page);
  await load(page);
  await expect(page.getByTestId("box-select-bar")).toHaveCount(0); // what the file hides is not something the user hid
  await counts(page, ...FILE_STATE);

  await openTree(page);
  await helper(page).getByRole("button").click();
  await counts(page, ...ALL_ON);

  // another object hidden by hand: Show all brings back what the file shows, and only that
  await openTree(page);
  await page.getByTestId("tree-element").filter({ hasText: "Plain copy" }).getByRole("button").click();
  await page.getByTestId("box-show-all").click();
  await expect(page.getByTestId("box-select-bar")).toHaveCount(0);
  await counts(page, ...FILE_STATE);
});

test("saved views and issues bring back whether the hidden object was on", async ({ page, browser }, testInfo) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await openApp(page);
  await load(page);
  const issue = async (title: string) => {
    await tab(page, /^Issues/);
    await page.getByTestId("issue-new").click();
    await page.getByLabel("Title").fill(title);
    await page.getByTestId("issue-create-submit").click();
    await expect(page.getByTestId("issue-item").filter({ hasText: title })).toHaveCount(1);
  };
  const view = async (name: string) => {
    await tab(page, /^Views/);
    await page.getByPlaceholder("Viewpoint name").fill(name);
    await page.getByRole("button", { name: "Save current view", exact: true }).click();
  };
  await view("As in the file");
  await issue("As in the file");
  await openTree(page);
  await helper(page).getByRole("button").click();
  await view("Helper on");
  await openTree(page);
  await helper(page).click();
  await expect(page.getByText("Bounding Box").first()).toBeVisible();
  await issue("Helper on"); // an issue about it

  await tab(page, /^Views/);
  await page.getByRole("button", { name: "As in the file", exact: true }).click();
  await counts(page, ...FILE_STATE);
  await tab(page, /^Views/);
  await page.getByRole("button", { name: "Helper on", exact: true }).click();
  await counts(page, ...ALL_ON);

  await tab(page, /^Issues/);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("bcf-export").click()]);
  const bcf = testInfo.outputPath("issues.bcfzip");
  await download.saveAs(bcf);

  // the same issues for someone else, who gets the BCF file
  const context = await browser.newContext({ viewport: { width: 1400, height: 800 } });
  const other = await context.newPage();
  await openApp(other);
  await load(other);
  await tab(other, /^Issues/);
  await other.getByTestId("bcf-file-input").setInputFiles(bcf);
  await other.getByTestId("issue-item").getByRole("button", { name: "Helper on" }).click();
  await counts(other, ...ALL_ON);
  await tab(other, /^Issues/);
  await other.getByTestId("issue-item").getByRole("button", { name: "As in the file" }).click();
  await counts(other, ...FILE_STATE);
  await context.close();
});

for (const on of [false, true]) {
  test(`a view link opens with the hidden object ${on ? "on" : "as in the file"}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 800 } });
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "clipboard", {
        configurable: true,
        get: () => ({ writeText: async (t: string) => { (window as unknown as { __copied: string }).__copied = t; } }),
      });
    });
    const page = await context.newPage();
    await openApp(page);
    await load(page);
    if (on) {
      await openTree(page);
      await helper(page).getByRole("button").click();
    }
    await tab(page, /^Views/);
    await page.getByTestId("view-link-copy").click();
    await expect(page.getByTestId("info-toast")).toContainText("View link copied");
    const link = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? "");

    const other = await context.newPage();
    await openApp(other, link);
    await expect(other.getByTestId("info-toast")).toContainText(/Load the same files|Shared view applied/, { timeout: 30_000 });
    if ((await other.getByTestId("file-name").count()) === 0) await load(other);
    await expect(other.getByTestId("info-toast")).toContainText("Shared view applied", { timeout: 20_000 });
    await counts(other, ...(on ? ALL_ON : FILE_STATE));
    await context.close();
  });
}
