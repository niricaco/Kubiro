import { expect, test } from "@playwright/test";

// Performance smoke test (T3): a synthetic model of 30,000 boxes (360,000 triangles, ~8 MB, made here, no real data) opens
// in reasonable time and the page is never frozen for long. The budgets are about 3x what the GitHub runner needs (2026-12-18: listed after 5.3-5.9 s, longest stall 5.2-6.0 s), so
// only a real regression (a loop that grows with the element count, a repeated full rebuild) trips them.
const cubes = (n: number) => {
  const v: string[] = [];
  const f: string[] = [];
  const g = Math.ceil(Math.cbrt(n));
  const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
  const quads = [[1, 2, 3, 4], [5, 8, 7, 6], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 8, 4], [4, 8, 5, 1]];
  for (let i = 0; i < n; i++) {
    const x = (i % g) * 2;
    const y = (Math.floor(i / g) % g) * 2;
    const z = Math.floor(i / (g * g)) * 2;
    for (const c of corners) v.push(`v ${x + c[0]} ${y + c[1]} ${z + c[2]}`);
    f.push(`o box${i}`);
    for (const q of quads) f.push(`f ${q.map((k) => k + i * 8).join(" ")}`);
  }
  return Buffer.from(v.join("\n") + "\n" + f.join("\n"));
};

test("a model of 30,000 boxes opens in time and never freezes the page for long", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    (window as unknown as { __stalls: number[] }).__stalls = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) (window as unknown as { __stalls: number[] }).__stalls.push(e.duration);
    }).observe({ entryTypes: ["longtask"] });
  });
  await page.goto("/");
  await page.waitForTimeout(2500); // the start-up work (sample project, WebGL set-up) is not part of the measurement
  const buffer = cubes(30_000);
  const t0 = Date.now();
  await page.setInputFiles("input[type=file] >> nth=0", { name: "perf-boxes.obj", mimeType: "text/plain", buffer });
  await expect(page.getByText("perf-boxes.obj").first()).toBeVisible({ timeout: 120_000 });
  const listedMs = Date.now() - t0;
  await page.waitForTimeout(4000); // the first frames of the new model
  const stalls = await page.evaluate(() => (window as unknown as { __stalls: number[] }).__stalls);
  const longest = Math.max(0, ...stalls);
  console.log(`perf: listed after ${listedMs} ms, longest page stall ${Math.round(longest)} ms`);
  expect(listedMs, "time until the model is listed").toBeLessThan(20_000);
  expect(longest, "longest time the page was frozen").toBeLessThan(15_000);
  // and the model area is really there
  const canvas = page.locator("main canvas").first();
  const b = (await canvas.boundingBox())!;
  await expect(canvas).toBeVisible();
  expect(b.width).toBeGreaterThan(300);
});
