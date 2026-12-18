import { expect, test, type Page } from "@playwright/test";

// Render smoke tests, one small public sample per format family. They fail when a format stops loading or the
// viewport comes out blank, which the finer tests in app.spec.ts would only notice indirectly.
// Fixtures are synthetic samples from tests/fixtures; never use client files here.

const errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on("pageerror", (e) => errors.push("page error: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|favicon|fonts\.g/i.test(m.text())) errors.push("console: " + m.text());
  });
  await page.addInitScript(() => {
    try {
      localStorage.setItem("kubiro_keep_models", "1");
    } catch {
      // ignore
    }
  });
  await page.goto("/");
});

/** Number of clearly different colours in the viewport picture (a blank or single-colour canvas gives 1-3). */
async function distinctColours(page: Page, sel = "main canvas"): Promise<number> {
  const shot = await page.locator(sel).first().screenshot();
  const b64 = shot.toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = "data:image/png;base64," + data;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = Math.min(img.width, 400);
    c.height = Math.min(img.height, 300);
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < px.length; i += 4) seen.add(((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4));
    return seen.size;
  }, b64);
}

const FAMILIES: [string, string][] = [
  ["IFC", "storeys.ifc"],
  ["IFC (georeferenced)", "geo.ifc"],
  ["DXF drawing", "annotated.dxf"],
  ["PDF plan", "plan.pdf"],
  ["glTF", "red-box.glb"],
  ["STEP", "box.step"],
  ["point cloud", "room.las"],
  ["mesh (OBJ)", "two-boxes.obj"],
];

for (const [family, fixture] of FAMILIES) {
  test(`smoke: ${family} (${fixture}) loads, draws something and raises no errors`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.setInputFiles("input[type=file]", `tests/fixtures/${fixture}`);
    await expect(page.getByText(fixture).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(2500);
    expect(await distinctColours(page), "the viewport must not be blank").toBeGreaterThan(4);
    // the file card shows the model and the Layers tab has content
    await expect(page.getByRole("complementary").getByRole("button", { name: /^Layers [1-9]/ })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("smoke: the Modules dialog opens, lists the modules and closes", async ({ page }) => {
  await page.getByTestId("nav-modules").click();
  const dlg = page.getByTestId("modules-dialog");
  await expect(dlg).toBeVisible();
  await expect(dlg.locator("p, div").filter({ hasText: /Cloud/ }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  if (await dlg.isVisible()) await dlg.getByRole("button").first().click();
  await expect(dlg).toBeHidden();
  expect(errors).toEqual([]);
});

test("smoke: narrow window keeps the header usable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/");
  await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 30_000 });
  const m = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, win: window.innerWidth }));
  expect(m.page).toBeLessThanOrEqual(m.win + 1);
  expect(errors).toEqual([]);
});

test("smoke: split screen shows Top (2 views), then Top/Front/Side + 3D (4 views), each drawing the model, then back to one", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await expect(page.getByTestId("split-top")).toHaveCount(0);
  await page.getByTestId("split-toggle").click();
  await expect(page.getByTestId("split-top")).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await distinctColours(page, '[data-split-view="top"]'), "Top view must not be blank").toBeGreaterThan(4);
  await page.getByTestId("split-toggle").click();
  for (const k of ["top", "front", "side"]) {
    await expect(page.getByTestId("split-" + k)).toBeVisible();
    await page.waitForTimeout(500);
    expect(await distinctColours(page, `[data-split-view="${k}"]`), k + " view must not be blank").toBeGreaterThan(4);
  }
  expect(await distinctColours(page), "the main 3D view still draws").toBeGreaterThan(4);
  // the layout is remembered over a reload
  await page.reload();
  await expect(page.getByTestId("split-side")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("split-toggle").click();
  await expect(page.getByTestId("split-top")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("split screen: a click in the Top and Side views selects, the dividers resize the views, the side views get a grid", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.getByTestId("split-toggle").click();
  await page.getByTestId("split-toggle").click();
  await expect(page.getByTestId("split-side")).toBeVisible();
  await page.waitForTimeout(1200);
  for (const k of ["top", "side"]) {
    const box = await page.locator(`[data-split-view="${k}"]`).boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await expect(page.getByText("RedBox").first(), `click in the ${k} view selects`).toBeVisible({ timeout: 5_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByText("RedBox")).toHaveCount(0);
  }
  // draggable dividers
  const topBefore = await page.locator('[data-split-view="top"]').boundingBox();
  const div = await page.getByTestId("split-divider-x").boundingBox();
  await page.mouse.move(div!.x + div!.width / 2, div!.y + div!.height / 2);
  await page.mouse.down();
  await page.mouse.move(div!.x + 300, div!.y + div!.height / 2, { steps: 6 });
  await page.mouse.up();
  // the view's width right after the release can still be the one before the last move (slow machine): wait until it stops changing
  let topAfter = await page.locator('[data-split-view="top"]').boundingBox();
  await expect
    .poll(async () => {
      const w = (await page.locator('[data-split-view="top"]').boundingBox())!.width;
      const settled = Math.abs(w - topAfter!.width) < 0.5;
      topAfter = (await page.locator('[data-split-view="top"]').boundingBox())!;
      return settled;
    }, { timeout: 8_000, intervals: [300] })
    .toBe(true);
  expect(topAfter!.width).toBeGreaterThan(topBefore!.width + 150);
  expect(await distinctColours(page, '[data-split-view="top"]'), "Top view still draws after resizing").toBeGreaterThan(4);
  const rowDiv = await page.getByTestId("split-divider-y").boundingBox();
  await page.mouse.move(rowDiv!.x + rowDiv!.width / 2, rowDiv!.y + rowDiv!.height / 2);
  await page.mouse.down();
  await page.mouse.move(rowDiv!.x + rowDiv!.width / 2, rowDiv!.y - 150, { steps: 6 });
  await page.mouse.up();
  const topH = await page.locator('[data-split-view="top"]').boundingBox();
  expect(topH!.height).toBeLessThan(topBefore!.height - 100);
  // what is kept is the share of the split area: compare shares, the area itself can differ after a reload
  // (side panel, notices or a scroll bar coming up on a CI machine changed the pixel width before)
  // (measured on the view's frame: its drawing canvas is only made once the main view is up again after the reload)
  const share = async () => (await page.getByTestId("split-top").boundingBox())!.width / (await page.getByTestId("split-layout").boundingBox())!.width;
  const shareBefore = await share();
  const saved = await page.evaluate(() => localStorage.getItem("kubiro_split_cols"));
  const layoutBefore = (await page.getByTestId("split-layout").boundingBox())!.width;
  // the sizes stay over a reload
  await page.reload();
  await expect(page.getByTestId("split-top")).toBeVisible({ timeout: 30_000 });
  // the app has finished starting (on a slow machine the page is busy for several seconds after a reload)
  await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 60_000 });
  // (the side panel restores its width after the views come up: wait for the layout to settle)
  let last = 0;
  await expect
    .poll(async () => Math.abs((last = await share()) - shareBefore), {
      timeout: 8_000,
      message: `share of the Top view after the reload (before: ${shareBefore.toFixed(3)}, saved: ${saved})`,
    })
    .toBeLessThan(0.02)
    .catch(async (e) => {
      // say what came up, so a CI-only failure can be read from the log
      const after = await page.evaluate(() => [localStorage.getItem("kubiro_split_cols"), localStorage.getItem("kubiro_split_rows"), document.querySelector('[data-testid="split-layout"]')?.getAttribute("data-split")]);
      console.log(`split reload: before ${shareBefore.toFixed(3)}, after ${last.toFixed(3)}, saved ${saved}, stored now ${after}, layout ${layoutBefore} -> ${(await page.getByTestId("split-layout").boundingBox())!.width}`);
      throw e;
    });
  // and the Top view gets its canvas back once the main view is up
  await expect(page.locator('[data-split-view="top"]')).toBeVisible({ timeout: 30_000 });
});

test("split screen: measuring works from the Top view, its line is drawn there, and the low-resolution option halves the pixels", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.getByTestId("split-toggle").click();
  await page.waitForTimeout(1200);
  await page.locator("main").getByRole("button", { name: "Measure", exact: true }).click();
  const box = (await page.locator('[data-split-view="top"]').boundingBox())!;
  const before = await distinctColours(page, '[data-split-view="top"]');
  const pts: [number, number][] = [
    [box.x + box.width * 0.47, box.y + box.height * 0.5],
    [box.x + box.width * 0.53, box.y + box.height * 0.52],
  ];
  for (const [x, y] of pts) {
    await page.mouse.move(x, y);
    await page.waitForTimeout(250);
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
  }
  await page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ }).click();
  await expect(page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/).first()).toBeVisible();
  await page.waitForTimeout(600);
  expect(await distinctColours(page, '[data-split-view="top"]'), "the measurement adds its colours to the Top view").toBeGreaterThanOrEqual(before);
  // low resolution
  const w1 = await page.locator("canvas[data-split-canvas]").evaluate((c: HTMLCanvasElement) => c.width);
  await page.getByTestId("split-lowres").click();
  await page.waitForTimeout(600);
  const w2 = await page.locator("canvas[data-split-canvas]").evaluate((c: HTMLCanvasElement) => c.width);
  expect(w2).toBeLessThan(w1);
  expect(await distinctColours(page, '[data-split-view="top"]'), "still draws at low resolution").toBeGreaterThan(4);
  expect(errors).toEqual([]);
});

test("split screen: the divider position saved is the one at the release, even before React has drawn the last move", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  await page.getByTestId("split-toggle").click();
  await expect(page.getByTestId("split-top")).toBeVisible();
  // move and release in the same task, as a slow machine (CI) delivers them: no React render in between.
  // Before 1.75.2 this saved the ratio of the previous render (0.5) instead of the release point (0.3).
  const saved = await page.evaluate(() => {
    const d = document.querySelector('[data-testid="split-divider-x"]') as HTMLElement;
    const lay = document.querySelector('[data-testid="split-layout"]')!.getBoundingClientRect();
    const b = d.getBoundingClientRect();
    const y = b.top + b.height / 2;
    const o = { bubbles: true, pointerId: 1, isPrimary: true, pointerType: "mouse", buttons: 1 };
    d.dispatchEvent(new PointerEvent("pointerdown", { ...o, clientX: b.left + 2, clientY: y }));
    const x = lay.left + lay.width * 0.3;
    d.dispatchEvent(new PointerEvent("pointermove", { ...o, clientX: x, clientY: y }));
    d.dispatchEvent(new PointerEvent("pointerup", { ...o, clientX: x, clientY: y, buttons: 0 }));
    return Number(localStorage.getItem("kubiro_split_cols"));
  });
  expect(Math.abs(saved - 0.3)).toBeLessThan(0.01);
});

test("split screen: four views use one extra GL context in total, and nothing is redrawn while idle", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.addInitScript(() => {
    const w = window as unknown as { __ctxCanvases: Set<HTMLCanvasElement>; __clears: number };
    w.__ctxCanvases = new Set();
    w.__clears = 0;
    const og = HTMLCanvasElement.prototype.getContext;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: any[]) {
      if (type === "webgl2" || type === "webgl") w.__ctxCanvases.add(this);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (og as any).call(this, type, ...rest);
    } as typeof og;
    const oc = WebGL2RenderingContext.prototype.clear;
    WebGL2RenderingContext.prototype.clear = function (this: WebGL2RenderingContext, ...a: Parameters<typeof oc>) {
      w.__clears++;
      return oc.apply(this, a);
    };
  });
  await page.goto("/");
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("split-toggle").click();
  await page.getByTestId("split-toggle").click();
  for (const k of ["top", "front", "side"]) await expect(page.getByTestId("split-" + k)).toBeVisible();
  await page.waitForTimeout(2500);
  const live = await page.evaluate(() => [...(window as unknown as { __ctxCanvases: Set<HTMLCanvasElement> }).__ctxCanvases].filter((c) => c.isConnected).length);
  expect(live, "the main view plus one canvas for all extra views").toBeLessThanOrEqual(2);
  const a = await page.evaluate(() => (window as unknown as { __clears: number }).__clears);
  await page.waitForTimeout(2500);
  const b = await page.evaluate(() => (window as unknown as { __clears: number }).__clears);
  expect(b - a, "no drawing while nothing changes").toBe(0);
});

test("files: a model card's meta line never leaves a separator at a line end, at the narrowest panel too", async ({ page }) => {
  for (const w of [280, 520]) {
    await page.evaluate((v) => localStorage.setItem("kubiro_sidebar_width", String(v)), w);
    await page.reload();
    await page.setInputFiles("input[type=file]", ["tests/fixtures/room.las", "tests/fixtures/storeys.ifc"]);
    await expect(page.getByTestId("file-meta")).toHaveCount(2, { timeout: 30_000 });
    for (const meta of await page.getByTestId("file-meta").all()) {
      // no dot separators at all: each value is its own unit, so a wrap cannot leave one at a line end
      expect(await meta.innerText()).not.toContain("·");
      // and no value is broken over two lines (number and unit stay together)
      for (const part of await meta.locator(":scope > span").all()) {
        const rects = await part.evaluate((el) => el.getClientRects().length);
        expect(rects, `"${await part.innerText()}" stays on one line at ${w}px`).toBe(1);
      }
    }
    await page.screenshot({ path: `test-results/files-meta-${w}.png`, clip: { x: 0, y: 0, width: w + 20, height: 520 } });
  }
});

// A browser whose IndexedDB never answers (seen in Firefox) must not leave the loading screen up for ever.
test("a model opens and the loading screen closes even when IndexedDB never answers", async ({ page }) => {
  await page.addInitScript(() => {
    // every open() returns a request that never fires a single event
    indexedDB.open = (() => ({}) as IDBOpenDBRequest) as typeof indexedDB.open;
  });
  await page.goto("/");
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("div.fixed.inset-0.z-50.backdrop-blur-sm")).toHaveCount(0, { timeout: 40_000 });
});

// A slow but working save (a big model kept in the browser, a slow disk) must still count as saved, so the model
// comes back after a reload: only a browser that never answers may give up on the cache.
test("a model whose save to the browser is slow still comes back after a reload", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    localStorage.setItem("kubiro_keep_models", "1");
    // only a transaction that writes a model is slowed down (start-up housekeeping is not)
    const writesModel = new WeakSet<IDBTransaction>();
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      if (this.name === "models_s") writesModel.add(this.transaction);
      return put.apply(this, args);
    };
    const desc = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete")!;
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
      configurable: true,
      get() {
        return desc.get!.call(this);
      },
      set(fn: ((this: IDBTransaction, ev: Event) => unknown) | null) {
        const slowSave = fn && writesModel.has(this);
        if (!slowSave) return desc.set!.call(this, fn);
        // the write finishes, but only 15 s later
        desc.set!.call(this, (ev: Event) => window.setTimeout(() => fn.call(this, ev), 15_000));
      },
    });
  });
  await page.goto("/");
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("div.fixed.inset-0.z-50.backdrop-blur-sm")).toHaveCount(0, { timeout: 40_000 });
  await page.reload();
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
});
