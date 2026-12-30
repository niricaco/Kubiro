import { expect, test, type Page } from "@playwright/test";
import { cameraAtRest, openApp } from "./camera";

// "Undo" after a file was removed from the list.

const run = <T,>(page: Page, name: string, args: object = {}) =>
  page.evaluate(([n, a]) => (window as unknown as { kubiro: { run: (n: string, a: object) => Promise<unknown> } }).kubiro.run(n as string, a as object), [name, args] as const) as Promise<T>;
const names = (page: Page) => page.getByTestId("file-name");
const clashCount = async (page: Page) => (await run<{ clashes: unknown[] }>(page, "kubiro.clashes")).clashes.length;
const cube = (name: string, x: number) => {
  const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((p) => `v ${p[0] + x} ${p[1]} ${p[2]}`);
  return { name, mimeType: "text/plain", buffer: Buffer.from([...v, "f 1 2 3 4", "f 5 8 7 6", "f 1 5 6 2", "f 2 6 7 3", "f 3 7 8 4", "f 4 8 5 1"].join("\n")) };
};

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.addInitScript(() => localStorage.setItem("kubiro_keep_models", "1"));
  await openApp(page);
});

test("undo puts a removed file back in its place, hidden as it was, with its clashes, and it is saved again", async ({ page }) => {
  await page.setInputFiles("input[type=file]", [cube("wall.obj", 0), cube("column.obj", 0.5), cube("far.obj", 5)]);
  await expect(names(page)).toHaveText([/wall/, /column/, /far/], { timeout: 30_000 });
  const panel = page.getByRole("complementary");
  await panel.getByRole("button", { name: /^Clash/ }).click();
  // with several files open the panel proposes one file against another: check all of them against each other
  for (const i of [0, 1]) await panel.locator('select:has(option[value="all"])').nth(i).selectOption("all");
  await page.getByRole("button", { name: /Run clash detection/i }).first().click();
  await expect.poll(() => clashCount(page), { timeout: 30_000 }).toBeGreaterThan(0);
  const clashes = await clashCount(page);
  const before = await run<{ id: string; visible: boolean }[]>(page, "kubiro.models");
  await run(page, "kubiro.setVisible", { modelId: before[0].id, visible: false });

  await panel.getByRole("button", { name: /^Files/ }).first().click();
  await page.getByTitle("Remove model").first().click();
  await expect(names(page)).toHaveText([/column/, /far/]);
  expect(await clashCount(page)).toBe(0);
  await page.getByTestId("model-undo-remove").click();
  await expect(names(page)).toHaveText([/wall/, /column/, /far/]);
  await expect(page.getByTestId("model-removed-bar")).toHaveCount(0);
  expect(await clashCount(page)).toBe(clashes);
  const after = await run<{ id: string; visible: boolean }[]>(page, "kubiro.models");
  expect(after.map((m) => [m.id, m.visible])).toEqual(before.map((m, i) => [m.id, i > 0]));

  await page.waitForTimeout(1000);
  await page.reload();
  await expect(names(page)).toHaveText([/wall/, /column/, /far/], { timeout: 30_000 });
});

test("undo brings back the only file: it is drawn, can be picked, and is there after a reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(names(page)).toHaveText([/red-box/], { timeout: 30_000 });
  await cameraAtRest(page);
  const middle = async () => {
    const b = (await page.locator("main canvas").first().boundingBox())!;
    return run<{ modelName?: string } | null>(page, "kubiro.pick", { x: b.x + b.width / 2, y: b.y + b.height / 2, snap: false });
  };
  expect(await middle()).not.toBeNull();
  await page.getByTitle("Remove model").click();
  await expect(names(page)).toHaveCount(0);
  await expect.poll(middle).toBeNull();
  await page.waitForTimeout(500); // several frames are drawn without it
  await page.getByTestId("model-undo-remove").click();
  await expect(names(page)).toHaveText([/red-box/]);
  await expect.poll(middle).not.toBeNull();
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(names(page)).toHaveText([/red-box/], { timeout: 30_000 });
  expect(errors).toEqual([]);
});

test("a removed file is gone from the browser at once, and the offer ends when it is closed or another file is opened", async ({ page }) => {
  await page.setInputFiles("input[type=file]", [cube("a.obj", 0), cube("b.obj", 3)]);
  await expect(names(page)).toHaveCount(2, { timeout: 30_000 });
  await page.waitForTimeout(1000);
  await page.getByTitle("Remove model").first().click();
  await page.getByTestId("model-undo-close").click();
  await expect(page.getByTestId("model-removed-bar")).toHaveCount(0);
  await page.setInputFiles("input[type=file]", cube("c.obj", 6));
  await expect(names(page)).toHaveText([/b\.obj/, /c\.obj/], { timeout: 30_000 });
  await page.waitForTimeout(1000);
  await page.getByTitle("Remove model").first().click();
  await expect(page.getByTestId("model-removed-bar")).toBeVisible();
  await page.setInputFiles("input[type=file]", cube("d.obj", 9));
  await expect(page.getByTestId("model-removed-bar")).toHaveCount(0);
  await expect(names(page)).toHaveText([/c\.obj/, /d\.obj/], { timeout: 30_000 });
  await page.waitForTimeout(1000);
  await page.getByTitle("Remove model").first().click();
  await expect(page.getByTestId("model-removed-bar")).toBeVisible();
  await page.waitForTimeout(300);
  await page.reload(); // while the undo was still on offer
  await expect(names(page)).toHaveText([/d\.obj/], { timeout: 30_000 });
});

test("one undo brings back everything one click removed: all files, all pages of a PDF, also on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.setInputFiles("input[type=file]", [cube("a.obj", 0), cube("b.obj", 3), cube("c.obj", 6)]);
  const models = () => run<{ id: string }[]>(page, "kubiro.models").then((l) => l.map((m) => m.id));
  // by name: the sample project shown until the files are open can have as many models
  const files = () => run<{ fileName: string }[]>(page, "kubiro.models").then((l) => l.map((m) => m.fileName));
  await expect.poll(files, { timeout: 30_000 }).toEqual(["a.obj", "b.obj", "c.obj"]);
  const before = await models();
  if (!(await page.getByTestId("remove-all").isVisible())) await page.getByTestId("sidebar-reopen").click();
  await page.getByTestId("remove-all").click();
  await page.getByTestId("remove-all").click();
  await expect.poll(models).toEqual([]);
  await page.getByTestId("model-undo-remove").click(); // a real click: the panel, which fills a phone, must not cover it
  await expect.poll(models).toEqual(before);

  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/spec.pdf");
  await page.getByRole("button", { name: "Open as drawing" }).click();
  await expect(page.getByTestId("pdf-group")).toHaveCount(1, { timeout: 30_000 });
  const withPdf = await models();
  await page.getByTestId("pdf-group-remove").click();
  await expect(page.getByTestId("pdf-group")).toHaveCount(0);
  await page.getByTestId("model-undo-remove").click();
  await expect(page.getByTestId("pdf-group").getByText(/2 pages/)).toBeVisible();
  expect(await models()).toEqual(withPdf);
});

test("when the file cannot be saved again, the undo still opens it and says so", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(names(page)).toHaveText([/red-box/], { timeout: 30_000 });
  await page.waitForTimeout(1000);
  await page.getByTitle("Remove model").click();
  await expect(names(page)).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await page.getByTestId("model-undo-remove").click();
  await expect(names(page)).toHaveText([/red-box/]);
  await expect(page.getByTestId("info-toast")).toContainText("could not be saved");
});
