import { expect, test, type Page } from "@playwright/test";
import { cameraAtRest, openApp } from "./camera";

// Parts of a few millimetres are looked at like big ones: the first view, zooming in and measuring follow the size.

const cube = (mm: number) => {
  const s = mm / 1000;
  const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((p) => `v ${p[0] * s} ${p[1] * s} ${p[2] * s}`);
  return { name: "part.obj", mimeType: "text/plain", buffer: Buffer.from([...v, "f 1 2 3 4", "f 5 8 7 6", "f 1 5 6 2", "f 2 6 7 3", "f 3 7 8 4", "f 4 8 5 1"].join("\n")) };
};
const open = async (page: Page, mm: number) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  await openApp(page);
  await page.setInputFiles("input[type=file]", cube(mm));
  await expect(page.getByTestId("file-name")).toHaveText([/part/], { timeout: 30_000 });
  await cameraAtRest(page);
};
/** Share of the middle of the picture that shows the part (the background is dark blue, the part is light). */
const covered = async (page: Page) => {
  const c = (await page.locator("main canvas").first().boundingBox())!;
  const shot = await page.screenshot({ clip: { x: c.x + c.width * 0.25, y: c.y + c.height * 0.25, width: c.width * 0.5, height: c.height * 0.45 } });
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const g = new OffscreenCanvas(img.width, img.height).getContext("2d")!;
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, img.width, img.height);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 120) n++;
    return n / (data.length / 4);
  }, shot.toString("base64"));
};

for (const mm of [20, 5, 1]) {
  test(`a part of ${mm} mm fills the view when it opens, and can be zoomed in on without being cut open`, async ({ page }) => {
    await open(page, mm);
    expect(await covered(page), "first view").toBeGreaterThan(0.6);
    const c = (await page.locator("main canvas").first().boundingBox())!;
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    for (let i = 0; i < 8; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(80);
    }
    await cameraAtRest(page);
    expect(await covered(page), "zoomed in").toBeGreaterThan(0.97);
  });
}

test("a length on a 1 mm part can be measured and is written in fractions of a millimetre", async ({ page }) => {
  await open(page, 1);
  await page.keyboard.press("m");
  const c = (await page.locator("main canvas").first().boundingBox())!;
  const x = c.x + c.width / 2; // the upright edge in the middle
  const points: number[][] = [];
  for (const share of [0.45, 0.7]) {
    const y = c.y + c.height * share;
    const hit = await page.evaluate((a) => (window as unknown as { kubiro: { run: (n: string, a: object) => Promise<{ point: number[] }> } }).kubiro.run("kubiro.pick", a), { x, y, snap: true });
    points.push(hit.point);
    await page.mouse.move(x, y);
    await page.waitForTimeout(200);
    await page.mouse.click(x, y);
    await page.waitForTimeout(200);
  }
  const mm = Math.hypot(...points[0].map((v, i) => v - points[1][i])) * 1000;
  expect(mm).toBeGreaterThan(0.2);
  await page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ }).click();
  await expect(page.getByRole("complementary").getByText(`${mm.toFixed(2)} mm`).first()).toBeVisible();
});
