import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { lnk } from "../helpers/lnk";
import { afterFraming, cameraAtRest, openApp, reloadApp } from "./camera";

// Requires a production build (`npm run build`); see playwright.config.ts.
const main = (page: Page) => page.getByRole("main");
const canvasBox = async (page: Page) =>
  (await page.locator("main canvas").first().boundingBox())!;

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw new Error("page error: " + e.message);
  });
  // models are copied into the browser only when the user opts in; most tests rely on that (reload restore)
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("e2e_default_storage")) localStorage.setItem("kubiro_keep_models", "1");
      else localStorage.removeItem("kubiro_keep_models");
    } catch {
      // ignore
    }
  });
  await openApp(page);
});

test("opens a GLB file and lists it", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText(/1\selem/).first()).toBeVisible();
});

// A GLB whose texture is kept outside the file: the model opens, nothing is requested for the texture, and a notice says so.
test("a model with a texture outside the file opens without it and says so", async ({ page }) => {
  const tri = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  const gltf = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "Plate", mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ uri: "outside-texture.png" }, { uri: "http://localhost:4173/outside-texture-2.png" }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
    bufferViews: [{ buffer: 0, byteLength: tri.length }],
    buffers: [{ byteLength: tri.length }],
  };
  (gltf.textures as { source: number }[]).push({ source: 1 });
  (gltf.materials[0] as Record<string, unknown>).emissiveTexture = { index: 1 };
  let json = JSON.stringify(gltf);
  while (json.length % 4) json += " ";
  const head = Buffer.alloc(20);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + json.length + tri.length, 8);
  head.writeUInt32LE(json.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(tri.length, 0);
  binHead.writeUInt32LE(0x004e4942, 4);
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("outside-texture")) asked.push(r.url());
  });
  await page.setInputFiles("input[type=file]", { name: "plate.glb", mimeType: "model/gltf-binary", buffer: Buffer.concat([head, Buffer.from(json), binHead, tri]) });
  await expect(page.getByText("plate.glb").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("info-toast")).toContainText('"plate.glb": 2 texture(s) or other resource(s) stored outside the file were not loaded');
  expect(asked).toEqual([]);
});

test("opens a DXF file and shows its layers", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/layers.dxf");
  await expect(page.getByText("layers.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Layers \d/ })
    .click();
  await expect(page.getByText("WALLS · layers.dxf")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("DOORS · layers.dxf")).toBeVisible({
    timeout: 30_000,
  });
});

test("loads the sample project", async ({ page }) => {
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({
    timeout: 60_000,
  });
});

test("edges can be switched off and on", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  const edges = main(page).getByRole("button", { name: "Edges", exact: true });
  await expect(edges).toHaveAttribute("aria-pressed", "true"); // on by default
  await edges.click();
  await expect(edges).toHaveAttribute("aria-pressed", "false");
  await edges.click();
  await expect(edges).toHaveAttribute("aria-pressed", "true");
});

// Edges only where they help: from far away the edges of thin parts (pipes, heads) would turn them into black
// smudges, so they are hidden until the part is big enough on screen; large parts (the slab) keep their edges.
test("edges of thin parts are hidden from far away and appear when zoomed in", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  // a 20 x 20 m slab with 60 thin 4 cm rods, each 8 m long, lying above it
  let obj = "";
  let n = 0;
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, name: string) => {
    obj += `o ${name}\n`;
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) obj += `v ${x} ${y} ${z}\n`;
    const f = (a: number, b: number, c: number, d: number) => (obj += `f ${n + a} ${n + b} ${n + c} ${n + d}\n`);
    f(1, 2, 4, 3); f(5, 7, 8, 6); f(1, 5, 6, 2); f(3, 4, 8, 7); f(1, 3, 7, 5); f(2, 6, 8, 4);
    n += 8;
  };
  box(-10, -0.3, -10, 10, 0, 10, "slab");
  for (let i = 0; i < 60; i++) box(-9 + i * 0.3, 0.5, -4, -9 + i * 0.3 + 0.04, 0.54, 4, `rod${i}`);
  await page.setInputFiles("input[type=file]", { name: "rods.obj", mimeType: "text/plain", buffer: Buffer.from(obj) });
  await expect(page.getByText("rods.obj").first()).toBeVisible({ timeout: 30_000 });
  const canvas = main(page).locator("canvas").first();
  const edges = main(page).getByRole("button", { name: "Edges", exact: true });
  await expect(edges).toHaveAttribute("aria-pressed", "true");
  // The top view keeps the point the camera looks at. Asked for while the camera still flies to the opened model, that
  // point, and with it where the zoom below ends, was another one in every run: wait until it is the centre of the model
  // (0.84 m high, standing on the ground).
  await expect
    .poll(() => canvas.evaluate((c) => c.dataset.camTarget!.split(",").map((v) => Number(v).toFixed(2)).join(",")), { timeout: 30_000 })
    .toMatch(/^-?0\.00,0\.42,-?0\.00$/);
  await cameraAtRest(page);
  await canvas.click({ position: { x: 5, y: 5 } }); // focus the view (empty spot), then the top view
  await page.keyboard.press("2");
  await cameraAtRest(page);
  // dark pixels (edges are near-black; the model surfaces are not)
  const dark = async () => {
    const b64 = (await canvas.screenshot()).toString("base64");
    return page.evaluate(async (data) => {
      const img = new Image();
      img.src = "data:image/png;base64," + data;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      let k = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] < 120) k++;
      return k;
    }, b64);
  };
  const settled = async () => {
    let prev = -1;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(400);
      const d = await dark();
      if (d === prev) return d;
      prev = d;
    }
    return prev;
  };
  const farOn = await settled();
  await edges.click();
  const farOff = await settled();
  await edges.click();
  // far away: the rods get no edges (large parts keeping theirs is covered by tests/unit/edgeLod.test.ts)
  expect(farOn - farOff, `edge pixels far away (on ${farOn}, off ${farOff})`).toBeLessThan(6000);
  // close up on the rods: their edges are drawn
  const b = await canvas.boundingBox();
  await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2);
  // One step at a time: a busy browser merges wheel events, and the zoom then ends somewhere else. Eight steps end about
  // 2 m above the rods with several of them in view, a step more or less included; closer up only one is left.
  for (let i = 0; i < 8; i++) {
    const before = await canvas.evaluate((c) => c.dataset.camPos);
    await page.mouse.wheel(0, -400);
    await expect.poll(() => canvas.evaluate((c) => c.dataset.camPos), { timeout: 15_000 }).not.toBe(before);
  }
  await cameraAtRest(page);
  const nearOn = await settled();
  await edges.click();
  const nearOff = await settled();
  expect(nearOn - nearOff, `edge pixels close up (on ${nearOn}, off ${nearOff})`).toBeGreaterThan(farOn - farOff + 2000);
});

test("edges stay on after a big model is restored from storage (reload)", async ({
  page,
}) => {
  // 2600 objects: above the old "auto-disable edges for big models" threshold.
  let obj = "";
  for (let i = 0; i < 2600; i++) {
    const x = (i % 52) * 2;
    const y = Math.floor(i / 52) * 2;
    const n = i * 3;
    obj += `o part${i}\nv ${x} ${y} 0\nv ${x + 1} ${y} 0\nv ${x} ${y + 1} 0\nf ${n + 1} ${n + 2} ${n + 3}\n`;
  }
  await page.setInputFiles("input[type=file]", {
    name: "many.obj",
    mimeType: "text/plain",
    buffer: Buffer.from(obj),
  });
  await expect(page.getByText("many.obj").first()).toBeVisible({
    timeout: 60_000,
  });
  const edges = main(page).getByRole("button", { name: "Edges", exact: true });
  await expect(edges).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(1500); // let the model reach IndexedDB
  await reloadApp(page);
  await expect(page.getByText("many.obj").first()).toBeVisible({
    timeout: 60_000,
  });
  await expect(edges).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(() => localStorage.getItem("kubiro_show_edges_v3")),
  ).not.toBe("0");
});

test("measure tool records a measurement", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  await main(page)
    .getByRole("button", { name: "Measure", exact: true })
    .click();
  const b = await canvasBox(page);
  const pts: [number, number][] = [
    [b.x + b.width * 0.45, b.y + b.height * 0.5],
    [b.x + b.width * 0.55, b.y + b.height * 0.52],
  ];
  for (const [x, y] of pts) {
    await page.mouse.move(x, y);
    await page.waitForTimeout(250);
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
  }
  await page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ }).click();
  await expect(
    page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/).first(),
  ).toBeVisible();
});

test("measure tool records an angle and an area", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  const b = await canvasBox(page);
  const click = async (fx: number, fy: number) => {
    const x = b.x + b.width * fx;
    const y = b.y + b.height * fy;
    await page.mouse.move(x, y);
    await page.waitForTimeout(250);
    await page.mouse.click(x, y);
    await page.waitForTimeout(250);
  };
  // angle: three clicks
  await main(page).getByRole("button", { name: "Measure", exact: true }).click();
  await page.getByTestId("measure-kind-angle").click();
  await click(0.42, 0.5);
  await click(0.5, 0.45);
  await click(0.58, 0.52);
  await page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ }).click();
  await expect(page.getByText(/M-1 · \d+\.\d°/)).toBeVisible();
  // area: four corners, Enter closes
  await main(page).getByRole("button", { name: "Measure", exact: true }).click();
  await page.getByTestId("measure-kind-area").click();
  await click(0.42, 0.45);
  await click(0.58, 0.45);
  await click(0.58, 0.56);
  await click(0.42, 0.56);
  await page.keyboard.press("Enter");
  await expect(page.getByText(/M-2 · [\d.,]+ (m²|cm²|mm²)/)).toBeVisible();
});

test("quantity export downloads a CSV with geometry quantities", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-quantities").click(),
  ]);
  expect(dl.suggestedFilename()).toMatch(/^quantities_\d{4}-\d{2}-\d{2}\.csv$/);
  const fs = await import("node:fs");
  const text = fs.readFileSync(await dl.path(), "utf8");
  expect(text).toContain("red-box.glb");
  expect(text.split("\n").length).toBeGreaterThan(1);
});

test("exploded view lifts the upper level and returns to normal", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("complementary").getByRole("button", { name: /^Layers \d/ }).click();
  const slider = page.getByTestId("explode-slider");
  await expect(slider).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  const shot = async () => (await page.locator("canvas").first().screenshot()).toString("base64");
  const before = await shot();
  await slider.fill("1");
  await page.waitForTimeout(800);
  const exploded = await shot();
  expect(exploded).not.toBe(before);
  await slider.fill("0");
  await page.waitForTimeout(800);
  expect(await shot()).toBe(before);
});

test("tree tab lists file > level > category > element, selects and toggles", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("complementary").getByRole("button", { name: /^Tree/ }).click();
  await page.getByTestId("tree-model").click();
  await page.getByTestId("tree-project").click();
  await page.getByTestId("tree-site").click();
  await page.getByTestId("tree-building").click();
  await expect(page.getByTestId("tree-level")).toHaveCount(2);
  await page.getByTestId("tree-level").filter({ hasText: "Level 2" }).click();
  await page.getByTestId("tree-category").click();
  await page.getByTestId("tree-element").filter({ hasText: "Wall B" }).click();
  await expect(page.getByText("Bounding Box").first()).toBeVisible({ timeout: 10_000 });
  // per-element eye hides just that element and the bar offers "Show all"
  await page.getByTestId("tree-element").filter({ hasText: "Wall B" }).getByRole("button").click();
  await expect(page.getByTestId("box-select-bar")).toContainText("Show all");
  await page.getByTestId("box-show-all").click();
  await expect(page.getByTestId("box-select-bar")).toHaveCount(0);
  await page.getByTestId("tree-level").filter({ hasText: "Level 2" }).getByRole("button").click();
  await page.getByRole("complementary").getByRole("button", { name: /^Layers \d/ }).click();
  await expect(page.getByRole("complementary").getByText("Level 2").first()).toBeVisible();
});

test("box select with Shift+drag, hide, isolate and show all", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const b = await canvasBox(page);
  // right-to-left over the whole canvas: touches everything
  await page.keyboard.down("Shift");
  await page.mouse.move(b.x + b.width * 0.9, b.y + b.height * 0.9);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.1, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  const bar = page.getByTestId("box-select-bar");
  await expect(bar).toContainText("2 selected");
  await page.getByTestId("box-isolate").click();
  await page.getByTestId("box-hide").click();
  await expect(bar).toContainText("Show all");
  await expect(bar).not.toContainText("selected");
  await page.getByTestId("box-show-all").click();
  await expect(bar).toHaveCount(0);
});

test("fly-through steps through saved viewpoints", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await page.getByRole("complementary").getByRole("button", { name: /^Views/ }).click();
  const save = async (name: string) => {
    await page.getByPlaceholder("Viewpoint name").fill(name);
    await page.getByRole("button", { name: "Save current view", exact: true }).click();
  };
  await expect(page.getByTestId("tour-controls")).toContainText("Save at least one viewpoint");
  await save("First");
  const b = await canvasBox(page);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(500);
  await save("Second");
  await expect(page.getByTestId("tour-position")).toHaveText("1 / 2");
  await page.getByTestId("tour-next").click();
  await expect(page.getByTestId("tour-position")).toHaveText("2 / 2");
  await page.getByTestId("tour-next").click();
  await expect(page.getByTestId("tour-position")).toHaveText("1 / 2");
  await page.getByTestId("tour-seconds").fill("1");
  await page.getByTestId("tour-play").click();
  await expect(page.getByTestId("tour-position")).toHaveText("2 / 2", { timeout: 5000 });
  // dragging in the 3D view ends the playback
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByTestId("tour-play")).toHaveAttribute("aria-label", "Play");
  await page.getByTestId("tour-play").click(); // play again
  await page.getByTestId("tour-play").click(); // pause
  const frozen = await page.getByTestId("tour-position").textContent();
  await page.waitForTimeout(1800);
  expect(await page.getByTestId("tour-position").textContent()).toBe(frozen);
});

test("individually hidden elements are saved in a viewpoint and restored", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("complementary").getByRole("button", { name: /^Tree/ }).click();
  await page.getByTestId("tree-model").click();
  for (const id of ["tree-project", "tree-site", "tree-building"]) await page.getByTestId(id).click();
  await page.getByTestId("tree-level").filter({ hasText: "Level 2" }).click();
  await page.getByTestId("tree-category").click();
  await page.getByTestId("tree-element").filter({ hasText: "Wall B" }).getByRole("button").click();
  await expect(page.getByTestId("box-select-bar")).toContainText("Show all");
  await page.getByRole("complementary").getByRole("button", { name: /^Views/ }).click();
  await page.getByPlaceholder("Viewpoint name").fill("Hidden wall");
  await page.getByRole("button", { name: "Save current view", exact: true }).click();
  await page.getByTestId("box-show-all").click();
  await expect(page.getByTestId("box-select-bar")).toHaveCount(0);
  await page.getByTestId("tour-next").click(); // restores the saved viewpoint
  await expect(page.getByTestId("box-select-bar")).toContainText("Show all");
});

test("section plane clips the model so it can no longer be picked", async ({
  page,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  const section = main(page).getByRole("button", {
    name: "Section",
    exact: true,
  });
  await section.click();
  await expect(section).toHaveAttribute("aria-pressed", "true");
  const slider = main(page).getByRole("slider").first();
  if ((await main(page).getByRole("slider").count()) === 0) {
    await main(page).getByRole("button", { name: /^\+ / }).first().click(); // enable an axis
  }
  await expect(slider).toBeVisible();
  // push the plane to its extreme so the whole box is cut away
  await slider.evaluate((el: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    set.call(el, el.min);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.waitForTimeout(500);
  const b = await canvasBox(page);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
  await expect(page.getByTestId("properties-panel")).toHaveCount(0);
});

test("click selects an element and Esc deselects it", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  const b = await canvasBox(page);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
  await expect(page.getByText("RedBox").first()).toBeVisible({
    timeout: 5_000,
  });
  await page.keyboard.press("Escape");
  await expect(page.getByText("RedBox")).toHaveCount(0);
});

test("properties live in their own panel next to the Layers tab", async ({
  page,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Layers \d/ })
    .click();
  await page.waitForTimeout(1500);
  const b = await canvasBox(page);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
  await expect(page.getByTestId("properties-panel")).toBeVisible({
    timeout: 5_000,
  });
  // the sidebar still shows the Layers tab content
  await expect(page.getByText("IfcMesh").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("properties-panel")).toHaveCount(0);
});

test("sidebar can be resized by dragging its edge", async ({ page }) => {
  const sep = page.getByRole("separator");
  await sep.hover({ trial: true }); // waits until the startup overlay is gone and the handle is clickable
  const aside = page.locator("aside").first();
  const before = (await aside.boundingBox())!.width;
  const sb = (await sep.boundingBox())!;
  await page.mouse.move(sb.x + sb.width / 2, sb.y + 200);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width / 2 + 120, sb.y + 200, { steps: 5 });
  await page.mouse.up();
  const after = (await aside.boundingBox())!.width;
  expect(after).toBeGreaterThan(before + 80);
  await reloadApp(page);
  expect(
    (await page.locator("aside").first().boundingBox())!.width,
  ).toBeGreaterThan(before + 80);
});

test("group clash rules: models 1-to-1 reports group names, one big group reports nothing", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({
    timeout: 60_000,
  });
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Clash/ })
    .click();
  await page.getByRole("tab", { name: "Groups" }).click();
  await expect(page.getByTestId("clash-groups-editor")).toBeVisible();

  // quick mode: one group per model, then run
  await page.getByRole("button", { name: "Models 1-to-1" }).click();
  expect(await page.getByTestId("clash-group").count()).toBeGreaterThanOrEqual(
    2,
  );
  await page
    .getByRole("button", { name: /Run clash detection|Run/i })
    .first()
    .click();
  await expect(page.getByText(/ × /).first()).toBeVisible({ timeout: 60_000 }); // "Group A × Group B"

  // put every model into one group: nothing may be tested any more
  await page
    .getByRole("button", { name: "Clear" })
    .first()
    .click()
    .catch(() => {});
  const groups = page.getByTestId("clash-group");
  const n = await groups.count();
  for (let i = n - 1; i > 0; i--)
    await groups.nth(i).getByRole("button", { name: "Delete group" }).click();
  const select = groups.first().getByRole("combobox");
  const options = await select
    .locator("option")
    .evaluateAll((els) =>
      els
        .map((e) => (e as HTMLOptionElement).value)
        .filter((v) => v.startsWith("model:")),
    );
  for (const v of options) await select.selectOption(v);
  await page
    .getByRole("button", { name: /Run clash detection|Run/i })
    .first()
    .click();
  await expect(page.getByText(/ × /)).toHaveCount(0);
});

// --- Per-tab sessions ------------------------------------------------------------------------

const idbDump = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ models: string[]; sessions: string[] }>(
        (resolve, reject) => {
          const req = indexedDB.open("kubiro_workspace_db");
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(["models_s", "sessions"], "readonly");
            const m = tx.objectStore("models_s").getAll();
            const s = tx.objectStore("sessions").getAll();
            tx.oncomplete = () => {
              db.close();
              resolve({
                models: (
                  m.result as { sessionId: string; fileName: string }[]
                ).map((r) => `${r.sessionId}|${r.fileName}`),
                sessions: (s.result as { sessionId: string }[]).map(
                  (r) => r.sessionId,
                ),
              });
            };
          };
        },
      ),
  );

test("two tabs keep separate models across reloads", async ({
  page,
  context,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1000);

  const other = await context.newPage();
  await other.goto("/");
  await other.setInputFiles("input[type=file]", "tests/fixtures/layers.dxf");
  await expect(other.getByText("layers.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await other.waitForTimeout(1000);

  await reloadApp(page);
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("layers.dxf")).toHaveCount(0);
  await reloadApp(other);
  await expect(other.getByText("layers.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(other.getByText("red-box.glb")).toHaveCount(0);

  const dump = await idbDump(page);
  expect(new Set(dump.sessions).size).toBe(2);
});

test("closed-tab data is kept for 30 days, then cleaned up; live tabs keep theirs", async ({
  page,
  context,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1000);
  // Fake a session whose tab is long gone.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("kubiro_workspace_db");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(["models_s", "sessions"], "readwrite");
          tx.objectStore("models_s").put({
            sessionId: "ghost",
            id: "x",
            fileName: "ghost.ifc",
            buffer: new Uint8Array(10),
            addedAt: 1,
          });
          tx.objectStore("sessions").put({
            sessionId: "ghost",
            lastSeen: Date.now() - 31 * 24 * 3600_000,
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
  );
  expect((await idbDump(page)).sessions).toContain("ghost");
  const other = await context.newPage(); // a second live tab starts and runs the cleanup
  await other.goto("/");
  await expect
    .poll(async () => (await idbDump(page)).sessions.includes("ghost"), {
      timeout: 15_000,
    })
    .toBe(false);
  const dump = await idbDump(page);
  expect(dump.models.some((m) => m.endsWith("red-box.glb"))).toBe(true);
  expect(dump.models.some((m) => m.includes("ghost"))).toBe(false);
});

test("a closed tab keeps its data, a duplicated tab gets a copy", async ({
  page,
  context,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1000);
  const firstId = await page.evaluate(() =>
    sessionStorage.getItem("kubiro_session_id"),
  );

  // Duplicate: a new tab that inherited this tab's sessionStorage (same id while the original is open).
  const dup = await context.newPage();
  await dup.addInitScript((id) => {
    // what "Duplicate tab" does: the new tab inherits the sessionStorage of the original
    if (!sessionStorage.getItem("kubiro_session_id")) {
      sessionStorage.setItem("kubiro_session_id", id!);
      sessionStorage.setItem("kubiro_workspace_mode_s", "custom");
    }
  }, firstId);
  await dup.goto("/");
  await expect(dup.getByText("red-box.glb").first()).toBeVisible({
    timeout: 30_000,
  });
  expect(
    await dup.evaluate(() => sessionStorage.getItem("kubiro_session_id")),
  ).not.toBe(firstId);

  // Closing both tabs and opening a new one removes nothing (30-day retention).
  await dup.close();
  await page.close();
  const fresh = await context.newPage();
  await fresh.goto("/");
  await fresh.waitForTimeout(3000);
  const dump = await idbDump(fresh);
  expect(dump.models.filter((m) => m.endsWith("red-box.glb")).length).toBe(2);
});

test("view state survives a reload: section planes and the saved camera", async ({
  page,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByTestId("file-name").filter({ hasText: "red-box.glb" }).first()).toBeVisible({
    timeout: 20_000,
  });
  const section = main(page).getByRole("button", {
    name: "Section",
    exact: true,
  });
  await section.click();
  await expect(section).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(1500); // debounced save
  const saved = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("kubiro_workspace_state_s") ?? "null"),
  );
  expect(saved.sectionEnabled).toBe(true);
  expect(saved.camera).not.toBeNull();
  await reloadApp(page);
  await expect(page.getByTestId("file-name").filter({ hasText: "red-box.glb" }).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    main(page).getByRole("button", { name: "Section", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("storage panel shows usage and can delete stored data", async ({
  page,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1000);
  await page.getByText("Storage", { exact: true }).click();
  await expect(page.getByTestId("storage-panel")).toContainText(
    "Saved in this tab",
  );
  await page.getByRole("button", { name: "Delete stored data" }).click();
  await page.getByRole("button", { name: "Delete now" }).click();
  await expect(page.getByTestId("storage-panel")).toContainText("0 ×");
});

test("cloud-opened files are listed in Storage with an expiry, can be deleted one by one, and the figures refresh", async ({ page }) => {
  const fs = await import("node:fs");
  const body = fs.readFileSync("tests/fixtures/box.stl");
  await page.route("https://files.example.com/**", (route) =>
    route.fulfill({ status: 200, body, headers: { "access-control-allow-origin": "*", "content-type": "model/stl" } }),
  );
  page.on("dialog", (d) => void d.accept());
  await openApp(page, "/?open=" + encodeURIComponent("https://files.example.com/shared/box.stl"));
  await expect(page.getByText("box.stl").first()).toBeVisible({ timeout: 30_000 });
  await page.getByText("Storage", { exact: true }).click();
  // no manual refresh: the entry appears once the model has been stored
  await expect(page.getByTestId("cloud-stored-item")).toContainText("box.stl", { timeout: 15_000 });
  await expect(page.getByTestId("cloud-stored-item")).toContainText("expires");
  await page.getByTestId("cloud-stored-delete").click();
  await expect(page.getByTestId("cloud-stored-item")).toHaveCount(0);
});

test("pre-session saved models move into the first tab session", async ({
  page,
}) => {
  await page.goto("/icon.svg"); // non-app page of the same origin: set up the old v2 database
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        localStorage.setItem("kubiro_workspace_mode", "custom");
        sessionStorage.clear();
        const del = indexedDB.deleteDatabase("kubiro_workspace_db"); // the app already created a v3 database
        del.onerror = () => reject(del.error);
        del.onsuccess = () => undefined;
        const req = indexedDB.open("kubiro_workspace_db", 2);
        req.onupgradeneeded = () => {
          req.result.createObjectStore("user_models", { keyPath: "id" });
          req.result.createObjectStore("viewpoints", { keyPath: "id" });
        };
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const obj = "o legacy\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
          const tx = db.transaction("user_models", "readwrite");
          tx.objectStore("user_models").put({
            id: "m1",
            fileName: "legacy.obj",
            buffer: new TextEncoder().encode(obj),
            addedAt: 1,
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
        };
      }),
  );
  await openApp(page);
  await expect(page.getByText("legacy.obj").first()).toBeVisible({
    timeout: 30_000,
  });
  const dump = await idbDump(page);
  expect(dump.models.some((m) => m.endsWith("|legacy.obj"))).toBe(true);
});

test("a new empty tab takes over the last closed tab, viewpoints are shared", async ({
  context,
}) => {
  const keeper = await context.newPage();
  await keeper.goto("/icon.svg"); // keeps the browser context alive without being an app tab
  const first = await context.newPage();
  await first.goto("/");
  await first.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(first.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await first.waitForTimeout(1500);
  const sidFirst = await first.evaluate(() =>
    sessionStorage.getItem("kubiro_session_id"),
  );

  // A second tab opened while the first is still open stays separate (does not take over a live session).
  const second = await context.newPage();
  await second.goto("/");
  await second.waitForTimeout(2500);
  await expect(second.getByText("red-box.glb")).toHaveCount(0);
  expect(
    await second.evaluate(() => sessionStorage.getItem("kubiro_session_id")),
  ).not.toBe(sidFirst);
  await second.close();

  await first.close();
  await keeper.waitForTimeout(1500); // let the closed tab's lock go
  const third = await context.newPage();
  await third.goto("/");
  await expect(third.getByText("red-box.glb").first()).toBeVisible({
    timeout: 30_000,
  });
  expect(
    await third.evaluate(() => sessionStorage.getItem("kubiro_session_id")),
  ).toBe(sidFirst);
});

test("2D drawing with text, hatch, point, dimension and a Z-less SOLID loads without warnings", async ({
  page,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/annotated.dxf");
  await expect(page.getByText("annotated.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/Some objects are not shown/)).toHaveCount(0);
  await page
    .getByRole("button", { name: /^Layers \d/ })
    .first()
    .click();
  await expect(page.getByText("NOTES").first()).toBeVisible();
  await expect(page.getByText("PLAN").first()).toBeVisible();
});

test("stray far-away objects stay in the drawing, are marked, and can be jumped to", async ({
  page,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/stray.dxf");
  await expect(page.getByText("stray.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText(/distant object groups/)).toBeVisible();
  await expect(page.getByText(/Unusual drawing size/)).toHaveCount(0);
  await expect(page.getByTestId("stray-groups")).toContainText(
    "Distant objects (2)",
  );
  // red markers are always on screen (ring or edge arrow)
  await expect(page.getByTitle("Jump to these objects").first()).toBeVisible();
  await page.getByTestId("stray-groups").getByRole("button").first().click();
  await expect(page.getByTitle("Jump to these objects").first()).toBeVisible();
  // the far cluster is now the active sheet: a way back to the main drawing is offered (list and marker)
  await expect(
    page
      .getByTestId("stray-groups")
      .getByRole("button", { name: "← Main drawing" }),
  ).toBeVisible();
  await page
    .getByTestId("stray-groups")
    .getByRole("button", { name: "← Main drawing" })
    .click();
  await expect(
    page
      .getByTestId("stray-groups")
      .getByRole("button", { name: "← Main drawing" }),
  ).toHaveCount(0);
  // axis compass
  await expect(page.getByLabel("View compass")).toBeVisible();
});

test("measure label size is a remembered setting", async ({ page }) => {
  await page
    .getByRole("button", { name: /Measure|Mérés/ })
    .first()
    .click();
  await page.getByRole("button", { name: "A", exact: true }).nth(3).click();
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("kubiro_measure_label_v1") || "{}"),
  );
  expect(stored.size).toBe(21);
});

test("diagnostics of a drawing can be copied without names or text", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined); // WebKit has no such permissions
  await page.setInputFiles("input[type=file]", "tests/fixtures/annotated.dxf");
  await expect(page.getByText("annotated.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByTestId("copy-diagnostics").click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  const d = JSON.parse(text);
  expect(d.counts.typeCounts.TEXT).toBe(1);
  expect(d.file.name).toBe("(hidden)");
  expect(text).not.toContain("ROOM 101");
  expect(text).not.toContain("PLAN");
});

// General rule: selection and the properties panel work the same for every format (see ARCHITECTURE.md).
for (const fixture of ["red-box.glb", "layers.dxf", "annotated.dxf"]) {
  test(`click selects an object and shows its properties: ${fixture}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.setInputFiles("input[type=file]", `tests/fixtures/${fixture}`);
    await expect(page.getByText(fixture).first()).toBeVisible({
      timeout: 30_000,
    });
    await page.waitForTimeout(1500);
    const box = await canvasBox(page);
    let selected = false;
    if (fixture === "layers.dxf") {
      // thin lines: zoom-extents (deterministic framing), then aim at the left edge of the outline rectangle
      await fitView(page);
      for (const px of [378, 379, 380, 381, 382]) {
        await page.mouse.click(...(await at(page, px, 400)));
        await page.waitForTimeout(100);
        if ((await page.getByText("Bounding Box").count()) > 0) selected = true;
        if (selected) break;
      }
    }
    if (fixture === "annotated.dxf") {
      // zoom-extents, then aim at the bottom edge of the triangle (reference pixels, mapped onto the canvas)
      await fitView(page);
      for (const px of [1080, 1100, 1120]) {
        for (const py of [678, 679, 680]) {
          await page.mouse.click(...(await at(page, px, py)));
          await page.waitForTimeout(100);
          if ((await page.getByText("Bounding Box").count()) > 0)
            selected = true;
          if (selected) break;
        }
        if (selected) break;
      }
    }
    for (let y = 0.15; y < 0.9 && !selected; y += 0.04) {
      for (let x = 0.1; x < 0.9 && !selected; x += 0.04) {
        await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
        await page.waitForTimeout(80);
        selected = (await page.getByText("Bounding Box").count()) > 0;
      }
    }
    expect(selected).toBe(true);
  });
}

// Reference framing was measured at a 1400x800 viewport (canvas 340,48 .. 1400,800); this maps those pixels onto the
// canvas actually present, so a small layout change moves the click targets with it.
const at = async (
  page: Page,
  x: number,
  y: number,
): Promise<[number, number]> => {
  const b = await canvasBox(page);
  return [
    b.x + ((x - 340) / 1060) * b.width,
    b.y + ((y - 48) / 752) * b.height,
  ];
};

// Zoom extents (double middle click) gives a deterministic framing for pixel-aimed tests.
const fitView = async (page: Page) => {
  await afterFraming(page);
  await page.mouse.dblclick(900, 500, { button: "middle" });
  await cameraAtRest(page);
};

// General rule, part 2: layers list, selection, properties and measuring work for every mesh format.
for (const fixture of [
  "red-box.glb",
  "two-boxes.obj",
  "box.stl",
  "two-boxes.dae",
  "two-boxes.3mf",
  "box.step",
  "two-parts.FCStd",
  "box.ply",
  "box.wrl",
  "plan.svg",
  "room.las",
  "room.xyz",
  "room.pts",
  "room.ply",
  "room.pcd",
  "room.e57",
]) {
  test(`mesh format works end to end (select, properties, layers, measure): ${fixture}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await page.setInputFiles("input[type=file]", `tests/fixtures/${fixture}`);
    await expect(page.getByText(fixture).first()).toBeVisible({
      timeout: 30_000,
    });
    await afterFraming(page);
    const box = await canvasBox(page);
    // two distinct points on the model, found by selecting
    const hits: { x: number; y: number }[] = [];
    for (let y = 0.2; y < 0.85 && hits.length < 2; y += 0.05) {
      for (let x = 0.2; x < 0.85 && hits.length < 2; x += 0.05) {
        const px = box.x + box.width * x;
        const py = box.y + box.height * y;
        if (
          hits.length === 1 &&
          Math.hypot(px - hits[0].x, py - hits[0].y) < 40
        )
          continue;
        await page.mouse.click(px, py);
        await page.waitForTimeout(60);
        if ((await page.getByText("Bounding Box").count()) > 0)
          hits.push({ x: px, y: py });
      }
    }
    expect(hits.length).toBe(2);
    // properties panel has content for the selected object
    await expect(page.getByText("Bounding Box").first()).toBeVisible();
    // layers/categories tab lists the model's types
    await expect(
      page
        .getByRole("complementary")
        .getByRole("button", { name: /^Layers [1-9]/ }),
    ).toBeVisible();
    // measuring between the two points
    await page
      .getByRole("button", { name: "Measure", exact: true })
      .last()
      .click();
    await page.mouse.click(hits[0].x, hits[0].y);
    await page.mouse.click(hits[1].x, hits[1].y);
    await page
      .getByRole("complementary")
      .getByRole("button", { name: /^Measure/ })
      .first()
      .click();
    await expect(page.getByText(/M-1/).first()).toBeVisible({
      timeout: 10_000,
    });
  });
}

test("measuring snaps to drawing lines in a DXF and offers the perpendicular", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/layers.dxf");
  await expect(page.getByText("layers.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await fitView(page);
  await page
    .getByRole("button", { name: "Measure", exact: true })
    .last()
    .click();
  // first point on the top edge, cursor near (not exactly on) the bottom edge: the foot of the perpendicular is offered
  await page.mouse.move(...(await at(page, 440, 131)));
  await page.waitForTimeout(150);
  await page.mouse.click(...(await at(page, 440, 131)));
  await page.mouse.move(...(await at(page, 432, 718)));
  await page.waitForTimeout(200);
  await page.mouse.move(...(await at(page, 433, 718)));
  await expect(page.getByText(/Perpendicular \(90/)).toBeVisible({
    timeout: 5000,
  });
  await page.mouse.click(...(await at(page, 433, 718)));
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Measure/ })
    .first()
    .click();
  await expect(page.getByText(/M-1/).first()).toBeVisible({ timeout: 10_000 });
});

test("unit switch next to the language switch, remembered", async ({
  page,
}) => {
  const sw = page.getByTestId("unit-switch");
  await expect(sw).toHaveText("m", { timeout: 40_000 }); // start-up on a busy machine
  await sw.click();
  await expect(sw).toHaveText("ft·in");
  expect(
    await page.evaluate(() => localStorage.getItem("kubiro_unit_system")),
  ).toBe("ft");
  await reloadApp(page);
  await expect(page.getByTestId("unit-switch")).toHaveText("ft·in");
});

test("properties card links open the matching entry in the left sidebar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/layers.dxf");
  await expect(page.getByText("layers.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await fitView(page);
  let selected = false;
  for (const px of [378, 379, 380, 381, 382]) {
    await page.mouse.click(...(await at(page, px, 400)));
    await page.waitForTimeout(100);
    selected = (await page.getByTestId("properties-panel").count()) > 0;
    if (selected) break;
  }
  expect(selected).toBe(true);
  await page.getByTestId("link-type").click();
  await expect(page.locator('[data-nav^="type:"]').first()).toBeVisible();
  await page.getByTestId("link-model").click();
  await expect(page.locator('[data-nav^="model:"]').first()).toBeVisible();
});

test("PDF: vector page opens as a drawing with layers, selection and scale control", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByText("plan.pdf").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByTestId("scale-control")).toBeVisible();
  // the optional-content layer is listed as a layer
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Layers \d/ })
    .click();
  await expect(page.getByText(/Walls/).first()).toBeVisible();
  // a scale change rebuilds the page
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Files/ })
    .click();
  // the scale block is closed by default and shows the current scale in its header
  await expect(page.getByLabel("Scale denominator")).toBeHidden();
  await page.getByTestId("scale-control-toggle").click();
  await page.getByLabel("Scale denominator").fill("100");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.getByLabel("Scale denominator")).toHaveValue("100");
  // Enter in the field applies it too
  await page.getByLabel("Scale denominator").fill("200");
  await page.getByLabel("Scale denominator").press("Enter");
  await expect(page.getByTestId("scale-control")).toContainText("1:200");
});

test("opening a file while the start-up sample is still loading is not overwritten by the sample", async ({
  page,
}) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForTimeout(8000);
  await expect(page.getByText("red-box.glb").first()).toBeVisible();
  await expect(page.getByText(/\.ifc/)).toHaveCount(0);
});

test("view compass styles, view cube click and rotation lock in axis-aligned views", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForTimeout(2500);
  const compass = page.getByTestId("view-compass");
  await expect(compass).toHaveAttribute("data-style", "axes");
  await page.getByTestId("compass-style-switch").click();
  await expect(compass).toHaveAttribute("data-style", "cube");
  // 3D view: no lock button
  await expect(page.getByTestId("rotate-lock")).toHaveCount(0);
  // clicking a cube face turns the view straight onto it
  await page
    .getByTestId("viewcube-front")
    .click({ position: { x: 20, y: 20 } });
  await expect(page.getByTestId("rotate-lock")).toBeVisible({ timeout: 5000 });
  await page.getByTestId("rotate-lock").click();
  const box = await canvasBox(page);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 90, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  // still aligned because rotation is locked
  await expect(page.getByTestId("rotate-lock")).toBeVisible();
  await page.getByTestId("rotate-lock").click(); // unlock
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 90, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("rotate-lock")).toHaveCount(0, {
    timeout: 5000,
  });
  // the other styles render
  for (const st of ["north", "combo", "axes"]) {
    await page.getByTestId("compass-style-switch").click();
    await expect(compass).toHaveAttribute(
      "data-style",
      st === "north" ? "north" : st === "combo" ? "combo" : "axes",
    );
  }
});

test("removing the model also removes its measurements", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({
    timeout: 20_000,
  });
  await page.waitForTimeout(1500);
  await main(page)
    .getByRole("button", { name: "Measure", exact: true })
    .click();
  const b = await canvasBox(page);
  for (const [fx, fy] of [
    [0.45, 0.5],
    [0.55, 0.52],
  ]) {
    await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy);
    await page.waitForTimeout(250);
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
    await page.waitForTimeout(250);
  }
  await page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ }).click();
  await expect(
    page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/).first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /^Files/ })
    .first()
    .click();
  await page.getByTitle("Remove model").first().click();
  await page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ }).click();
  await expect(page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/)).toHaveCount(0);
  // and they come back with it
  await page.getByTestId("model-undo-remove").click();
  await expect(page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/).first()).toBeVisible();
});

test("setting the scale of a drawing by hand leaves the measurements of the other files alone", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await main(page).getByRole("button", { name: "Measure", exact: true }).click();
  const b = await canvasBox(page);
  for (const [fx, fy] of [
    [0.45, 0.5],
    [0.55, 0.52],
  ]) {
    await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy);
    await page.waitForTimeout(250);
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
    await page.waitForTimeout(250);
  }
  const tab = () => page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ });
  const value = page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/);
  await tab().click();
  await expect(value.first()).toBeVisible();
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByText("plan.pdf").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("complementary").getByRole("button", { name: /^Files/ }).click();
  await page.getByTestId("scale-control-toggle").click();
  await page.getByLabel("Scale denominator").fill("100");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.getByTestId("scale-control")).toContainText("1:100");
  await tab().click();
  await expect(value.first()).toBeVisible();
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("kubiro_measurements") || "{}")).length)).toBe(1);
});

test("measurements come back when the same file is opened again", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await main(page).getByRole("button", { name: "Measure", exact: true }).click();
  const b = await canvasBox(page);
  for (const [fx, fy] of [
    [0.45, 0.5],
    [0.55, 0.52],
  ]) {
    await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy);
    await page.waitForTimeout(250);
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
    await page.waitForTimeout(250);
  }
  const tab = () => page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ });
  const value = page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/);
  await tab().click();
  await expect(value.first()).toBeVisible();
  const first = (await value.first().innerText()).trim();
  const stored = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("kubiro_measurements") || "{}")));
  await expect.poll(async () => (await stored()).length).toBe(1);
  // closing the file and opening it again brings the measurement back, with the same length
  await page.getByRole("button", { name: /^Files/ }).first().click();
  await page.getByTitle("Remove model").first().click();
  await tab().click();
  await expect(value).toHaveCount(0);
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await tab().click();
  await expect(value.first()).toBeVisible({ timeout: 10_000 });
  expect((await value.first().innerText()).trim()).toBe(first);
  // a measurement deleted by the user does not come back
  await page.getByRole("button", { name: /^Clear/ }).first().click();
  await expect(value).toHaveCount(0);
  await expect.poll(stored).toEqual([]);
});

test("a measurement leaves with its own file even when another file overlaps it", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await main(page).getByRole("button", { name: "Measure", exact: true }).click();
  const b = await canvasBox(page);
  for (const [fx, fy] of [[0.45, 0.5], [0.55, 0.52]]) {
    await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy);
    await page.waitForTimeout(250);
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
    await page.waitForTimeout(250);
  }
  await page.setInputFiles("input[type=file]", "tests/fixtures/box.stl");
  await expect(page.getByText("box.stl").first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: /^Files/ }).first().click();
  await page.getByTitle("Remove model").first().click(); // red-box.glb (first in the list)
  await page.getByRole("complementary").getByRole("button", { name: /^Measure( \d+)?$/ }).click();
  await expect(page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/)).toHaveCount(0);
});

test("switching between orbit and walk and dragging causes no errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  const b = await canvasBox(page);
  const drag = async () => {
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 120, b.y + b.height / 2 + 40, { steps: 5 });
    await page.mouse.up();
  };
  await page.getByRole("button", { name: /WASD Walk/ }).click();
  await drag();
  await page.getByRole("button", { name: /Orbit/ }).first().click();
  await drag();
  expect(errors).toEqual([]);
});

test("?open=<link> downloads a public file and shows it; blocked links give a clear message", async ({ page }) => {
  const fs = await import("node:fs");
  const body = fs.readFileSync("tests/fixtures/box.stl");
  await page.route("https://files.example.com/**", (route) =>
    route.fulfill({ status: 200, body, headers: { "access-control-allow-origin": "*", "content-type": "model/stl" } }),
  );
  await page.route("https://blocked.example.com/**", (route) => route.abort());
  // a link to a host other than Drive/Dropbox/OneDrive asks first and names the host
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d.accept();
  });
  await openApp(page, "/?open=" + encodeURIComponent("https://files.example.com/shared/box.stl"));
  await expect(page.getByText("box.stl").first()).toBeVisible({ timeout: 30_000 });
  expect(page.url()).not.toContain("open=");
  expect(asked.join(" ")).toContain("files.example.com");
  // a link the browser cannot fetch
  await openApp(page, "/?open=" + encodeURIComponent("https://blocked.example.com/x.ifc"));
  await expect(page.getByText(/did not allow the browser/)).toBeVisible({ timeout: 15_000 });
});

test("cloud link dialog builds a Kubiro link and warns when Drive has no key", async ({ page }) => {
  await page.getByTestId("cloud-button").click();
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz_-0123";
  await page.getByTestId("cloud-share-input").fill(`https://drive.google.com/file/d/${id}/view?usp=sharing`);
  const link = await page.getByTestId("cloud-kubiro-link").inputValue();
  expect(link).toContain("?open=");
  const params = new URL(link).searchParams;
  expect(params.get("open")).toBe(`https://drive.google.com/file/d/${id}/view?usp=sharing`);
  expect(params.get("lang")).toBe("en");
  await page.getByTestId("cloud-copy").click();
  await expect(page.getByTestId("cloud-copy")).toContainText(/copied|blocked|Copy/);
  await page.getByTestId("cloud-open-input").fill(`https://drive.google.com/open?id=${id}`);
  await expect(page.getByText(/no Google Drive key/)).toBeVisible();
  await page.getByTestId("cloud-open-input").fill(`https://drive.google.com/drive/folders/${id}?usp=sharing`);
  await expect(page.getByText(/no Google Drive key/)).toBeVisible();
  await expect(page.getByText(/folders work too/)).toBeVisible();
  await page.getByTestId("cloud-share-input").fill("javascript:alert(1)");
  await expect(page.getByText("This is not a valid http(s) link.").first()).toBeVisible();
});

test("the automatic framing after a load does not override a view the user has set meanwhile", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const read = () => page.locator("main canvas").first().evaluate((c) => c.dataset.camDist ?? "");
  await page.setInputFiles("input[type=file]", "tests/fixtures/layers.dxf");
  const box = await canvasBox(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // zoom in the moment the canvas takes the wheel: from then on the view is the user's
  const before = await read();
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, -400);
      await page.waitForTimeout(50);
      return (await read()) !== before;
    }, { timeout: 30_000 })
    .toBe(true);
  await cameraAtRest(page);
  const dist = Number(await read());
  await page.waitForTimeout(3000);
  expect(Number(await read())).toBeCloseTo(dist, 3);
});

test("measuring still finds drawing lines after zooming in a lot (pick radius follows the drawing depth)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/layers.dxf");
  await expect(page.getByText("layers.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await fitView(page);
  const [x, y] = await at(page, 380, 400);
  await page.mouse.move(x, y);
  for (let i = 0; i < 12; i++) {
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(800);
  await main(page)
    .getByRole("button", { name: "Measure", exact: true })
    .click();
  // somewhere along the screen the outline must be found: scan a horizontal band
  let found = false;
  const b = await canvasBox(page);
  for (let px = b.x + 20; px < b.x + b.width - 20 && !found; px += 12) {
    await page.mouse.move(px, b.y + b.height / 2);
    await page.waitForTimeout(40);
    found =
      (await page
        .getByText("Move mouse onto the model surface to measure")
        .count()) === 0;
  }
  expect(found).toBe(true);
});

test("a text PDF opens in the document panel; a plan opens as a drawing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  // a model of the user is open: the document comes next to it (alone it fills the window, see pdfdoc.spec.ts)
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/spec.pdf");
  await expect(page.getByTestId("doc-panel")).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByTestId("doc-panel").getByText("spec.pdf").first(),
  ).toBeVisible();
  // pdf.js page view with selectable text
  await expect(page.locator(".textLayer").first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId("doc-panel").getByText("/ 2")).toBeVisible({
    timeout: 20_000,
  });
  // not a model
  await expect(page.getByText("spec.pdf · p.")).toHaveCount(0);
  // the panel takes room from the viewport instead of covering it
  const canvas = await canvasBox(page);
  const panel = await page.getByTestId("doc-panel").boundingBox();
  expect(canvas.x + canvas.width).toBeLessThanOrEqual(panel!.x + 2);
  // override: open it as a drawing instead
  await page.getByRole("button", { name: "Open as drawing" }).click();
  await expect(page.getByTestId("doc-panel").getByText("spec.pdf")).toHaveCount(
    0,
    { timeout: 20_000 },
  );
  // the pages sit in one collapsed entry: open it to reach the per-page controls
  await page.getByTestId("pdf-group-toggle").click({ timeout: 30_000 });
  await expect(page.getByTestId("scale-control").first()).toBeVisible({
    timeout: 30_000,
  });
});

test("a plan PDF is visible right after opening (camera frames the drawing)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForTimeout(4000);
  const dist = await page.evaluate(() => {
    const c = document.querySelector("canvas")!.dataset;
    return [parseFloat(c.camDist!), parseFloat(c.camHeight!)];
  });
  // top view straight above the drawing: distance to the target equals the camera height (drawing at y ~ 0)
  expect(Math.abs(dist[0] - dist[1])).toBeLessThan(
    Math.max(0.5, dist[1] * 0.25),
  );
});

test("jumping to an issue whose file is not open names the file to open", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/layers.dxf");
  await expect(page.getByText("layers.dxf").first()).toBeVisible({ timeout: 30_000 });
  await fitView(page);
  const edge = await page.evaluate(async () => {
    const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro;
    const [m] = (await k.run("kubiro.models")) as { box: { min: number[]; max: number[] } }[];
    const { min, max } = m.box;
    return (await k.run("kubiro.project", { point: [min[0], (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] })) as { x: number; y: number } | null;
  });
  const cbox = await canvasBox(page);
  for (const dx of [0, 1, -1, 2, -2]) {
    await page.mouse.click(cbox.x + edge!.x + dx, cbox.y + edge!.y);
    await page.waitForTimeout(100);
    if ((await page.getByText("Bounding Box").count()) > 0) break;
  }
  await expect(page.getByText("Bounding Box").first()).toBeVisible();
  await page.getByRole("complementary").getByRole("button", { name: /^Issues/ }).click();
  await page.getByTestId("issue-new").click();
  await page.getByLabel("Title").fill("Edge issue");
  await page.getByTestId("issue-create-submit").click();
  await expect(page.getByTestId("issue-item")).toHaveCount(1);
  await page.getByRole("button", { name: /^Files/ }).first().click();
  await page.getByTitle("Remove model").first().click();
  await page.getByRole("complementary").getByRole("button", { name: /^Issues/ }).click();
  await page.getByTestId("issue-item").getByRole("button", { name: "Edge issue" }).click();
  await expect(page.getByText(/layers\.dxf, which is not open/)).toBeVisible();
});

test("BCF: create an issue on a drawing, export, delete, import and jump back (selection restored)", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/layers.dxf");
  await expect(page.getByText("layers.dxf").first()).toBeVisible({
    timeout: 30_000,
  });
  await fitView(page);
  // select the outline's left edge: its screen position comes from the model (projected), not from fixed pixels,
  // so it does not depend on how an engine frames the drawing
  const edge = await page.evaluate(async () => {
    const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro;
    const [m] = (await k.run("kubiro.models")) as { box: { min: number[]; max: number[] } }[];
    const { min, max } = m.box;
    const p = [min[0], (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    return (await k.run("kubiro.project", { point: p })) as { x: number; y: number } | null;
  });
  expect(edge, "the outline's left edge is on screen").not.toBeNull();
  const cbox = await canvasBox(page);
  let selected = false;
  for (const dx of [0, 1, -1, 2, -2]) {
    await page.mouse.click(cbox.x + edge!.x + dx, cbox.y + edge!.y);
    await page.waitForTimeout(100);
    if ((await page.getByText("Bounding Box").count()) > 0) {
      selected = true;
      break;
    }
  }
  expect(selected).toBe(true);
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Issues/ })
    .click();
  await page.getByTestId("issue-new").click();
  await page.getByLabel("Title").fill("Wall edge is wrong");
  await page.getByTestId("issue-create-submit").click();
  await expect(page.getByTestId("issue-item")).toHaveCount(1);
  await expect(
    page.getByTestId("issue-item").getByText("Wall edge is wrong"),
  ).toBeVisible();

  // export (BCF 2.1)
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("bcf-export").click(),
  ]);
  const file = testInfo.outputPath("issues.bcfzip");
  await download.saveAs(file);

  // delete it, then import the file again
  await page
    .getByTestId("issue-item")
    .getByRole("button", { name: "Wall edge is wrong" })
    .click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId("issue-item")).toHaveCount(0);
  await page.getByTestId("bcf-file-input").setInputFiles(file);
  await expect(page.getByTestId("issue-item")).toHaveCount(1);

  // deselect, go back to the issue: its view and selected object come back
  await page.keyboard.press("Escape");
  await expect(page.getByText("Bounding Box")).toHaveCount(0);
  await page
    .getByTestId("issue-item")
    .getByRole("button", { name: "Wall edge is wrong" })
    .click();
  await expect(page.getByText("Bounding Box").first()).toBeVisible({
    timeout: 10_000,
  });
});

// Revit (.rvt) beta: the rvt-rs WASM runs in a worker. The fixture is a synthetic file (Apache-2.0, from
// rvt-rs' own generator) with no geometry, so the viewer must explain it instead of failing silently.
test("rvt file without geometry shows a clear beta message", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles(
    "input[type=file]",
    "tests/fixtures/synthetic-2024.rvt",
  );
  await expect(page.getByText(/no 3D geometry could be decoded/)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText(/export IFC from Revit/).first()).toBeVisible();
});

test("a non-Revit file named .rvt is reported as unreadable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", {
    name: "fake.rvt",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("this is not a revit file at all, just text"),
  });
  await expect(page.getByText(/not a readable Revit project file/)).toBeVisible(
    { timeout: 60_000 },
  );
});

test("wheel zoom never gets stuck close to the model (zoom out recovers quickly)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/box.ply");
  await expect(page.getByText("box.ply").first()).toBeVisible({
    timeout: 30_000,
  });
  await fitView(page);
  const [x, y] = await at(page, 500, 400);
  await page.mouse.move(x, y);
  const dist = () =>
    page.evaluate(() => parseFloat(document.querySelector("canvas")!.dataset.camDist!));
  for (let i = 0; i < 60; i++) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(400);
  const close = await dist();
  for (let i = 0; i < 14; i++) {
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(400);
  expect(await dist()).toBeGreaterThan(close * 2);
});

test("modules see the length unit a file states: IFC project units, a drawing's INSUNITS, glTF", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const modelsOf = () =>
    page.evaluate(async () => {
      const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro;
      return (await k.run("kubiro.models")) as { fileName: string; lengthUnit?: number }[];
    });
  const unitOf = async (fixture: string) => {
    await page.setInputFiles("input[type=file]", `tests/fixtures/${fixture}`);
    await expect(page.getByText(fixture).first()).toBeVisible({ timeout: 30_000 });
    // the module list follows the viewer's own list a moment later
    await expect.poll(async () => (await modelsOf()).some((m) => m.fileName === fixture), { timeout: 15_000 }).toBe(true);
    const m = (await modelsOf()).find((x) => x.fileName === fixture)!;
    return "lengthUnit" in m ? m.lengthUnit : "absent";
  };
  expect(await unitOf("geo.ifc")).toBe(1);
  expect(await unitOf("geo_mm.ifc")).toBeCloseTo(0.001, 6);
  expect(await unitOf("layers.dxf")).toBe(1); // $INSUNITS 6 = metres
  expect(await unitOf("annotated.dxf")).toBeCloseTo(0.001, 6); // $INSUNITS 4 = millimetres
  expect(await unitOf("red-box.glb")).toBe(1);
  expect(await unitOf("two-boxes.obj"), "OBJ states no unit").toBe("absent");
});

test("modules can set the camera: it lands where it was asked to, and a bad request moves nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/two-boxes.obj");
  await expect(page.getByText("two-boxes.obj").first()).toBeVisible({ timeout: 30_000 });
  await afterFraming(page);
  const run = (name: string, args?: object) =>
    page.evaluate(
      async ([n, a]) => {
        const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro;
        try {
          return { ok: await k.run(n, (a ?? undefined) as object | undefined) };
        } catch (e) {
          return { error: String((e as Error).message) };
        }
      },
      [name, args ?? null] as [string, object | null],
    );
  type Cam = { position: number[]; target: number[] };
  const cam = async () => ((await run("kubiro.camera")) as { ok: Cam }).ok;
  const position = [12, 7, -9];
  const target = [1, 0.5, 0];
  expect(await run("kubiro.setCamera", { position, target })).toEqual({ ok: { ok: true } });
  await cameraAtRest(page);
  const c = await cam();
  for (let i = 0; i < 3; i++) {
    expect(c.position[i]).toBeCloseTo(position[i], 1);
    expect(c.target[i]).toBeCloseTo(target[i], 1);
  }
  for (const bad of [{ position: [1, 2, NaN], target }, { position: [1, 2], target }, { position: target, target }]) {
    const r = (await run("kubiro.setCamera", bad)) as { error?: string };
    expect(r.error, JSON.stringify(bad)).toBeTruthy();
  }
  await cameraAtRest(page);
  const after = await cam();
  for (let i = 0; i < 3; i++) expect(after.position[i]).toBeCloseTo(c.position[i], 3);
});

test("STEP assembly structure shows up as layers (parts as categories, assembly as level)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/assembly.step");
  await expect(page.getByText("assembly.step").first()).toBeVisible({
    timeout: 30_000,
  });
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Layers \d/ })
    .click();
  const side = page.getByRole("complementary");
  await expect(side.getByText("Post", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(side.getByText("Rail", { exact: true })).toBeVisible();
  await expect(side.getByText("Fence", { exact: true })).toBeVisible();
});

test("pages of one multi-page PDF are grouped under a single entry that can be removed at once", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/spec.pdf");
  await expect(page.getByTestId("doc-panel")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Open as drawing" }).click();
  const group = page.getByTestId("pdf-group");
  await expect(group).toHaveCount(1, { timeout: 30_000 });
  await expect(group.getByText("spec.pdf").first()).toBeVisible();
  await expect(group.getByText(/2 pages/)).toBeVisible();
  // collapsed: the per-page entries are hidden
  await expect(page.getByText("spec.pdf · p.2")).toHaveCount(0);
  await page.getByTestId("pdf-group-toggle").click();
  await expect(page.getByText("spec.pdf · p.2")).toBeVisible();
  await page.getByTestId("pdf-group-remove").click();
  await expect(page.getByTestId("pdf-group")).toHaveCount(0);
  await expect(page.getByText("spec.pdf · p.1")).toHaveCount(0);
});

test("property search finds elements, lists them, selects one and can isolate the results", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/assembly.step");
  await expect(page.getByText("assembly.step").first()).toBeVisible({
    timeout: 30_000,
  });
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Search/ })
    .click();
  await page.getByTestId("search-input").fill("post");
  await expect(page.getByTestId("search-count")).toContainText("2 matching");
  await expect(page.getByTestId("search-result")).toHaveCount(2);
  await page.getByTestId("search-input").fill("format=step rail");
  await expect(page.getByTestId("search-result")).toHaveCount(1);
  await page.getByTestId("search-isolate").check();
  await page.getByTestId("search-result").first().click();
  await expect(page.getByText("Bounding Box").first()).toBeVisible({ timeout: 10_000 });
  await page.getByTestId("search-input").fill("nothing-like-this");
  await expect(page.getByTestId("search-count")).toContainText("No element");
});

test("section box: toggles, sliders move the faces and the model is clipped", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/assembly.step");
  await expect(page.getByText("assembly.step").first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole("button", { name: "Section", exact: true }).click();
  await page.getByTestId("section-box-toggle").click();
  const controls = page.getByTestId("section-box-controls");
  await expect(controls).toBeVisible();
  const before = await controls.innerText();
  const sliders = controls.locator("input[type=range]");
  // X "from" slider far to the right: the box shrinks from that side
  await sliders.nth(0).fill(String(await sliders.nth(0).getAttribute("max")));
  await expect.poll(async () => controls.innerText()).not.toBe(before);
  await page.getByTestId("section-box-toggle").click();
  await expect(controls).toHaveCount(0);
});

test("IFC4 map conversion is shown, and the coordinate readout follows the cursor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/geo.ifc");
  await expect(page.getByText("geo.ifc").first()).toBeVisible({
    timeout: 30_000,
  });
  const info = page.getByTestId("georef-info");
  await expect(info).toContainText("EPSG:23700");
  await expect(info).toContainText("650000.50");
  await page.waitForTimeout(2000);
  await page.getByTestId("coords-toggle").click();
  const box = await canvasBox(page);
  let found = false;
  for (let y = 0.3; y < 0.8 && !found; y += 0.05) {
    for (let x = 0.3; x < 0.8 && !found; x += 0.05) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      await page.waitForTimeout(140);
      found = (await page.getByTestId("coords-readout").count()) > 0;
    }
  }
  expect(found).toBe(true);
  await expect(page.getByTestId("coords-readout")).toContainText(/E 6[45]\d{4}\./);
});

test("shared view link: copy it, open it in a new tab, load the file and the view is applied", async ({
  browser,
}) => {
  // WebKit knows no clipboard permissions, so the copy is caught in the page instead of read back from the system
  const context = await browser.newContext({ viewport: { width: 1400, height: 800 } });
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "clipboard", {
      configurable: true,
      get: () => ({
        writeText: async (t: string) => {
          (window as unknown as { __copied: string }).__copied = t;
        },
        readText: async () => (window as unknown as { __copied?: string }).__copied ?? "",
      }),
    });
  });
  const page = await context.newPage();
  await openApp(page);
  await page.setInputFiles("input[type=file]", "tests/fixtures/assembly.step");
  await expect(page.getByText("assembly.step").first()).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForTimeout(1500);
  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Views/ })
    .click();
  await page.getByTestId("view-link-copy").click();
  await expect(page.getByTestId("info-toast")).toContainText("View link copied");
  const link = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? "");
  expect(link).toContain("#v=");

  const page2 = await context.newPage();
  await openApp(page2, link); // the second tab starts beside the first one: wait for the app, then look for its notice
  // links carry no file names by default: the notice asks to load the same files (or the view is already applied)
  await expect(page2.getByTestId("info-toast")).toContainText(/Load the same files|Shared view applied/, {
    timeout: 30_000, // a second page of the app has to start first, slower on a busy runner
  });
  if ((await page2.getByText("assembly.step").count()) === 0) {
    await page2.setInputFiles("input[type=file]", "tests/fixtures/assembly.step");
  }
  await expect(page2.getByTestId("info-toast")).toContainText("Shared view applied", {
    timeout: 20_000,
  });
  await context.close();
});

test("orthographic projection: parallel view keeps selection, zoom and the model in view; back to perspective", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/assembly.step");
  await expect(page.getByText("assembly.step").first()).toBeVisible({
    timeout: 30_000,
  });
  await fitView(page);
  const dist = () =>
    page.evaluate(() => parseFloat(document.querySelector("canvas")!.dataset.camDist!));
  const before = await dist();
  await page.getByTestId("projection-toggle").click();
  await page.waitForTimeout(800);
  // parallel view = camera far back with a very narrow field of view
  expect(await dist()).toBeGreaterThan(before * 20);
  // selecting still works in the parallel view
  const box = await canvasBox(page);
  let selected = false;
  for (let y = 0.3; y < 0.8 && !selected; y += 0.04) {
    for (let x = 0.3; x < 0.8 && !selected; x += 0.04) {
      await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
      await page.waitForTimeout(80);
      selected = (await page.getByText("Bounding Box").count()) > 0;
    }
  }
  expect(selected).toBe(true);
  // zooming works and never loses the model (the camera does not run into the content)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(500);
  const inOrtho = await dist();
  expect(inOrtho).toBeGreaterThan(0);
  await page.getByTestId("projection-toggle").click();
  await page.waitForTimeout(800);
  expect(await dist()).toBeLessThan(inOrtho / 5);
});

test("map conversion of a millimetre IFC is shown in metres", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  // project unit mm, no MapUnit on the CRS: Eastings etc. are in mm in the file
  await page.setInputFiles("input[type=file]", "tests/fixtures/geo_mm.ifc");
  const info = page.getByTestId("georef-info");
  await expect(info).toContainText("650000.50", { timeout: 30_000 });
  await expect(info).toContainText("240000.25");
  await expect(info).toContainText("H 105.50");
});

test("?lang= opens the app in that language for the visit only; an explicit pick is remembered and wins", async ({ page }) => {
  await openApp(page, "/?lang=hu");
  await expect(page.getByRole("button", { name: "Minta projekt betöltése" })).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => localStorage.getItem("kubiro_lang_user"))).toBeNull();
  // without the parameter the default is English again
  await openApp(page);
  await expect(page.getByRole("button", { name: "Load Sample Project" })).toBeVisible({ timeout: 20_000 });
  // an explicit pick in the header is stored and beats a link's language
  await page.getByRole("button", { name: "HU", exact: true }).click();
  await expect(page.getByRole("button", { name: "Minta projekt betöltése" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("kubiro_lang_user"))).toBe("hu");
  await openApp(page, "/?lang=en");
  await expect(page.getByRole("button", { name: "Minta projekt betöltése" })).toBeVisible({ timeout: 20_000 });
});

test("copy buttons show what happened and stay real buttons", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined); // WebKit has no such permissions
  await page.getByTestId("cloud-button").click();
  await page.getByTestId("cloud-share-input").fill("https://example.com/files/model.ifc");
  await page.getByTestId("cloud-copy").click();
  await expect(page.getByTestId("cloud-copy")).toHaveAttribute("data-copy-state", "copied");
  await expect(page.getByTestId("cloud-copy")).toContainText("Copied!");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("open=");
  // back to the normal label after a moment
  await expect(page.getByTestId("cloud-copy")).toHaveAttribute("data-copy-state", "idle", { timeout: 5_000 });
});

for (const [w, h] of [
  [1280, 800],
  [1440, 900],
  [1470, 956],
] as const) {
  for (const lang of ["en", "hu"]) {
    test(`laptop screen ${w}x${h} (${lang}): toolbar, header and side panel fit without hidden parts`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openApp(page, "/?lang=" + lang);
      await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(500);
      const m = await page.evaluate(() => {
        const dock = document.querySelector('[data-testid="main-dock"]') as HTMLElement;
        return { dockScroll: dock.scrollWidth, dockClient: dock.clientWidth, page: document.documentElement.scrollWidth, win: window.innerWidth };
      });
      expect(m.dockScroll).toBeLessThanOrEqual(m.dockClient + 1);
      expect(m.page).toBeLessThanOrEqual(m.win);
      await expect(page.getByTestId("dock-scroll-right")).toHaveCount(0);
      // the compact toolbar keeps names for assistive tech and tooltips
      await expect(page.getByRole("button", { name: /^(Edges|Élek)$/ })).toBeVisible();
    });
  }
}

test("a toolbar that cannot fit shows fade arrows instead of silently scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 800 });
  await openApp(page, "/?lang=en");
  await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("dock-scroll-right")).toBeVisible();
  await page.getByTestId("dock-scroll-right").click();
  await expect(page.getByTestId("dock-scroll-left")).toBeVisible({ timeout: 5_000 });
});

test("opening a ?open= link shows the download full screen and never loads the sample project", async ({ page }) => {
  const fs = await import("node:fs");
  const body = fs.readFileSync("tests/fixtures/box.stl");
  await page.route("https://files.example.com/**", async (route) => {
    await new Promise((r) => setTimeout(r, 6000));
    await route.fulfill({ status: 200, body, headers: { "access-control-allow-origin": "*", "content-type": "model/stl" } });
  });
  page.on("dialog", (d) => void d.accept());
  await openApp(page, "/?open=" + encodeURIComponent("https://files.example.com/shared/box.stl"));
  const overlay = page.getByTestId("cloud-progress");
  await expect(overlay).toBeVisible({ timeout: 15_000 });
  // full-screen loading card, not the small bar at the bottom
  const box = await overlay.boundingBox();
  expect(box?.width).toBeGreaterThan(600);
  await expect(page.getByText("box.stl").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByText("01_Epiteszet_Irodahaz.ifc")).toHaveCount(0);
});

test("running clash detection again keeps the camera where the user left it", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("complementary").getByRole("button", { name: /^Clash/ }).click();
  const cam = () =>
    page.evaluate(() => {
      const c = document.querySelector("canvas")!;
      return `${c.dataset.camDist}|${c.dataset.camHeight}`;
    });
  const [x, y] = await at(page, 600, 400);
  await page.mouse.move(x, y);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, -150);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(800);
  const before = await cam();
  for (let run = 0; run < 2; run++) {
    await page.getByRole("button", { name: /Run clash detection|Run/i }).first().click();
    await expect(page.getByRole("button", { name: /Run clash detection|Run/i }).first()).toBeEnabled({ timeout: 60_000 });
    await page.waitForTimeout(1500);
  }
  expect(await cam()).toBe(before);
});

test("a model opened from disk is not copied into the browser unless the user opts in", async ({ page }) => {
  await page.evaluate(() => sessionStorage.setItem("e2e_default_storage", "1"));
  await reloadApp(page);
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  await page.getByText("Storage", { exact: true }).click();
  await expect(page.getByTestId("storage-panel")).toContainText("0 ×");
  await expect(page.getByTestId("keep-models")).not.toBeChecked();
  await reloadApp(page);
  await expect(page.getByText("red-box.glb")).toHaveCount(0);
  // opting in keeps the bytes and the model survives a reload
  await page.getByText("Storage", { exact: true }).click();
  await page.getByTestId("keep-models").check();
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  await reloadApp(page);
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
});

test("saving a cloud-opened model to the computer removes the browser copy", async ({ page }) => {
  const fs = await import("node:fs");
  const body = fs.readFileSync("tests/fixtures/box.stl");
  await page.route("https://files.example.com/**", (route) =>
    route.fulfill({ status: 200, body, headers: { "access-control-allow-origin": "*", "content-type": "model/stl" } }),
  );
  await page.addInitScript(() => {
    // no File System Access API: the plain download path
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
  page.on("dialog", (d) => void d.accept());
  await openApp(page, "/?open=" + encodeURIComponent("https://files.example.com/shared/box.stl"));
  await expect(page.getByText("box.stl").first()).toBeVisible({ timeout: 30_000 });
  await page.getByText("Storage", { exact: true }).click();
  await expect(page.getByTestId("cloud-stored-item")).toContainText("box.stl", { timeout: 15_000 });
  const download = page.waitForEvent("download");
  await page.getByTestId("model-download").first().click();
  await download;
  await expect(page.getByTestId("info-toast")).toContainText("Downloaded");
  await expect(page.getByTestId("cloud-stored-item")).toHaveCount(0, { timeout: 10_000 });
  await reloadApp(page);
  await expect(page.getByText("box.stl")).toHaveCount(0);
});

test("a model referenced by file handle waits for permission and is kept until it is reopened", async ({ page }) => {
  // a real FileSystemFileHandle from the origin-private file system stands in for a file picked on the computer
  await page.evaluate(() => sessionStorage.setItem("e2e_default_storage", "1"));
  await page.addInitScript(() => {
    const w = window as unknown as { showOpenFilePicker: () => Promise<unknown[]> };
    w.showOpenFilePicker = async () => {
      const dir = await navigator.storage.getDirectory();
      return [await dir.getFileHandle("red-box.glb")];
    };
    if (sessionStorage.getItem("e2e_perm") === "prompt") {
      const proto = (window as unknown as { FileSystemHandle: { prototype: Record<string, unknown> } }).FileSystemHandle.prototype;
      proto.queryPermission = async () => "prompt";
      proto.requestPermission = async () => "granted";
    }
  });
  await reloadApp(page);
  const fs = await import("node:fs");
  const bytes = [...fs.readFileSync("tests/fixtures/red-box.glb")];
  await page.evaluate(async (b) => {
    const dir = await navigator.storage.getDirectory();
    const h = await dir.getFileHandle("red-box.glb", { create: true });
    const wr = await h.createWritable();
    await wr.write(new Uint8Array(b));
    await wr.close();
  }, bytes);
  await page.getByRole("button", { name: /Open Model/ }).first().click();
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  await page.getByText("Storage", { exact: true }).click();
  await expect(page.getByTestId("disk-model-item")).toContainText("red-box.glb");
  // permission granted (as for OPFS): restored without asking
  await reloadApp(page);
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  // permission has to be asked again: a Reopen bar, and the reference survives reloads until the user clicks it
  await page.evaluate(() => sessionStorage.setItem("e2e_perm", "prompt"));
  for (let i = 0; i < 2; i++) {
    await reloadApp(page);
    await expect(page.getByTestId("reopen-bar")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("reopen-bar")).toContainText("1");
  }
  // the empty workspace card offers the same action first
  await expect(page.getByRole("complementary").getByTestId("reopen-prompt-button")).toBeVisible();
  await expect(page.getByRole("main").getByTestId("reopen-prompt-button")).toBeVisible();
  await page.getByRole("main").getByTestId("reopen-prompt-button").click();
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("reopen-bar")).toHaveCount(0);
  await expect(page.getByTestId("reopen-prompt")).toHaveCount(0);
});

test("dropping a file still opens it", async ({ page }) => {
  const fs = await import("node:fs");
  const bytes = Array.from(fs.readFileSync("tests/fixtures/box.stl"));
  await page.waitForSelector("canvas", { timeout: 30_000 });
  await page.evaluate((arr) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(arr)], "box.stl"));
    document.querySelector("canvas")!.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, bytes);
  await expect(page.getByText("box.stl").first()).toBeVisible({ timeout: 30_000 });
});

test("dropping a folder opens the supported files inside it (Chromium handles and the entry fallback)", async ({ page }) => {
  const fs = await import("node:fs");
  const stl = Array.from(fs.readFileSync("tests/fixtures/box.stl"));
  const glb = Array.from(fs.readFileSync("tests/fixtures/red-box.glb"));
  await page.waitForSelector("canvas", { timeout: 30_000 });
  // a real directory handle from the origin-private file system: proj/box.stl, proj/notes.txt, proj/sub/red-box.glb
  await page.evaluate(
    async ([a, b]) => {
      const root = await navigator.storage.getDirectory();
      const proj = await root.getDirectoryHandle("proj", { create: true });
      const put = async (d: FileSystemDirectoryHandle, name: string, bytes: number[]) => {
        const w = await (await d.getFileHandle(name, { create: true })).createWritable();
        await w.write(new Uint8Array(bytes));
        await w.close();
      };
      await put(proj, "box.stl", a);
      await put(proj, "notes.txt", [104, 105]);
      await put(await proj.getDirectoryHandle("sub", { create: true }), "red-box.glb", b);
      await root.getDirectoryHandle("empty", { create: true }).then((e) => put(e, "readme.txt", [104]));
    },
    [stl, glb],
  );
  const dropDir = (name: string, viaHandle: boolean) =>
    page.evaluate(
      async ([n, h]) => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(n as string);
        // the entry API stand-in reads the same directory through its handle
        const toEntry = (d: FileSystemDirectoryHandle): unknown => ({
          isFile: false,
          isDirectory: true,
          name: d.name,
          createReader: () => {
            let done = false;
            return {
              readEntries: async (ok: (e: unknown[]) => void) => {
                if (done) return ok([]);
                done = true;
                const out: unknown[] = [];
                for await (const [cn, c] of (d as unknown as { entries: () => AsyncIterable<[string, FileSystemHandle]> }).entries()) {
                  out.push(
                    c.kind === "directory"
                      ? toEntry(c as FileSystemDirectoryHandle)
                      : { isFile: true, isDirectory: false, name: cn, file: (cb: (f: File) => void) => void (c as FileSystemFileHandle).getFile().then(cb) },
                  );
                }
                ok(out);
              },
            };
          },
        });
        const item = {
          kind: "file",
          webkitGetAsEntry: () => toEntry(dir),
          ...(h ? { getAsFileSystemHandle: async () => dir } : {}),
        };
        const ev = new DragEvent("drop", { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "dataTransfer", { value: { files: [], items: [item] } });
        document.querySelector("canvas")!.dispatchEvent(ev);
      },
      [name, viaHandle],
    );
  await dropDir("proj", true);
  await expect(page.getByText("box.stl").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("notes.txt")).toHaveCount(0);
  // a folder with nothing to open says so
  await dropDir("empty", false);
  await expect(page.getByText("The folder holds no file that Kubiro can open.")).toBeVisible({ timeout: 10_000 });
});

// A project folder that only links to models elsewhere: the browser cannot follow Windows shortcuts, so it says so,
// shows where each one points and offers the file chooser (the desktop app opens them; see desktop.spec.ts).
test("dropping a folder of Windows shortcuts in the browser shows where they point and offers the file chooser", async ({ page }) => {
  await page.waitForSelector("canvas", { timeout: 30_000 });
  const shortcut = Array.from(lnk({ local: "D:\\Projects\\Arch\\arch-model.ifc", unicode: true }));
  await page.evaluate(async (bytes) => {
    const root = await navigator.storage.getDirectory();
    const pkg = await root.getDirectoryHandle("pkg", { create: true });
    for (const [name, data] of [["Arch.lnk", bytes], ["website.url", Array.from(new TextEncoder().encode("[InternetShortcut]\nURL=https://example.com/"))]] as const) {
      const w = await (await pkg.getFileHandle(name, { create: true })).createWritable();
      await w.write(new Uint8Array(data));
      await w.close();
    }
    (window as unknown as { __picks: number }).__picks = 0;
    (window as unknown as { showOpenFilePicker: () => Promise<never> }).showOpenFilePicker = async () => {
      (window as unknown as { __picks: number }).__picks++;
      throw new DOMException("cancelled", "AbortError");
    };
    const dir = await root.getDirectoryHandle("pkg");
    const item = { kind: "file", webkitGetAsEntry: () => ({ isFile: false, isDirectory: true, name: "pkg" }), getAsFileSystemHandle: async () => dir };
    const ev = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "dataTransfer", { value: { files: [], items: [item] } });
    document.querySelector("canvas")!.dispatchEvent(ev);
  }, shortcut);
  const dialog = page.getByTestId("shortcut-dialog");
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog).toContainText("1 Windows shortcut");
  await expect(dialog).toContainText("D:\\Projects\\Arch\\arch-model.ifc");
  await expect(dialog).not.toContainText("website.url"); // a web bookmark is not a model shortcut
  await expect(page.getByText("The folder holds no file that Kubiro can open.")).toHaveCount(0);
  await page.getByTestId("shortcut-pick").click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __picks: number }).__picks)).toBe(1);
});

test("a page next to Kubiro can open a file from its own site, hear the selection and show or hide a model", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const glb = fs.readFileSync("tests/fixtures/red-box.glb");
  await page.route("**/served/red-box.glb", (r) => r.fulfill({ body: glb, contentType: "model/gltf-binary" }));
  let dialogs = 0;
  page.on("dialog", (d) => { dialogs++; void d.dismiss(); });
  await page.evaluate(() => {
    (window as unknown as { __sel: unknown[] }).__sel = [];
    window.addEventListener("kubiro:select", (e) => (window as unknown as { __sel: unknown[] }).__sel.push((e as CustomEvent).detail));
  });
  const run = (name: string, args?: object) =>
    page.evaluate(([n, a]) => (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro.run(n as string, a as object), [name, args]);
  // the start-up (restoring the last session, the sample offer) is over when the empty screen shows
  await expect(page.getByText(/Drag & drop IFC/).first()).toBeVisible({ timeout: 40_000 });
  await run("kubiro.open", { urls: [new URL("/served/red-box.glb", page.url()).href] });
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  expect(dialogs).toBe(0); // an address on Kubiro's own site needs no question
  await page.waitForTimeout(1500);
  // select the box, then clear the selection
  const b = await canvasBox(page);
  await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
  await expect.poll(() => run("kubiro.selection")).not.toBeNull();
  await page.keyboard.press("Escape");
  await expect.poll(() => run("kubiro.selection")).toBeNull();
  const seen = await page.evaluate(() => (window as unknown as { __sel: ({ name: string; modelName: string } | null)[] }).__sel);
  expect(seen.length).toBeGreaterThanOrEqual(2);
  expect(seen[0]?.modelName).toBe("red-box.glb");
  expect(seen[seen.length - 1]).toBeNull();
  // hide and show the model from the page
  const [m] = (await run("kubiro.models")) as { id: string }[];
  expect(await run("kubiro.setVisible", { modelId: m.id, visible: false })).toEqual({ ok: true, matched: 1 });
  await expect.poll(async () => ((await run("kubiro.models")) as { visible: boolean }[])[0].visible).toBe(false);
  await run("kubiro.setVisible", { modelId: m.id, visible: true });
  await expect.poll(async () => ((await run("kubiro.models")) as { visible: boolean }[])[0].visible).toBe(true);
});

test("closing a file that was a clash target does not hide the clashes of the others", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const cube = (x: number) => {
    const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((p) => `v ${p[0] + x} ${p[1]} ${p[2]}`);
    const f = ["f 1 2 3 4", "f 5 8 7 6", "f 1 5 6 2", "f 2 6 7 3", "f 3 7 8 4", "f 4 8 5 1"];
    return Buffer.from([...v, ...f].join("\n"));
  };
  await page.setInputFiles("input[type=file]", [
    { name: "wall.obj", mimeType: "text/plain", buffer: cube(0) },
    { name: "column.obj", mimeType: "text/plain", buffer: cube(0.5) },
    { name: "third.obj", mimeType: "text/plain", buffer: cube(40) },
  ]);
  await expect(page.getByText("third.obj").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /^Files/ }).first().click();
  await page.getByTitle("Remove model").nth(2).click();
  await expect(page.getByText("third.obj")).toHaveCount(0);
  await page.getByRole("complementary").getByRole("button", { name: /^Clash/ }).click();
  await page.getByRole("button", { name: /Run clash detection|Run/i }).first().click();
  await expect(page.getByText("No clashes found with current settings!")).toHaveCount(0, { timeout: 30_000 });
  await expect.poll(() => page.evaluate(async () => {
    const k = (window as unknown as { kubiro: { run: (n: string) => Promise<{ clashes: unknown[] }> } }).kubiro;
    return (await k.run("kubiro.clashes")).clashes.length;
  })).toBeGreaterThan(0);
});

for (const [what, files, left] of [
  ["one of three files", 3, 1],
  ["one of the two files that clash", 2, 0],
] as const) {
  test(`closing ${what} while the clash check runs leaves no clash of the closed file`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    // shifted in every direction: no two faces lie in one plane, and every file clashes with every other
    const cube = (x: number) => {
      const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((p) => `v ${p[0] + x} ${p[1] + x} ${p[2] + x}`);
      const f = ["f 1 2 3 4", "f 5 8 7 6", "f 1 5 6 2", "f 2 6 7 3", "f 3 7 8 4", "f 4 8 5 1"];
      return Buffer.from([...v, ...f].join("\n"));
    };
    const names = ["wall.obj", "column.obj", "beam.obj"].slice(0, files);
    await page.setInputFiles("input[type=file]", names.map((name, i) => ({ name, mimeType: "text/plain", buffer: cube(i * 0.3) })));
    await expect(page.getByText(names[files - 1]).first()).toBeVisible({ timeout: 30_000 });
    const panel = page.getByRole("complementary");
    await panel.getByRole("button", { name: /^Clash/ }).click();
    const runButton = page.getByRole("button", { name: /Run clash detection/i }).first();
    // with several files open the panel proposes one file against another: check all of them against each other
    for (const i of [0, 1]) await panel.locator('select:has(option[value="all"])').nth(i).selectOption("all");
    await expect(runButton).toBeEnabled();
    // The check hands control back when its time slice is over and goes on with a message of its own (the number 0).
    // A clock that jumps ends the first slice at once, and that message is held: the check stands still half way.
    await page.evaluate(() => {
      const post = MessagePort.prototype.postMessage;
      const now = performance.now.bind(performance);
      let jump = 0;
      performance.now = () => now() + (jump += 1000);
      MessagePort.prototype.postMessage = function (this: MessagePort, ...a: [unknown]) {
        if (a[0] !== 0) return post.apply(this, a as never);
        performance.now = now;
        (window as unknown as { __goOn: () => void }).__goOn = () => {
          MessagePort.prototype.postMessage = post;
          post.call(this, 0);
        };
      } as never;
    });
    await runButton.click();
    await expect(page.getByRole("button", { name: /Cancel/ }).first()).toBeVisible();
    await panel.getByRole("button", { name: /^Files/ }).first().click();
    await page.getByTitle("Remove model").first().click();
    await expect(page.getByTitle("Remove model")).toHaveCount(files - 1);
    await page.evaluate(() => (window as unknown as { __goOn: () => void }).__goOn());
    await panel.getByRole("button", { name: /^Clash/ }).click();
    await expect(runButton).toBeEnabled({ timeout: 30_000 });
    const run = (name: string) => page.evaluate((n) => (window as unknown as { kubiro: { run: (n: string) => Promise<unknown> } }).kubiro.run(n), name);
    const open = ((await run("kubiro.models")) as { id: string }[]).map((m) => m.id);
    const { clashes } = (await run("kubiro.clashes")) as { clashes: { a: { modelId: string }; b: { modelId: string } }[] };
    expect(clashes).toHaveLength(left);
    for (const c of clashes) expect([open.includes(c.a.modelId), open.includes(c.b.modelId)]).toEqual([true, true]);
    // nothing was checked without the closed file: "not run", not "no clashes"
    if (left === 0) await expect(page.getByText("No clashes found with current settings!")).toHaveCount(0);
  });
}

test("clash markers are merged into a few objects however many clashes there are", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("complementary").getByRole("button", { name: /^Clash/ }).click();
  await page.getByRole("button", { name: /Run clash detection|Run/i }).first().click();
  await expect(page.getByRole("button", { name: /Run clash detection|Run/i }).first()).toBeEnabled({ timeout: 60_000 });
  await page.waitForTimeout(800);
  const n = await page.evaluate(() => Number(document.querySelector("canvas")!.dataset.clashObjects ?? "0"));
  expect(n).toBeLessThanOrEqual(4);
});

test("problem report dialog: nothing included by surprise, preview shows exactly what would be sent", async ({ page }) => {
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Controls|Help/ }).first().click();
  await page.getByTestId("perf-overlay-toggle").check();
  await expect(page.getByTestId("perf-overlay")).toBeVisible();
  await page.getByTestId("open-report").click();
  const preview = page.getByTestId("report-preview");
  await expect(preview).toHaveValue(/Kubiro: v/);
  await expect(preview).toHaveValue(/Models loaded: \d+/);
  await expect(preview).not.toHaveValue(/\.ifc:/); // sample file names stay out by default
  await expect(page.getByTestId("report-issue")).toHaveAttribute("href", /github\.com\/niricaco\/Kubiro\/issues\/new/);
});

test("loading several files keeps going when the tab is in the background", async ({ page }) => {
  // a hidden tab gets no animation frames and timers of at least a second: the loader must not depend on either
  await page.addInitScript(() => {
    const st = window.setTimeout.bind(window);
    (window as any).setTimeout = (f: TimerHandler, d?: number, ...a: unknown[]) => st(f, Math.max(d ?? 0, 1000), ...a);
    window.requestAnimationFrame = () => 0;
    Object.defineProperty(document, "hidden", { get: () => true });
  });
  await openApp(page, "/?lang=en");
  const box = (n: number) =>
    Buffer.from(
      "o b\n" +
        [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => `v ${x + n} ${y} ${z}`))).join("\n") +
        "\nf 1 2 4 3\nf 5 7 8 6\nf 1 5 6 2\nf 3 4 8 7\nf 1 3 7 5\nf 2 6 8 4\n",
    );
  await page.setInputFiles("input[type=file]", [1, 2, 3].map((n) => ({ name: `bg${n}.obj`, mimeType: "text/plain", buffer: box(n) })));
  await expect(page.getByText("bg3.obj").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Local 3D processing/)).toHaveCount(0, { timeout: 20_000 });
});

test("measuring an uncalibrated PDF offers its scale once, with the measured length ready", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const canvas = page.locator("canvas").first();
  await afterFraming(page);
  const b = (await canvas.boundingBox())!;
  // The wall box corners on screen, from the model (not from fixed pixels, which depend on how the view is framed).
  // The model box is the two walls: the top wall at v=0 and the bottom wall at v=1.
  const corners = await page.evaluate(async () => {
    const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro;
    const [m] = (await k.run("kubiro.models")) as { box: { min: number[]; max: number[] } }[];
    const tl = (await k.run("kubiro.project", { point: [m.box.min[0], 0, m.box.min[2]] })) as { x: number; y: number };
    const br = (await k.run("kubiro.project", { point: [m.box.max[0], 0, m.box.max[2]] })) as { x: number; y: number };
    return { tl, br };
  });
  const at = (u: number, v: number): [number, number] => [b.x + corners.tl.x + (corners.br.x - corners.tl.x) * u, b.y + corners.tl.y + (corners.br.y - corners.tl.y) * v];
  const measure = async (v: number) => {
    await page.keyboard.press("Escape");
    await page.getByTestId("main-dock").getByRole("button", { name: /^Measure$/ }).click();
    for (const u of [0.2, 0.8]) {
      const p = at(u, v);
      await page.mouse.move(...p);
      await page.waitForTimeout(250);
      await page.mouse.click(...p);
      await page.waitForTimeout(250);
    }
  };
  await page.getByRole("complementary").getByRole("button", { name: /^Measure/ }).click();
  await measure(0);
  // the Files tab opens with the scale block and the length field focused
  const actual = page.getByLabel("Actual length");
  await expect(actual).toBeFocused({ timeout: 10_000 });
  await expect(actual).not.toHaveValue("");
  // a second measurement leaves the panel and the keyboard alone
  await page.getByRole("complementary").getByRole("button", { name: /^Measure/ }).click();
  await canvas.click({ position: { x: 5, y: 5 }, button: "right" }).catch(() => undefined);
  await measure(1);
  await page.waitForTimeout(800);
  await expect(page.getByText(/M-2/).first()).toBeVisible();
  await expect(page.getByLabel("Actual length")).toHaveCount(0);
});

test("a PDF scale set once is remembered when the same drawing is opened again", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("scale-control").locator("summary").click();
  await page.getByLabel("Scale denominator").fill("125");
  await page.getByRole("button", { name: "Set", exact: true }).click();
  await expect(page.getByLabel("Scale denominator")).toHaveValue("125");
  // a fresh page of the same browser profile (same localStorage), as after a restart
  const again = await page.context().newPage();
  await again.addInitScript(() => localStorage.setItem("kubiro_keep_models", "0"));
  await again.goto("/?lang=en");
  await again.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(again.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await again.getByTestId("scale-control").locator("summary").click();
  await expect(again.getByLabel("Scale denominator")).toHaveValue("125");
});

test("a long file name is cut in the middle, follows the panel width and shows in full on click", async ({ page }) => {
  const fs = await import("node:fs");
  await page.setViewportSize({ width: 1400, height: 800 });
  const name = "Building-Part-Structural-Model-Revision-C-final-v2.glb";
  await page.setInputFiles("input[type=file]", {
    name,
    mimeType: "model/gltf-binary",
    buffer: fs.readFileSync("tests/fixtures/red-box.glb"),
  });
  const fn = page.getByTestId("file-name");
  await expect(fn).toBeVisible({ timeout: 20_000 });
  await expect(fn).toHaveAttribute("title", name);
  await expect(fn).toHaveText(/^Build.*….*v2\.glb$/);
  const narrow = (await fn.innerText()).length;
  // a wider panel shows more of the name
  const sb = (await page.getByRole("separator").boundingBox())!;
  await page.mouse.move(sb.x + sb.width / 2, sb.y + 200);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width / 2 + 250, sb.y + 200, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await fn.innerText()).length).toBeGreaterThan(narrow + 10);
  await fn.click();
  await expect(fn).toHaveText(name);
  await expect(fn).toHaveAttribute("aria-expanded", "true");
});

test("a vector PDF page keeps its rendered picture as a layer under the lines", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("complementary").getByRole("button", { name: /^Layers \d/ }).click();
  await expect(page.getByText("Original picture").first()).toBeVisible();
});

test("markup: draw, add a note, undo, keep it per file, export BCF/PDF", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000); // the first view may still be settling (marks follow the drawing, so wait for a still view)
  await page.getByTestId("markup-open").click();
  await expect(page.getByTestId("markup-bar")).toBeVisible();
  const box = (await page.getByTestId("markup-canvas").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  // pen stroke
  await page.mouse.move(cx - 80, cy - 40);
  await page.mouse.down();
  await page.mouse.move(cx, cy, { steps: 8 });
  await page.mouse.move(cx + 80, cy - 40, { steps: 8 });
  await page.mouse.up();
  // cloud
  await page.getByTestId("markup-tool-cloud").click();
  await page.mouse.move(cx - 100, cy + 40);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy + 120, { steps: 6 });
  await page.mouse.up();
  // text note
  await page.getByTestId("markup-tool-text").click();
  await page.mouse.click(cx + 100, cy + 150);
  await page.getByTestId("markup-text-input").fill("Check pipe route");
  await page.getByTestId("markup-text-input").press("Enter");
  await expect(page.getByTestId("markup-bar")).toContainText("3 marks");
  // the overlay really has pixels
  const painted = () =>
    page.getByTestId("markup-canvas").evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
      return n;
    });
  expect(await painted()).toBeGreaterThan(300);
  await page.getByTestId("markup-undo").click();
  await expect(page.getByTestId("markup-bar")).toContainText("2 marks");
  await page.getByTestId("markup-redo").click();
  await expect(page.getByTestId("markup-bar")).toContainText("3 marks");
  // erase the pen stroke by tapping it
  await page.getByTestId("markup-tool-erase").click();
  await page.mouse.click(cx - 80, cy - 40); // the start of the stroke (a slow first frame may skip the middle samples)
  await expect(page.getByTestId("markup-bar")).toContainText("2 marks");
  await page.getByTestId("markup-undo").click();
  // exports
  const pdf = page.waitForEvent("download");
  await page.getByTestId("markup-export-pdf").click();
  const pdfFile = await pdf;
  expect(pdfFile.suggestedFilename()).toMatch(/\.pdf$/);
  const bcf = page.waitForEvent("download");
  await page.getByTestId("markup-export-bcf").click();
  expect((await bcf).suggestedFilename()).toMatch(/\.bcfzip$/);
  // a fresh page of the same browser profile still has the marks for this file
  await page.waitForTimeout(600);
  const again = await page.context().newPage();
  await again.addInitScript(() => localStorage.setItem("kubiro_keep_models", "0"));
  await again.goto("/?lang=en");
  await again.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(again.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await expect(again.getByTestId("markup-open")).toContainText("3");
  // both pages have the file open: a mark made in one is not lost when the other one saves next
  await page.getByTestId("markup-tool-text").click();
  await page.mouse.click(cx - 60, cy + 170);
  await page.getByTestId("markup-text-input").fill("From the first tab");
  await page.getByTestId("markup-text-input").press("Enter");
  await expect(page.getByTestId("markup-bar")).toContainText("4 marks");
  await expect(again.getByTestId("markup-open")).toContainText("4");
  await again.getByTestId("markup-open").click();
  await again.getByTestId("markup-tool-text").click();
  const box2 = (await again.getByTestId("markup-canvas").boundingBox())!;
  await again.mouse.click(box2.x + box2.width / 2, box2.y + box2.height / 2);
  await again.getByTestId("markup-text-input").fill("From the second tab");
  await again.getByTestId("markup-text-input").press("Enter");
  await expect(again.getByTestId("markup-bar")).toContainText("5 marks");
  await expect(page.getByTestId("markup-bar")).toContainText("5 marks");
});

test("file cards can be reordered by dragging the grip (mouse) and with the arrow keys", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", ["tests/fixtures/red-box.glb", "tests/fixtures/box.stl", "tests/fixtures/two-boxes.obj"]);
  await expect(page.getByTestId("file-name")).toHaveCount(3, { timeout: 30_000 });
  const names = async () => (await page.getByTestId("file-name").allInnerTexts()).map((s) => s.trim());
  // the sample project shows three cards, too: wait until the three files opened here have replaced it
  await expect.poll(async () => (await names()).join(" "), { timeout: 30_000 }).toMatch(/red-box\.glb/);
  await expect.poll(async () => (await names()).join(" ")).not.toMatch(/\.ifc/);
  await expect.poll(async () => (await names()).length).toBe(3);
  const start = await names();
  // drag the last card above the first
  const handles = page.getByTestId("file-drag-handle");
  const from = (await handles.nth(2).boundingBox())!;
  const firstCard = (await page.locator("[data-entry-key]").first().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, firstCard.y + 4, { steps: 8 });
  await page.mouse.up();
  await expect.poll(names).toEqual([start[2], start[0], start[1]]);
  // keyboard: the focused grip moves its card down one place, and keeps the focus
  await page.getByTestId("file-drag-handle").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect.poll(names).toEqual([start[0], start[2], start[1]]);
  await expect(page.getByTestId("file-drag-handle").nth(1)).toBeFocused();
  // kept for the session (reload restores the same order)
  await reloadApp(page);
  await expect(page.getByTestId("file-name")).toHaveCount(3, { timeout: 30_000 });
  await expect.poll(names).toEqual([start[0], start[2], start[1]]);
});

test("cancel on the loading screen drops the files still loading and keeps the ones already open (and saved)", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByTestId("file-name")).toHaveCount(1, { timeout: 20_000 });
  await page.waitForTimeout(1200); // saved
  await page.setInputFiles("input[type=file]", ["tests/fixtures/room.las", "tests/fixtures/room.pts", "tests/fixtures/room.ply", "tests/fixtures/room.xyz", "tests/fixtures/room.pcd"]);
  const cancel = page.getByTestId("load-cancel");
  await expect(cancel).toBeVisible({ timeout: 20_000 });
  await cancel.click();
  await expect(cancel).toHaveCount(0, { timeout: 30_000 });
  const names = async () => (await page.getByTestId("file-name").allInnerTexts()).map((s) => s.trim());
  // the load stopped before the end of the queue; the file that was already open stays
  expect((await names()).length).toBeLessThan(6);
  expect(await names()).toContain("red-box.glb");
  await page.waitForTimeout(1200);
  await reloadApp(page);
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
});

test("closing and reopening the side panel keeps working, also with markup and a PDF open", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("markup-open").click();
  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "Close panel" }).click();
    await expect(page.getByTestId("sidebar-reopen")).toBeVisible();
    await expect(page.getByText("Application Startup Error")).toHaveCount(0);
    await page.getByTestId("sidebar-reopen").click();
    await expect(page.getByTestId("file-name")).toBeVisible();
  }
  await expect(page.getByTestId("markup-bar")).toBeVisible();
  expect(errors).toEqual([]);
});

test("markup on a tablet: a palm landing during a Pencil stroke neither cancels the stroke nor moves the view", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 }); // iPad mini, portrait
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control").first()).toBeAttached({ timeout: 30_000 });
  await page.getByTestId("markup-open").click();
  await expect(page.getByTestId("markup-bar")).toBeVisible();
  await page.waitForTimeout(3000); // the opening camera move has settled
  const camBefore = await page.evaluate(() => document.querySelector("canvas")!.dataset.camDist);
  await page.evaluate(() => {
    const c = Array.from(document.querySelectorAll("main canvas")).find((x) => !(x as HTMLElement).dataset.testid) as HTMLCanvasElement;
    const r = c.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ev = (type: string, id: number, pointerType: string, x: number, y: number) =>
      new PointerEvent(type, { pointerId: id, pointerType, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true, isPrimary: pointerType === "pen" });
    c.dispatchEvent(ev("pointerdown", 2, "pen", cx - 60, cy));
    for (let i = 1; i <= 6; i++) c.dispatchEvent(ev("pointermove", 2, "pen", cx - 60 + i * 10, cy + i * 3));
    // the palm comes down and drags a little
    c.dispatchEvent(ev("pointerdown", 3, "touch", cx + 120, cy + 200));
    c.dispatchEvent(ev("pointermove", 3, "touch", cx + 160, cy + 230));
    for (let i = 7; i <= 12; i++) c.dispatchEvent(ev("pointermove", 2, "pen", cx - 60 + i * 10, cy + i * 3));
    c.dispatchEvent(ev("pointerup", 3, "touch", cx + 160, cy + 230));
    c.dispatchEvent(ev("pointerup", 2, "pen", cx + 60, cy + 36));
  });
  await expect(page.getByTestId("markup-bar")).toContainText("1 mark");
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.querySelector("canvas")!.dataset.camDist)).toBe(camBefore);
});

test("a scale written on the PDF sheet is applied by itself; the other scales found are quick buttons", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan-scale.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  const toggle = page.getByTestId("scale-control-toggle");
  // the title block's scale is applied at once and marked as detected
  await expect(toggle).toContainText("1:100");
  await expect(toggle).toContainText("(detected)");
  await toggle.click();
  const det = page.getByTestId("scale-detected");
  await expect(det.getByRole("button", { name: "1:100" })).toHaveAttribute("aria-pressed", "true");
  // one click on the detail view's scale switches to it, and it is then the user's own choice
  await det.getByRole("button", { name: "1:10", exact: true }).click();
  await expect(toggle).toContainText("1:10");
  await expect(toggle).not.toContainText("(detected)");
  await expect(det.getByRole("button", { name: "1:10", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("Walk mode: Shift + drag box-selects, but not while walking (Shift is the run key then)", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /WASD Walk/ }).click();
  const b = await canvasBox(page);
  const drag = async () => {
    await page.mouse.move(b.x + b.width * 0.9, b.y + b.height * 0.9);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.1, { steps: 6 });
    await page.mouse.up();
  };
  // standing still: Shift + drag selects
  await page.keyboard.down("Shift");
  await drag();
  await page.keyboard.up("Shift");
  await expect(page.getByTestId("box-select-bar")).toContainText("selected");
  await page.getByTestId("box-hide").click();
  await page.getByTestId("box-show-all").click();
  await expect(page.getByTestId("box-select-bar")).toHaveCount(0);
  // running forward (W + Shift) while dragging: the view turns, nothing is selected
  await page.keyboard.down("KeyW");
  await page.keyboard.down("Shift");
  await drag();
  await page.keyboard.up("Shift");
  await page.keyboard.up("KeyW");
  await expect(page.getByTestId("box-select-bar")).toHaveCount(0);
});

test("a PDF without scale text: the scale is read off the bottom strip of the page and applied", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 800 });
  const requests: string[] = [];
  page.on("request", (r) => /ocr|tesseract|traineddata/i.test(r.url()) && requests.push(r.url()));
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan-ocr.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  const toggle = page.getByTestId("scale-control-toggle");
  await expect(toggle).toContainText("(detected)", { timeout: 90_000 });
  await expect(toggle).toContainText("1:100");
  await toggle.click();
  await expect(page.getByTestId("scale-detected").getByRole("button", { name: "1:100" })).toBeVisible();
  await expect(page.getByLabel("Scale denominator")).toHaveValue("100");
  // the recognition files came from our own origin only
  expect(requests.length).toBeGreaterThan(2);
  expect(requests.every((u) => u.startsWith("http://localhost:4173/"))).toBe(true);
});

test("a PDF scale the user sets while the sheet is still being read is not replaced by the detected one", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan-ocr.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  const toggle = page.getByTestId("scale-control-toggle");
  await toggle.click();
  const field = page.getByLabel("Scale denominator");
  await field.fill("20");
  await field.press("Enter");
  await expect(toggle).toContainText("1:20");
  // the recognition finishes later: its scale is offered as a button, the user's 1:20 stays
  await expect(page.getByTestId("scale-detected").getByRole("button", { name: "1:100" })).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  await expect(toggle).toContainText("1:20");
  await expect(toggle).not.toContainText("(detected)");
});

test("markup safety net: pending badge, history, a kept copy of every export, share sheet on a tablet", async ({ page }) => {
  await page.addInitScript(() => {
    const shared: { name: string; size: number }[] = [];
    (window as unknown as { __shared: typeof shared }).__shared = shared;
    // a tablet: a share sheet that takes files
    (window as unknown as { __kubiroShareSheet: boolean }).__kubiroShareSheet = true;
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", {
      value: async (d: { files: File[] }) => void d.files.forEach((f) => shared.push({ name: f.name, size: f.size })),
      configurable: true,
    });
  });
  await reloadApp(page); // the init script above only runs on the next page load
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.getByTestId("markup-open").click();
  const box = (await page.getByTestId("markup-canvas").boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 340, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId("markup-pending")).toBeVisible();
  await page.getByTestId("markup-export-pdf").click();
  await expect(page.getByTestId("markup-delivered")).toBeVisible();
  await expect(page.getByTestId("markup-pending")).toHaveCount(0);
  const shared = await page.evaluate(() => (window as unknown as { __shared: { name: string }[] }).__shared);
  expect(shared.map((s) => s.name)[0]).toMatch(/^kubiro-markup-.*\.pdf$/);
  // the copy stays in the browser
  const kept = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const r = indexedDB.open("kubiro_exports", 1);
        r.onsuccess = () => {
          const q = r.result.transaction("files").objectStore("files").count();
          q.onsuccess = () => resolve(q.result);
        };
        r.onerror = () => resolve(-1);
      }),
  );
  expect(kept).toBeGreaterThanOrEqual(1);
  // history keeps the earlier state: clear everything, then bring it back
  await page.waitForTimeout(600);
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("markup-clear").click();
  await expect(page.getByTestId("markup-bar")).toContainText("Nothing drawn yet");
  await page.waitForTimeout(600);
  await page.getByTestId("markup-history").click();
  const rows = page.getByTestId("markup-history-list").getByRole("button");
  await expect(rows.first()).toBeVisible();
  // newest first is the cleared state (0 marks); the one before has the stroke
  const n = await rows.count();
  let restored = false;
  for (let i = 0; i < n && !restored; i++) {
    if ((await rows.nth(i).innerText()).trim().endsWith("· 1")) {
      await rows.nth(i).click();
      restored = true;
    }
  }
  expect(restored).toBe(true);
  await expect(page.getByTestId("markup-bar")).toContainText("1 marks");
});

test("markup: a closed share sheet keeps the markup marked as not exported, and the kept copy can be saved again", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __kubiroShareSheet: boolean; __cancel: boolean; __shared: string[] };
    w.__kubiroShareSheet = true;
    w.__cancel = true;
    w.__shared = [];
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(navigator, "share", {
      value: async (d: { files: File[] }) => {
        if (w.__cancel) throw new DOMException("closed", "AbortError");
        d.files.forEach((f) => w.__shared.push(f.name));
      },
      configurable: true,
    });
  });
  await reloadApp(page);
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.getByTestId("markup-open").click();
  const box = (await page.getByTestId("markup-canvas").boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 420, box.y + 340, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByTestId("markup-pending")).toBeVisible();
  await page.getByTestId("markup-export-pdf").click();
  await expect(page.getByTestId("markup-delivered")).toContainText("share sheet was closed");
  await expect(page.getByTestId("markup-pending")).toBeVisible();
  // the copy is listed under Storage and goes out again with one tap
  await page.getByTestId("markup-close").click();
  await page.getByText("Storage", { exact: true }).click();
  const kept = page.getByTestId("kept-export");
  await expect(kept).toHaveCount(1);
  await expect(kept).toContainText(/kubiro-markup-.*\.pdf/);
  await page.evaluate(() => ((window as unknown as { __cancel: boolean }).__cancel = false));
  await kept.getByTestId("kept-export-save").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: string[] }).__shared.length)).toBe(1);
});

test("the Google Drive back-up block stays hidden when the build has no client ID", async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
  await page.getByText("Storage", { exact: true }).first().click();
  await expect(page.getByTestId("drive-panel")).toHaveCount(0);
  await page.getByTestId("markup-open").click();
  await expect(page.getByTestId("drive-chip")).toHaveCount(0);
});

test("flatten to 2D can be switched on and off for a loaded model", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/annotated.dxf");
  await expect(page.getByText("annotated.dxf").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const btn = page.getByTestId("model-flat").first();
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(500);
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "false");
});

test("a module installed from a file gets a panel, picks on the model and survives a reload", async ({ page }) => {
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  const code = `
    export const manifest = { id: "e2e-probe", name: "E2E probe", version: "0.0.1", apiVersion: 1 };
    export function activate(host) {
      const T = host.three;
      const marker = new T.Mesh(new T.SphereGeometry(0.01), new T.MeshBasicMaterial());
      host.viewport.addObject(marker);
      host.commands.register({ name: "e2e-probe.ping", description: "echo", run: (a) => ({ pong: a.n, models: host.models.list().length }) });
      host.ui.addPanel({ id: "p", title: "Probe panel", mount(el) {
        const b = document.createElement("button");
        b.textContent = "pick centre";
        const out = document.createElement("div");
        out.setAttribute("data-testid", "probe-out");
        b.onclick = () => {
          const r = host.viewport.canvas().getBoundingClientRect();
          const hit = host.viewport.pick(r.left + r.width / 2, r.top + r.height / 2);
          out.textContent = hit ? "hit " + (hit.normal ? "normal " : "") + host.models.list().length : "miss";
        };
        el.append(b, out);
      }});
    }`;
  await page.getByTestId("nav-modules").click();
  // a declined confirmation installs nothing; an accepted one installs and starts the module
  page.once("dialog", (d) => void d.dismiss());
  await page.getByTestId("module-file-input").setInputFiles({ name: "probe.js", mimeType: "text/javascript", buffer: Buffer.from(code) });
  await expect(page.getByTestId("installed-modules")).toContainText("No module installed");
  let asked = "";
  page.once("dialog", (d) => {
    asked = d.message();
    void d.accept();
  });
  await page.getByTestId("module-file-input").setInputFiles({ name: "probe.js", mimeType: "text/javascript", buffer: Buffer.from(code) });
  expect(asked).toContain("probe.js");
  await expect(page.getByTestId("installed-modules").getByText("Running")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  const panel = page.getByTestId("module-panel-p");
  await expect(panel).toBeVisible();
  // the camera may still be framing the box: pick again until the centre is on it
  await expect(async () => {
    await panel.getByRole("button", { name: "pick centre" }).click();
    await expect(page.getByTestId("probe-out")).toHaveText("hit normal 1", { timeout: 500 });
  }).toPass({ timeout: 10_000 });
  // scripting: the module's command and Kubiro's own are reachable on window.kubiro
  const res = await page.evaluate(async () => {
    const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown>; commands: () => { name: string }[] } }).kubiro;
    return { ping: await k.run("e2e-probe.ping", { n: 7 }), names: k.commands().map((c) => c.name), models: await k.run("kubiro.models"), elements: await k.run("kubiro.elements") };
  });
  // the building as a module reads it: every element with its type and box
  const els = res.elements as { id: string; type: string; box: { min: number[]; max: number[] } }[];
  expect(els.length).toBeGreaterThan(0);
  expect(els[0]!.box.max[1]).toBeGreaterThan(els[0]!.box.min[1]);
  expect(res.ping).toEqual({ pong: 7, models: 1 });
  expect(res.names).toContain("kubiro.pick");
  expect((res.models as { fileName: string }[])[0]!.fileName).toBe("red-box.glb");
  // where the viewer put the file's coordinates: viewer = file + originOffset
  expect((res.models as { originOffset?: number[] }[])[0]!.originOffset).toHaveLength(3);
  await reloadApp(page);
  await expect(page.getByTestId("module-panel-p")).toBeVisible({ timeout: 20_000 });
  // ?safe starts without installed modules
  await openApp(page, "/?safe");
  await page.waitForTimeout(3000);
  await expect(page.getByTestId("module-panel-p")).toHaveCount(0);
});

test("Sign in with Google stays hidden when the build has no client ID, and modules see no user", async ({ page }) => {
  await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("auth-signin")).toHaveCount(0);
  await expect(page.getByTestId("auth-user")).toHaveCount(0);
});

test("a module's click interceptor gets clicks, while dragging still moves the view", async ({ page }) => {
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  const code = `
    export const manifest = { id: "e2e-click", name: "E2E click", version: "0.0.1", apiVersion: 1 };
    export function activate(host) {
      window.__clicks = 0;
      host.viewport.setClickInterceptor((e) => { window.__clicks++; return true; });
    }`;
  await page.getByTestId("nav-modules").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("module-file-input").setInputFiles({ name: "click.js", mimeType: "text/javascript", buffer: Buffer.from(code) });
  await expect(page.getByTestId("installed-modules").getByText("Running")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await expect(page.getByTestId("modules-dialog")).toHaveCount(0);
  const b = await canvasBox(page);
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const cam = () => page.evaluate(async () => JSON.stringify(await (window as unknown as { kubiro: { run: (n: string) => Promise<unknown> } }).kubiro.run("kubiro.camera")));
  await page.mouse.click(cx, cy);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __clicks: number }).__clicks)).toBe(1);
  const before = await cam();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 40, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  expect(await cam()).not.toBe(before); // the drag orbited
  expect(await page.evaluate(() => (window as unknown as { __clicks: number }).__clicks)).toBe(1); // and was no click
  // middle-drag pans (CAD style)
  const before2 = await cam();
  await page.mouse.move(cx, cy);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(cx + 100, cy, { steps: 8 });
  await page.mouse.up({ button: "middle" });
  await page.waitForTimeout(400);
  const a = JSON.parse(before2), c = JSON.parse(await cam());
  const moved = Math.hypot(c.target[0] - a.target[0], c.target[1] - a.target[1], c.target[2] - a.target[2]);
  expect(moved).toBeGreaterThan(0.01); // the target moved: a pan, not a zoom
});

test("module API: pick snaps to model edges and midpoints, raycast finds the model", async ({ page }) => {
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  // let the camera finish framing the box: while it is still far away every pick lands near an edge (no "surface")
  await page.waitForTimeout(1500);
  const code = `
    export const manifest = { id: "e2e-snap", name: "E2E snap", version: "0.0.1", apiVersion: 1 };
    export function activate(host) { window.__host = host; }`;
  await page.getByTestId("nav-modules").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("module-file-input").setInputFiles({ name: "snap.js", mimeType: "text/javascript", buffer: Buffer.from(code) });
  await expect(page.getByTestId("installed-modules").getByText("Running")).toBeVisible();
  await page.keyboard.press("Escape");
  const r = await page.evaluate(() => {
    const h = (window as unknown as { __host: { viewport: { canvas: () => HTMLCanvasElement; pick: (x: number, y: number) => { point: number[]; snapKind?: string; edge?: { a: number[]; b: number[] } } | null; project: (p: number[]) => { x: number; y: number } | null; raycast: (o: number[], d: number[], m?: number) => { distance: number } | null }; models: { list: () => { box: { min: number[]; max: number[] } }[] } } }).__host;
    const box = h.models.list()[0]!.box!;
    const c = box.min.map((v, i) => (v + box.max[i]!) / 2);
    const rect = h.viewport.canvas().getBoundingClientRect();
    // scan the screen for a pick that reports an edge
    const kinds = new Set<string>();
    let edgeOk = false;
    for (let y = rect.top + 20; y < rect.bottom - 20; y += 12) {
      for (let x = rect.left + 20; x < rect.right - 20; x += 12) {
        const p = h.viewport.pick(x, y);
        if (!p) continue;
        kinds.add(p.snapKind ?? "?");
        if ((p.snapKind === "edge" || p.snapKind === "midpoint") && p.edge) edgeOk = true;
      }
    }
    const above = [c[0]!, box.max[1]! + 5, c[2]!];
    const hit = h.viewport.raycast(above, [0, -1, 0]);
    const miss = h.viewport.raycast(above, [0, 1, 0]);
    const short = h.viewport.raycast(above, [0, -1, 0], 1);
    return { kinds: [...kinds], edgeOk, hit: hit?.distance ?? null, miss, short };
  });
  expect(r.edgeOk).toBe(true);
  expect(r.kinds).toContain("surface");
  expect(r.hit).toBeCloseTo(5, 3);
  expect(r.miss).toBeNull();
  expect(r.short).toBeNull();
});

test("wheel zoom in over a model never jumps back out", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await fitView(page);
  const [x, y] = await at(page, 520, 380);
  await page.mouse.move(x, y);
  const pos = () => page.evaluate(() => document.querySelector("canvas")!.dataset.camPos!.split(",").map(Number));
  const p0 = await pos();
  // the camera moves along its zoom path: the distance travelled from the start never shrinks (no jumping back)
  let prev = 0;
  for (let i = 0; i < 40; i++) {
    await page.mouse.wheel(0, -150);
    await page.waitForTimeout(80);
    const p = await pos();
    const d = Math.hypot(p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]);
    expect(d, `step ${i}`).toBeGreaterThanOrEqual(prev - 0.02);
    prev = d;
  }
  expect(prev).toBeGreaterThan(0.5);
});

test("a wheel notch zooms by the same amount whether the wheel is turned slowly or fast", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await afterFraming(page);
  const canvas = main(page).locator("canvas").first();
  /** Five notches over the middle of the model, from the same view every time; returns where the camera ends. */
  const turn = async (deltaY: number, pause: number) => {
    await page.evaluate((v) => (window as unknown as { kubiro: { run: (n: string, a: object) => Promise<unknown> } }).kubiro.run("kubiro.setCamera", v), view);
    await cameraAtRest(page);
    await canvas.evaluate(async (c, a) => {
      const r = c.getBoundingClientRect();
      for (let i = 0; i < 5; i++) {
        c.dispatchEvent(new WheelEvent("wheel", { deltaY: a.deltaY, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true, cancelable: true }));
        if (a.pause) await new Promise((done) => setTimeout(done, a.pause));
      }
    }, { deltaY, pause });
    await cameraAtRest(page);
    return canvas.evaluate((c) => c.dataset.camPos!.split(",").map(Number));
  };
  // The camera looks at the surface under the pointer, so that the zoom has no reason to look for another point to aim at.
  const position = await canvas.evaluate((c) => c.dataset.camPos!.split(",").map(Number));
  const target = await canvas.evaluate(async (c) => {
    const r = c.getBoundingClientRect();
    const k = (window as unknown as { kubiro: { run: (n: string, a: object) => Promise<{ point: number[] }> } }).kubiro;
    return (await k.run("kubiro.pick", { x: r.x + r.width / 2, y: r.y + r.height / 2, snap: false })).point;
  });
  const view = { position, target };
  const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
  for (const deltaY of [-100, 100]) {
    const slow = await turn(deltaY, 150);
    const travelled = apart(view.position, slow);
    expect(travelled).toBeGreaterThan(0.5);
    expect(apart(await turn(deltaY, 0), slow), `fast and slow end at the same place (${deltaY})`).toBeLessThan(travelled * 0.02);
  }
});

test("wheel zoom in with the cursor over empty space always moves the camera", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await fitView(page);
  const box = await canvasBox(page);
  await page.mouse.move(box.x + box.width * 0.93, box.y + box.height * 0.1);
  const pos = () => page.evaluate(() => document.querySelector("canvas")!.dataset.camPos!.split(",").map(Number));
  let prev = await pos();
  for (let i = 0; i < 15; i++) {
    await page.mouse.wheel(0, -150);
    await page.waitForTimeout(150);
    const p = await pos();
    expect(Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]), `step ${i}`).toBeGreaterThan(1e-6);
    prev = p;
  }
});

test("module workspaces: header switch, hidden parts, regions, owned shortcuts, restore on leave and on reload", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  const code = `
    export const manifest = { id: "e2e-ws", name: "E2E workspace", version: "0.0.1", apiVersion: 1 };
    export function activate(host) {
      window.__wsEvents = [];
      host.ui.onWorkspaceChange((id) => window.__wsEvents.push(id));
      host.ui.addWorkspace({
        id: "e2e-ws.draw", title: "Draw",
        hide: ["files", "tree", "dock", "properties", "grid"],
        regions: {
          left: (el) => { el.textContent = "LEFT"; return () => { window.__leftGone = true; }; },
          status: (el) => { el.textContent = "STATUS"; },
        },
        view: { projection: "ortho", direction: "top" },
      });
      window.addEventListener("keydown", (e) => { if (e.code === "KeyH") window.__hKey = (window.__hKey || 0) + 1; });
    }`;
  await page.getByTestId("nav-modules").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("module-file-input").setInputFiles({ name: "ws.js", mimeType: "text/javascript", buffer: Buffer.from(code) });
  await expect(page.getByTestId("installed-modules").getByText("Running")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await expect(page.getByTestId("workspace-switch")).toBeVisible();
  // plain viewer: sidebar and dock are there
  await expect(page.getByTestId("main-dock")).toBeVisible();
  await page.getByTestId("workspace-e2e-ws.draw").click();
  await expect(page.getByTestId("workspace-left")).toHaveText("LEFT");
  await expect(page.getByTestId("workspace-status")).toHaveText("STATUS");
  // the left region must not cover the view compass
  const leftW = await page.getByTestId("workspace-left").evaluate((el) => el.getBoundingClientRect().right);
  const compassL = await page.getByTestId("view-compass").evaluate((el) => el.getBoundingClientRect().left);
  expect(compassL).toBeGreaterThanOrEqual(leftW - 1);
  await expect(page.getByTestId("main-dock")).toHaveCount(0);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  // Kubiro's own letters do not fire: H would collapse the dock, the module sees it
  await page.keyboard.press("h");
  expect(await page.evaluate(() => (window as unknown as { __hKey?: number }).__hKey)).toBe(1);
  const info = await page.evaluate(() => (window as unknown as { kubiro: { run: (n: string) => Promise<{ active: string }> } }).kubiro.run("kubiro.workspaces"));
  expect(info.active).toBe("e2e-ws.draw");
  // reload: the workspace is entered again once the module registers it
  await reloadApp(page);
  await expect(page.getByTestId("workspace-left")).toHaveText("LEFT", { timeout: 30_000 });
  // back to the viewer: everything returns and the region is cleaned up
  await page.getByTestId("workspace-viewer").click();
  await expect(page.getByTestId("main-dock")).toBeVisible();
  await expect(page.getByTestId("workspace-left")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __leftGone?: boolean }).__leftGone)).toBe(true);
  expect(await page.evaluate(() => JSON.stringify((window as unknown as { __wsEvents: unknown[] }).__wsEvents))).toBe('["e2e-ws.draw",null]');
  // the command enters and leaves too
  const run = (n: string, a: object) => page.evaluate(([n, a]) => (window as unknown as { kubiro: { run: (n: string, a: object) => Promise<unknown> } }).kubiro.run(n as string, a as object), [n, a] as const);
  await run("kubiro.workspace", { id: "e2e-ws.draw" });
  await expect(page.getByTestId("workspace-left")).toHaveText("LEFT");
  await run("kubiro.workspace", { id: null });
  await expect(page.getByTestId("main-dock")).toBeVisible();
});

test("debug recording: off by default, shows a red bar, logs actions without content and saves one file", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("recorder-bar")).toHaveCount(0);
  await page.getByRole("button", { name: /Controls|Help/ }).first().click();
  await page.getByTestId("open-report").click();
  await expect(page.getByTestId("recorder-start")).toBeVisible();
  await page.getByTestId("recorder-start").click();
  await expect(page.getByTestId("recorder-bar")).toBeVisible();
  const box = await canvasBox(page);
  await page.mouse.move(box.x + 400, box.y + 300);
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(400);
  await page.keyboard.press("KeyF");
  await page.waitForTimeout(300);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("recorder-stop").click()]);
  const text = await (await import("node:fs/promises")).readFile((await dl.path())!, "utf8");
  const log = JSON.parse(text);
  expect(log.kubiroDebugLog).toBe(1);
  const kinds = log.events.map((e: { k: string }) => e.k);
  for (const k of ["start", "wheel", "keydown", "camera", "models", "stop"]) expect(kinds, k).toContain(k);
  // real file names are not in the log unless asked for
  expect(text).not.toContain("storeys.ifc");
  expect(log.models[0].file).toBe("file 1.ifc");
  await expect(page.getByTestId("recorder-bar")).toHaveCount(0);
});

test("full screen: Shift+F and the header button hide header and sidebar; the exit button and Esc bring them back", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("zen-toggle").click();
  await expect(page.locator("header")).toHaveCount(0);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.getByTestId("zen-exit")).toBeVisible();
  await page.getByTestId("zen-exit").click();
  await expect(page.locator("header")).toHaveCount(1);
  await page.keyboard.press("Shift+F");
  await expect(page.locator("header")).toHaveCount(0);
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  await page.keyboard.press("Escape");
  await expect(page.locator("header")).toHaveCount(1);
  await expect(page.getByRole("complementary")).toBeVisible();
});

test("modules get clicks and pointer moves in an extra split view, with ray and project answering for that view", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  const code = `
    export const manifest = { id: "e2e-split", name: "E2E split", version: "0.0.1", apiVersion: 1 };
    export function activate(host) {
      window.__rec = { moves: 0, click: null, move: null };
      host.viewport.onPointerMove((e) => {
        window.__rec.moves++;
        const r = host.viewport.ray(e.clientX, e.clientY);
        window.__rec.move = { dir: r.direction, canvas: host.viewport.canvas().dataset.splitView || "main" };
      });
      host.viewport.setClickInterceptor((e) => {
        const r = host.viewport.ray(e.clientX, e.clientY);
        const p = host.viewport.project([r.origin[0], r.origin[1] - 1, r.origin[2]]);
        window.__rec.click = { dir: r.direction, view: host.viewport.canvas().dataset.splitView || "main", p };
        return true;
      });
    }`;
  await page.getByTestId("nav-modules").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("module-file-input").setInputFiles({ name: "split.js", mimeType: "text/javascript", buffer: Buffer.from(code) });
  await expect(page.getByTestId("installed-modules").getByText("Running")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await page.getByTestId("split-toggle").click();
  await page.waitForTimeout(1500);
  const box = (await page.locator('[data-split-view="top"]').boundingBox())!;
  const x = box.x + box.width * 0.4, y = box.y + box.height * 0.4;
  await page.mouse.move(x, y);
  await page.mouse.move(x + 3, y + 3);
  await page.mouse.click(x + 3, y + 3);
  const rec = await page.evaluate(() => (window as unknown as { __rec: { moves: number; move: { dir: number[]; canvas: string }; click: { dir: number[]; view: string; p: { x: number; y: number } | null } } }).__rec);
  expect(rec.moves).toBeGreaterThan(0);
  expect(rec.move.canvas).toBe("top");
  expect(rec.move.dir[1]).toBeLessThan(-0.99); // the Top view looks straight down
  expect(rec.click.view).toBe("top");
  expect(rec.click.dir[1]).toBeLessThan(-0.99);
  expect(rec.click.p).not.toBeNull();
  expect(rec.click.p!.x).toBeGreaterThan(0);
  expect(rec.click.p!.x).toBeLessThan(box.width);
});

test("orthographic projection: zooming out keeps going (the perspective distance limit does not apply)", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file]", "tests/fixtures/assembly.step");
  await expect(page.getByText("assembly.step").first()).toBeVisible({ timeout: 30_000 });
  await fitView(page);
  await page.getByTestId("projection-toggle").click();
  await page.waitForTimeout(800);
  const dist = () => page.evaluate(() => parseFloat(document.querySelector("canvas")!.dataset.camDist!));
  const box = await canvasBox(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  let last = await dist();
  for (let round = 0; round < 4; round++) {
    // as far in one round as 15 notches used to go; more would reach the end of the scale (10 000 km) before the last round
    for (let i = 0; i < 9; i++) {
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(40);
    }
    await page.waitForTimeout(300);
    const d = await dist();
    expect(d, "round " + round).toBeGreaterThan(last * 1.5);
    last = d;
  }
});

test("the drop overlay appears for files being dragged and goes away by itself when the drag just stops; a text drag never shows it", async ({ page }) => {
  await expect(page.getByTestId("main-dock")).toBeVisible({ timeout: 30_000 });
  const fire = (types: string[]) =>
    page.evaluate((tp) => {
      const dt = new DataTransfer();
      if (tp.includes("Files")) dt.items.add(new File(["x"], "a.ifc"));
      else dt.setData("text/plain", "hello");
      document.body.firstElementChild!.querySelector("div")!.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, types);
  await fire(["text"]);
  await page.waitForTimeout(200);
  await expect(page.getByText("Drop BIM or 3D files")).toHaveCount(0);
  await fire(["Files"]);
  await expect(page.getByText(/Drop BIM or 3D files/)).toBeVisible();
  // no more dragover events (drag cancelled): the overlay leaves on its own
  await expect(page.getByText(/Drop BIM or 3D files/)).toHaveCount(0, { timeout: 4000 });
});

test("full screen: pressing Shift+F again quickly is not undone by the browser's late full screen report", async ({ page }) => {
  // a browser reports leaving full screen a moment after it was asked to; here that report arrives 400 ms late
  await page.addInitScript(() => {
    let fsEl: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fsEl });
    const changed = () => document.dispatchEvent(new Event("fullscreenchange"));
    Element.prototype.requestFullscreen = function () {
      setTimeout(() => {
        fsEl = this;
        changed();
      }, 50);
      return Promise.resolve();
    };
    document.exitFullscreen = () => {
      setTimeout(() => {
        fsEl = null;
        changed();
      }, 400);
      return Promise.resolve();
    };
  });
  await openApp(page);
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Shift+F"); // on
  await page.waitForTimeout(200);
  await page.keyboard.press("Shift+F"); // off: the browser will report that in 400 ms
  await page.waitForTimeout(100);
  await page.keyboard.press("Shift+F"); // on again before the report arrives
  await page.waitForTimeout(1500); // the late report has come by now and must not have switched full screen off
  await expect(page.locator("header")).toHaveCount(0);
  await expect(page.getByTestId("zen-exit")).toBeVisible();
});

test("viewport.focus also frames the extra split views, each in its own direction", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  const code = `
    export const manifest = { id: "e2e-split-focus", name: "E2E split focus", version: "0.0.1", apiVersion: 1 };
    export function activate(host) {
      window.__ray = null;
      host.viewport.onPointerMove((e) => { window.__ray = host.viewport.ray(e.clientX, e.clientY); });
    }`;
  await page.getByTestId("nav-modules").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("module-file-input").setInputFiles({ name: "sf.js", mimeType: "text/javascript", buffer: Buffer.from(code) });
  await expect(page.getByTestId("installed-modules").getByText("Running")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await page.getByTestId("split-toggle").click();
  await page.waitForTimeout(1500);
  // a box far outside the model (like a drawing placed beside it)
  await page.evaluate(() => (window as unknown as { kubiro: { run: (n: string, a: object) => Promise<unknown> } }).kubiro.run("kubiro.focus", { min: [200, 0, -300], max: [210, 2, -290] }));
  await page.waitForTimeout(1500);
  const box = (await page.locator('[data-split-view="top"]').boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x - 4, y - 4);
  await page.mouse.move(x, y);
  const ray = await page.evaluate(() => (window as unknown as { __ray: { origin: number[]; direction: number[] } }).__ray);
  expect(ray.direction[1], "this is the Top view").toBeLessThan(-0.99);
  expect(Math.abs(ray.origin[0] - 205), "the Top view is centred on the box (x)").toBeLessThan(3);
  expect(Math.abs(ray.origin[2] + 295), "the Top view is centred on the box (z)").toBeLessThan(3);
});

test("removing a model (even by a double click) never leaves a released batch in the scene", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1100 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await openApp(page);
  await page.setInputFiles("input[type=file] >> nth=0", ["tests/fixtures/red-box.glb", "tests/fixtures/storeys.ifc"]);
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  // two clicks inside one task, as a fast double tap can arrive: both updates are queued together
  await page.evaluate(() => {
    const b = document.querySelector<HTMLButtonElement>('button[aria-label="Remove model"]')!;
    b.click();
    b.click();
  });
  await page.waitForTimeout(1500);
  expect(errors.filter((e) => /image|null|undefined/i.test(e)), "no render errors after removing").toEqual([]);
  await expect(page.getByText("Application Startup Error")).toHaveCount(0);
  // the other model is still drawn
  await expect(page.getByText(/red-box\.glb|storeys\.ifc/).first()).toBeVisible();
});

test("Escape closes the shortcuts dialog", async ({ page }) => {
  // the folder is written through OPFS createWritable, which not every engine has (WebKit)
  const canWrite = await page.evaluate(() => typeof (window as unknown as { FileSystemFileHandle?: { prototype: { createWritable?: unknown } } }).FileSystemFileHandle?.prototype?.createWritable === "function");
  test.skip(!canWrite, "this engine cannot write files to the origin-private file system");
  await page.waitForSelector("canvas", { timeout: 30_000 });
  const shortcut = Array.from(lnk({ local: "D:\\Projects\\Arch\\arch-model.ifc", unicode: true }));
  await page.evaluate(async (bytes) => {
    const root = await navigator.storage.getDirectory();
    const pkg = await root.getDirectoryHandle("pkg", { create: true });
    for (const [name, data] of [["Arch.lnk", bytes], ["website.url", Array.from(new TextEncoder().encode("[InternetShortcut]\nURL=https://example.com/"))]] as const) {
      const w = await (await pkg.getFileHandle(name, { create: true })).createWritable();
      await w.write(new Uint8Array(data));
      await w.close();
    }
    (window as unknown as { __picks: number }).__picks = 0;
    (window as unknown as { showOpenFilePicker: () => Promise<never> }).showOpenFilePicker = async () => {
      (window as unknown as { __picks: number }).__picks++;
      throw new DOMException("cancelled", "AbortError");
    };
    const dir = await root.getDirectoryHandle("pkg");
    const item = { kind: "file", webkitGetAsEntry: () => ({ isFile: false, isDirectory: true, name: "pkg" }), getAsFileSystemHandle: async () => dir };
    const ev = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "dataTransfer", { value: { files: [], items: [item] } });
    document.querySelector("canvas")!.dispatchEvent(ev);
  }, shortcut);
  const dialog = page.getByTestId("shortcut-dialog");
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("Escape closes the modules and help dialogs", async ({ page }) => {
  await page.waitForSelector("canvas", { timeout: 30_000 });
  await page.getByTestId("nav-modules").click();
  await expect(page.getByTestId("installed-modules")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("installed-modules")).toHaveCount(0);
  await page.getByTestId("nav-help").click();
  await expect(page.locator("div.fixed.inset-0.z-50.bg-black\\/65")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("div.fixed.inset-0.z-50.bg-black\\/65")).toHaveCount(0);
});

test("replacing and removing models gives every GPU buffer back", async ({ page }) => {
  test.setTimeout(180_000);
  // count the WebGL buffers, textures and vertex arrays that are alive
  await page.addInitScript(() => {
    const live: Record<string, number> = { buffers: 0, textures: 0, vertexArrays: 0 };
    (window as unknown as { __gpuLive: typeof live }).__gpuLive = live;
    const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
    for (const [make, free, key] of [
      ["createBuffer", "deleteBuffer", "buffers"],
      ["createTexture", "deleteTexture", "textures"],
      ["createVertexArray", "deleteVertexArray", "vertexArrays"],
    ] as const) {
      const m = proto[make];
      const f = proto[free];
      proto[make] = function (this: unknown, ...a: unknown[]) {
        const r = m.apply(this, a);
        if (r) live[key]++;
        return r;
      };
      proto[free] = function (this: unknown, o: unknown, ...a: unknown[]) {
        if (o) live[key]--;
        return f.call(this, o, ...a);
      };
    }
  });
  await openApp(page);
  await page.waitForSelector("canvas", { timeout: 30_000 });
  const live = async () => {
    await page.waitForTimeout(2500);
    return page.evaluate(() => ({ ...(window as unknown as { __gpuLive: Record<string, number> }).__gpuLive }));
  };
  const loadSample = async () => {
    await page.getByRole("button", { name: "Load Sample Project" }).first().click();
    await expect(page.locator('button[aria-label="Remove model"]').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("div.fixed.inset-0.z-50.backdrop-blur-sm")).toHaveCount(0, { timeout: 60_000 });
  };
  const removeAll = async () => {
    const remove = page.locator('button[aria-label="Remove model"]');
    while ((await remove.count()) > 0) {
      await remove.first().click();
      await page.waitForTimeout(300);
    }
    await page.getByTestId("model-undo-close").click(); // the last one is held as long as its removal can be undone
  };
  await loadSample();
  const loaded = await live();
  await loadSample(); // the new set replaces the old one
  expect(await live(), "a replaced set is released").toEqual(loaded);
  await removeAll();
  const empty = await live();
  await loadSample();
  await removeAll();
  expect(await live(), "removed models are released").toEqual(empty);
  expect(empty.buffers, "removing frees the models' buffers").toBeLessThan(loaded.buffers);
});

test("Escape closes the dialog that opened last, also when help opens over another dialog", async ({ page }) => {
  await openApp(page);
  await page.getByTestId("nav-modules").click();
  await expect(page.getByTestId("installed-modules")).toBeVisible();
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('[data-testid="nav-help"]')!.click()); // behind the overlay: a script click
  const help = page.getByText("Navigation & Keyboard");
  await expect(help).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await expect(page.getByTestId("installed-modules")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("installed-modules")).toHaveCount(0);
});

// K-02: clashes of the sample project -> BCF file -> imported again as issues, each one still looks at its clash.
test("clashes export as BCF and come back as issues that jump to the clash", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({ timeout: 60_000 });
  const side = page.getByRole("complementary");
  await side.getByRole("button", { name: /^Clash/ }).click();
  await page.getByRole("button", { name: /Run clash detection|Run/i }).first().click();
  await expect(page.getByTestId("clash-export-bcf")).toBeVisible({ timeout: 60_000 });
  const count = Number((await side.getByRole("button", { name: /^Clash \d+/ }).first().innerText()).match(/\d+/)![0]);
  expect(count).toBeGreaterThan(0);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("clash-export-bcf").click()]);
  const file = testInfo.outputPath("clashes.bcfzip");
  await download.saveAs(file);
  await side.getByRole("button", { name: /^Issues/ }).click();
  await expect(page.getByTestId("issue-item")).toHaveCount(0);
  await page.getByTestId("bcf-file-input").setInputFiles(file);
  await expect(page.getByTestId("issue-item")).toHaveCount(count);
  const first = page.getByTestId("issue-item").first();
  await expect(first).toContainText(/Clash \d+: .+ × /);
  await first.getByRole("button", { name: /^Clash/ }).click();
  await expect(first.getByRole("textbox", { name: /escription/ })).toHaveValue(/ mm\. /); // the clash text travels with the issue
  await expect(page.getByText("Bounding Box").first()).toBeVisible({ timeout: 10_000 });
});

test("modules read the same clash results as the panel shows, and each element id resolves", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({ timeout: 60_000 });
  const clashes = () =>
    page.evaluate(async () => {
      const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro;
      const r = (await k.run("kubiro.clashes")) as { clashes: { a: { elementId: string }; b: { elementId: string }; id: string }[]; truncated: boolean };
      const resolved: boolean[] = [];
      for (const c of r.clashes.slice(0, 5)) {
        resolved.push((await k.run("kubiro.element", { id: c.a.elementId })) !== null, (await k.run("kubiro.element", { id: c.b.elementId })) !== null);
      }
      return { count: r.clashes.length, truncated: r.truncated, resolved };
    });
  expect((await clashes()).count, "before the first run").toBe(0);
  const side = page.getByRole("complementary");
  await side.getByRole("button", { name: /^Clash/ }).click();
  await page.getByRole("button", { name: /Run clash detection|Run/i }).first().click();
  await expect(page.getByTestId("clash-export-bcf")).toBeVisible({ timeout: 60_000 });
  const panel = Number((await side.getByRole("button", { name: /^Clash \d+/ }).first().innerText()).match(/\d+/)![0]);
  const seen = await clashes();
  expect(seen.count).toBe(panel);
  expect(seen.resolved.length).toBeGreaterThan(0);
  expect(seen.resolved.every(Boolean)).toBe(true);
});

test("modules get a picture of one clash; the user's view, selection and active clash are put back, and a long list does not freeze the page", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({ timeout: 60_000 });
  const side = page.getByRole("complementary");
  await side.getByRole("button", { name: /^Clash/ }).click();
  await page.getByRole("button", { name: /Run clash detection|Run/i }).first().click();
  await expect(page.getByTestId("clash-export-bcf")).toBeVisible({ timeout: 60_000 });
  await afterFraming(page);
  // a run makes its first clash the active one
  const activeBefore = await page.locator('[data-active-clash="true"]').innerText();
  const result = await page.evaluate(async () => {
    const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro;
    const list = ((await k.run("kubiro.clashes")) as { clashes: { id: string }[] }).clashes;
    const cam = async () => (await k.run("kubiro.camera")) as { position: number[]; target: number[] };
    const before = await cam();
    // a timer that keeps ticking while the pictures are taken shows that the page is not blocked for long
    let worst = 0;
    let last = performance.now();
    const tick = window.setInterval(() => {
      const now = performance.now();
      worst = Math.max(worst, now - last);
      last = now;
    }, 10);
    const pics: ({ width: number; height: number; dataUrl: string } | null)[] = [];
    for (const c of list.slice(0, 6)) pics.push((await k.run("kubiro.clashSnapshot", { id: c.id, width: 400, height: 300 })) as never);
    const wide = (await k.run("kubiro.clashSnapshot", { id: list[0].id, width: 600, height: 200 })) as { width: number; height: number } | null;
    window.clearInterval(tick);
    const missing = await k.run("kubiro.clashSnapshot", { id: "no-such-clash" });
    const after = await cam();
    return { count: list.length, before, after, pics, wide, missing, worst };
  });
  expect(result.count).toBeGreaterThan(1);
  for (const p of result.pics) {
    expect(p).not.toBeNull();
    expect([p!.width, p!.height]).toEqual([400, 300]);
    expect(p!.dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(p!.dataUrl.length).toBeGreaterThan(3000); // not an empty picture
  }
  expect(new Set(result.pics.map((p) => p!.dataUrl)).size, "different clashes give different pictures").toBeGreaterThan(1);
  expect([result.wide!.width, result.wide!.height]).toEqual([600, 200]);
  expect(result.missing).toBeNull();
  for (let i = 0; i < 3; i++) {
    expect(result.after.position[i]).toBeCloseTo(result.before.position[i], 6);
    expect(result.after.target[i]).toBeCloseTo(result.before.target[i], 6);
  }
  // the clash that was active is active again
  await expect(page.locator('[data-active-clash="true"]')).toHaveCount(1);
  expect(await page.locator('[data-active-clash="true"]').innerText()).toBe(activeBefore);
  expect(result.worst, "the page was never blocked for a long time").toBeLessThan(1500);
  // with a clash chosen in the list, a picture of another one leaves that choice (and the camera it set) alone
  await page.locator("[data-testid=clash-status]").first().locator("xpath=ancestor::div[contains(@class,'cursor-pointer')]").click();
  const chosen = page.locator('[data-active-clash="true"]');
  await expect(chosen).toHaveCount(1);
  const chosenText = await chosen.innerText();
  await afterFraming(page);
  const camBefore = await page.evaluate(async () => (await (window as any).kubiro.run("kubiro.camera")) as { position: number[] });
  const other = await page.evaluate(async () => {
    const k = (window as any).kubiro;
    const list = (await k.run("kubiro.clashes")).clashes as { id: string }[];
    return (await k.run("kubiro.clashSnapshot", { id: list[list.length - 1].id, width: 320, height: 240 })) !== null;
  });
  expect(other).toBe(true);
  await expect(chosen).toHaveCount(1);
  expect(await chosen.innerText()).toBe(chosenText);
  const camAfter = await page.evaluate(async () => (await (window as any).kubiro.run("kubiro.camera")) as { position: number[] });
  for (let i = 0; i < 3; i++) expect(camAfter.position[i]).toBeCloseTo(camBefore.position[i], 6);
  // asked for together while the view cannot be drawn: no pictures, and the user's choice is still the active clash
  const none = await page.evaluate(async () => {
    const k = (window as any).kubiro;
    const list = (await k.run("kubiro.clashes")).clashes as { id: string }[];
    const canvases = [...document.querySelectorAll("canvas")];
    const was = canvases.map((c) => c.style.display);
    canvases.forEach((c) => (c.style.display = "none"));
    try {
      return await Promise.all(list.slice(-3).map((c) => k.run("kubiro.clashSnapshot", { id: c.id })));
    } finally {
      canvases.forEach((c, i) => (c.style.display = was[i]));
    }
  });
  expect(none.every((p) => p === null)).toBe(true);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await expect(chosen).toHaveCount(1);
  expect(await chosen.innerText()).toBe(chosenText);
});

test("the first view frames a model by its own size: a 100 mm part fills the view like a building does", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const ratio = async (page: Page) => {
    await afterFraming(page);
    return page.evaluate(async () => {
      const k = (window as unknown as { kubiro: { run: (n: string, a?: object) => Promise<unknown> } }).kubiro;
      const cam = (await k.run("kubiro.camera")) as { position: number[]; target: number[] };
      const models = (await k.run("kubiro.models")) as { box: { min: number[]; max: number[] } }[];
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (const m of models) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], m.box.min[i]); hi[i] = Math.max(hi[i], m.box.max[i]); }
      const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
      const dist = Math.hypot(cam.position[0] - cam.target[0], cam.position[1] - cam.target[1], cam.position[2] - cam.target[2]);
      return { diag, dist, ratio: dist / diag };
    });
  };
  await page.getByRole("button", { name: "Load Sample Project" }).click();
  await expect(page.getByText(/IFC2X3|IFC4/).first()).toBeVisible({ timeout: 60_000 });
  const building = await ratio(page);
  expect(building.diag, "the sample is a building").toBeGreaterThan(10);
  // a second, empty browser (the first view is not taken from the saved one)
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1400, height: 800 } });
  let part: { diag: number; dist: number; ratio: number };
  try {
    const p2 = await other.newPage();
    await p2.goto("/");
    await p2.waitForSelector("canvas", { timeout: 30_000 });
    await p2.setInputFiles("input[type=file]", "tests/fixtures/small-part.obj");
    await expect(p2.getByText("small-part.obj").first()).toBeVisible({ timeout: 30_000 });
    part = await ratio(p2);
  } finally {
    await other.close();
  }
  expect(part.diag, "the part is 100 mm").toBeLessThan(0.3);
  // the distance follows the size in both cases: the same few diagonals away, never a fixed floor of metres
  for (const r of [building.ratio, part.ratio]) {
    expect(r).toBeGreaterThan(0.8);
    expect(r).toBeLessThan(3.5);
  }
  expect(part.dist, "a 100 mm part is looked at from a short distance").toBeLessThan(0.6);
});

test("a file that fails stays named when another open follows right after it", async ({ page }) => {
  await page.waitForSelector("canvas", { timeout: 30_000 });
  // the second open arrives while the first one is still loading, and waits for it
  // (both in one step: on a busy machine a second call of the test could come after the first open had ended)
  await page.evaluate(([obj, ifc]) => {
    const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
    const open = (...files: File[]) => {
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(f);
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    open(new File([obj], "two-boxes.obj"), new File(["ISO-10303-21;\nHEADER;" + "x".repeat(5000)], "broken.ifc"));
    open(new File([ifc], "storeys.ifc"));
  }, ["tests/fixtures/two-boxes.obj", "tests/fixtures/storeys.ifc"].map((f) => fs.readFileSync(f, "utf8")));
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("two-boxes.obj").first()).toBeVisible();
  await expect(page.locator("div.fixed.inset-0.z-50.backdrop-blur-sm")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(/broken\.ifc/).first(), "the failed file is still named").toBeVisible();
});
