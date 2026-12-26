import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./camera";

// Comparison of two drawing versions: lined up from the pictures, red = removed, blue = new, grey = unchanged.

const openBoth = async (page: Page, a: string, b: string) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openApp(page);
  await page.setInputFiles("input[type=file]", [`tests/fixtures/${a}`, `tests/fixtures/${b}`]);
  await expect(page.getByText(b).first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(a).first()).toBeVisible();
};

const compare = async (page: Page) => {
  await page.getByTestId("compare-open").click();
  await page.getByTestId("compare-run").click();
};

/** The colours of the result picture, counted. */
const colours = (page: Page) =>
  page.getByTestId("compare-picture").evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let red = 0, blue = 0, grey = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 190 && d[i + 1] < 70 && d[i + 2] < 70) red++;
      else if (d[i] < 70 && d[i + 2] > 190) blue++;
      else if (Math.abs(d[i] - 185) < 6 && Math.abs(d[i + 1] - 185) < 6 && Math.abs(d[i + 2] - 185) < 6) grey++;
    }
    return { red, blue, grey };
  });

test("two drawing versions are lined up from their pictures: removed red, new blue, the rest grey, and changed texts listed", async ({ page }) => {
  await openBoth(page, "revision-a.dxf", "revision-b.dxf");
  await expect(page.getByTestId("compare-open")).toBeVisible();
  await compare(page);
  await expect(page.getByTestId("compare-result")).toBeVisible({ timeout: 60_000 });
  const c = await colours(page);
  // one wall gone, two walls new: both colours are there, and most of the plan matches although B is drawn off to the side
  expect(c.red).toBeGreaterThan(200);
  expect(c.blue).toBeGreaterThan(c.red);
  expect(c.grey).toBeGreaterThan(c.red + c.blue);
  const percent = Number((await page.getByTestId("compare-summary").innerText()).match(/([\d.]+) %/)![1]);
  expect(percent).toBeGreaterThan(2);
  expect(percent).toBeLessThan(40);
  const texts = await page.getByTestId("compare-texts").innerText();
  expect(texts).toContain("DN50 → DN65");
  expect(texts).toContain("Rev A → Rev B");
  expect(texts).not.toContain("ROOM 101");
});

test("a PDF page and its revision compare the same way", async ({ page }) => {
  await openBoth(page, "plan.pdf", "plan-rev.pdf");
  await compare(page);
  await expect(page.getByTestId("compare-result")).toBeVisible({ timeout: 60_000 });
  const c = await colours(page);
  expect(c.red + c.blue).toBeGreaterThan(100);
  expect(c.grey).toBeGreaterThan(200);
  await expect(page.getByTestId("compare-texts")).toContainText("ROOM 101 → ROOM 102");
});

test("two files that are not versions of one drawing say so and show nothing", async ({ page }) => {
  await openBoth(page, "revision-a.dxf", "plan.pdf");
  await compare(page);
  await expect(page.getByTestId("compare-message")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("compare-result")).toHaveCount(0);
});

test("the comparison is offered only with two files open", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await openApp(page);
  await page.setInputFiles("input[type=file]", "tests/fixtures/revision-a.dxf");
  await expect(page.getByText("revision-a.dxf").first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId("compare-open")).toHaveCount(0);
});

test("a comparison leaves the view, the models and the scene as they were", async ({ page }) => {
  await openBoth(page, "revision-a.dxf", "revision-b.dxf");
  await page.waitForTimeout(1500);
  const cam = () => page.evaluate(async () => JSON.stringify(await (window as any).kubiro.run("kubiro.camera")));
  const before = await cam();
  await compare(page);
  await expect(page.getByTestId("compare-result")).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("compare-dialog")).toHaveCount(0);
  expect(await cam()).toBe(before);
  const models = await page.evaluate(async () => ((await (window as any).kubiro.run("kubiro.models")) as { visible?: boolean }[]).length);
  expect(models).toBe(2);
  // both drawings are still drawn: the canvas has something in it after the comparison
  const drawn = await page.locator("main canvas").first().evaluate((c: HTMLCanvasElement) => c.dataset.drawCalls);
  expect(Number(drawn)).toBeGreaterThan(0);
});
