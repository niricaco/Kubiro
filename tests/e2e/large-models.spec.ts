import { expect, test, type Page } from "@playwright/test";
import { afterFraming, openApp } from "./camera";

// Work that grows with the element count must not be repeated for actions that touch one or two elements.
// The canvas counts the two expensive passes: `edgeBuilds` (all edge lines are rebuilt) and `fullSyncs`
// (visibility and colour of every element is written again).
const counter = (page: Page, name: "edgeBuilds" | "fullSyncs") =>
  page.locator("main canvas").first().evaluate((c, n) => Number((c as HTMLCanvasElement).dataset[n] ?? 0), name);

const settled = async (page: Page, name: "edgeBuilds" | "fullSyncs") => {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await counter(page, name);
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [400], timeout: 30_000 })
    .toBe(true);
  return last;
};

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw new Error("page error: " + e.message);
  });
  await openApp(page);
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/assembly.step");
  await expect(page.getByText("assembly.step").first()).toBeVisible({ timeout: 30_000 });
  await afterFraming(page);
});

test("search hits are highlighted without rebuilding the edge lines; isolating them rebuilds", async ({ page }) => {
  await page.getByRole("complementary").getByRole("button", { name: /^Search/ }).click();
  const before = await settled(page, "edgeBuilds");
  expect(before, "the edges were built once for the new model").toBeGreaterThan(0);
  await page.getByTestId("search-input").fill("post");
  await expect(page.getByTestId("search-count")).toContainText("2 matching");
  await page.getByTestId("search-input").fill("rail");
  await expect(page.getByTestId("search-result").first()).toBeVisible();
  expect(await settled(page, "edgeBuilds"), "edge builds after two searches").toBe(before);
  // isolating the hits does change what has edges
  await page.getByTestId("search-isolate").check();
  await expect.poll(() => counter(page, "edgeBuilds")).toBeGreaterThan(before);
});

test("selecting an element does not rewrite the colour and visibility of every element", async ({ page }) => {
  await page.getByRole("complementary").getByRole("button", { name: /^Search/ }).click();
  await page.getByTestId("search-input").fill("post");
  await expect(page.getByTestId("search-result")).toHaveCount(2);
  const before = await settled(page, "fullSyncs");
  expect(before, "full passes so far").toBeGreaterThan(0);
  await page.getByTestId("search-result").first().click();
  await expect(page.getByTestId("properties-panel")).toBeVisible();
  await page.getByTestId("search-result").nth(1).click();
  await expect(page.getByTestId("properties-panel")).toBeVisible();
  expect(await settled(page, "fullSyncs"), "full passes after two selections").toBe(before);
});

test("x-ray draws every batch once per frame, like the normal view", async ({ page }) => {
  // counts the model's draw calls of each frame (a batch is one multi-draw call)
  await page.evaluate(() => {
    const w = window as unknown as { __draws: number[] };
    w.__draws = [];
    let now = 0;
    let scheduled = false;
    const gl = (document.querySelector("main canvas") as HTMLCanvasElement).getContext("webgl2")!;
    const ext = gl.getExtension("WEBGL_multi_draw") as unknown as Record<string, (...a: unknown[]) => void>;
    for (const name of ["multiDrawElementsWEBGL", "multiDrawArraysWEBGL"]) {
      const original = ext[name];
      ext[name] = function (this: unknown, ...a: unknown[]) {
        now++;
        if (!scheduled) {
          scheduled = true;
          queueMicrotask(() => {
            w.__draws.push(now);
            now = 0;
            scheduled = false;
          });
        }
        return original.apply(this, a);
      };
    }
  });
  const drawsOfNextFrame = async (act: () => Promise<void>) => {
    await page.evaluate(() => void ((window as unknown as { __draws: number[] }).__draws = []));
    await act();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __draws: number[] }).__draws.length)).toBeGreaterThan(0);
    return page.evaluate(() => (window as unknown as { __draws: number[] }).__draws.at(-1)!);
  };
  const xray = page.getByRole("button", { name: "X-Ray", exact: true });
  const inXray = await drawsOfNextFrame(() => xray.click());
  const normal = await drawsOfNextFrame(() => xray.click());
  expect(normal, "the model is drawn").toBeGreaterThan(0);
  expect(inXray, "draw calls in x-ray").toBe(normal);
});
