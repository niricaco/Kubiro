import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./camera";

// An IFC file of 2 MB or more is read by the engine in a web worker (the page stays responsive), a smaller one in the
// page itself. Both must give the same model. The big file here is the small fixture with a long comment in it.
const small = readFileSync("tests/fixtures/storeys.ifc", "latin1");
const big = Buffer.from(small.replace("DATA;\n", `DATA;\n/* ${"x".repeat(2_200_000)} */\n`), "latin1");

type Row = { fileName: string; elements?: number; box: { min: number[]; max: number[] } };
const models = (page: Page) =>
  page.evaluate(async () => {
    const k = (window as unknown as { kubiro: { run: (name: string, args?: unknown) => Promise<unknown> } }).kubiro;
    return { models: (await k.run("kubiro.models")) as Row[], elements: (await k.run("kubiro.elements")) as unknown[] };
  });

const open = async (page: Page, name: string, buffer: Buffer) => {
  await page.setInputFiles("input[type=file]", { name, mimeType: "application/octet-stream", buffer });
  await expect.poll(async () => (await models(page)).models.some((m) => m.fileName === name), { timeout: 60_000 }).toBe(true);
};

test("a big IFC file is read in a worker that is closed afterwards, and gives the same model as the small one read in the page", async ({ page }) => {
  expect(big.byteLength).toBeGreaterThan(2 * 1024 * 1024);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const started: string[] = [];
  let closed = 0;
  page.on("worker", (w) => {
    if (!/ifcWorker/.test(w.url())) return;
    started.push(w.url());
    w.on("close", () => closed++);
  });
  await openApp(page);

  await open(page, "small.ifc", Buffer.from(small, "latin1"));
  expect(started, "a small file does not start a worker").toEqual([]);
  const inPage = await models(page);

  await page.reload();
  await openApp(page);
  await open(page, "big.ifc", big);
  expect(started.length, "the big file starts one worker").toBe(1);
  await expect.poll(() => closed, { timeout: 15_000 }).toBe(1);
  const inWorker = await models(page);

  const strip = (s: unknown) => JSON.stringify(s).replace(/(small|big)\.ifc/g, "x.ifc").replace(/model_[0-9a-z_]+/g, "model");
  const mine = (r: { models: Row[] }, name: string) => r.models.filter((m) => m.fileName === name);
  expect(mine(inWorker, "big.ifc").length).toBe(1);
  expect(strip({ ...mine(inWorker, "big.ifc")[0], fileSize: 0 })).toBe(strip({ ...mine(inPage, "small.ifc")[0], fileSize: 0 }));
  expect(errors).toEqual([]);
});
