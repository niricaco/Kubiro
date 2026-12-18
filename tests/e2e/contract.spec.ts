import { expect, test } from "@playwright/test";
import fs from "node:fs";

// T4 contract test: the API that modules (Kubiro Sprinkler, Kubiro Cloud, ...) rely on. A module is installed that
// reports the exact shape of the `host` object it is given; the shape must contain everything in the committed list.
// New members may appear (the list is only updated deliberately); a removed or renamed member fails this test,
// so a Kubiro change cannot silently break a module. Update tests/contract/module-host-api.json on purpose only.
const SNAPSHOT = "tests/contract/module-host-api.json";

test("module host API keeps every member that modules rely on", async ({ page }) => {
  await page.goto("/");
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  const code = `
    export const manifest = { id: "contract", name: "Contract probe", version: "0.0.1", apiVersion: 1 };
    const shape = (o, depth) => {
      const r = {};
      for (const k of Object.keys(o).sort()) {
        const v = o[k];
        if (k === "three") { r[k] = ["Mesh", "Vector3", "Group", "BufferGeometry"].every((n) => typeof v[n] === "function") ? "three" : "three?"; continue; }
        if (typeof v === "function") r[k] = "fn";
        else if (v && typeof v === "object" && depth < 3) r[k] = shape(v, depth + 1);
        else r[k] = typeof v;
      }
      return r;
    };
    export function activate(host) {
      host.ui.addPanel({ id: "p", title: "Contract", mount(el) {
        const out = document.createElement("pre");
        out.setAttribute("data-testid", "contract-out");
        out.textContent = JSON.stringify(shape(host, 0));
        el.append(out);
      }});
    }`;
  await page.getByTestId("nav-modules").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("module-file-input").setInputFiles({ name: "contract.js", mimeType: "text/javascript", buffer: Buffer.from(code) });
  await expect(page.getByTestId("installed-modules").getByText("Running")).toBeVisible();
  const out = page.getByTestId("contract-out");
  await expect(out).toBeAttached({ timeout: 20_000 });
  const actual = JSON.parse((await out.textContent())!);
  if (!fs.existsSync(SNAPSHOT)) {
    fs.writeFileSync(SNAPSHOT, JSON.stringify(actual, null, 2) + "\n");
    throw new Error(`${SNAPSHOT} did not exist and was written; review and commit it, then re-run.`);
  }
  const expected = JSON.parse(fs.readFileSync(SNAPSHOT, "utf8"));
  const missing: string[] = [];
  const walk = (exp: Record<string, unknown>, act: Record<string, unknown> | undefined, path: string) => {
    for (const [k, v] of Object.entries(exp)) {
      const a = act?.[k];
      if (a === undefined) missing.push(`${path}${k}`);
      else if (typeof v === "object" && v) walk(v as Record<string, unknown>, a as Record<string, unknown>, `${path}${k}.`);
      else if (a !== v && !(v === "undefined")) missing.push(`${path}${k} (was ${String(v)}, now ${String(a)})`);
    }
  };
  walk(expected, actual, "host.");
  expect(missing, "members modules rely on are gone or changed type").toEqual([]);
});

test("viewport.focus / kubiro.focus move the camera to a point or a box and can keep the viewing direction", async ({ page }) => {
  await page.goto("/");
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  type K = { run: (n: string, a?: object) => Promise<{ target: number[]; direction: number[] } | { ok: boolean }> };
  const cam = () => page.evaluate(async () => (await (window as unknown as { kubiro: K }).kubiro.run("kubiro.camera")) as { target: number[]; direction: number[] });
  const run = (a: object) => page.evaluate((a) => (window as unknown as { kubiro: K }).kubiro.run("kubiro.focus", a), a);
  const before = await cam();
  await run({ point: [40, 5, -30], keepDirection: true });
  await page.waitForTimeout(1500);
  const moved = await cam();
  expect(Math.hypot(moved.target[0] - 40, moved.target[1] - 5, moved.target[2] + 30), "the camera looks at the point").toBeLessThan(0.5);
  const dot = before.direction[0] * moved.direction[0] + before.direction[1] * moved.direction[1] + before.direction[2] * moved.direction[2];
  expect(dot, "the viewing direction is kept").toBeGreaterThan(0.999);
  await run({ min: [-3, 0, -3], max: [3, 2, 3] });
  await page.waitForTimeout(1500);
  const box = await cam();
  expect(Math.hypot(box.target[0], box.target[1] - 1, box.target[2]), "the camera looks at the box centre").toBeLessThan(0.5);
  await expect(page.evaluate((a) => (window as unknown as { kubiro: K }).kubiro.run("kubiro.focus", a), { point: ["x", 1, 2] })).rejects.toThrow(/expects|needs/);
});
