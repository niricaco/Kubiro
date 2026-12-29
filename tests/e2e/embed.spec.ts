import fs from "node:fs";
import { expect, test } from "@playwright/test";

// Kubiro inside a page of another site (docs/embedding.md): the page is served from 127.0.0.1, Kubiro from localhost, so
// the two really are different origins.
const HOST = "http://127.0.0.1:4173/host.html";
const hostPage = `<!doctype html><html><body style="margin:0"><iframe id="k" src="http://localhost:4173/?embed=1" style="width:1000px;height:700px;border:0"></iframe>
<script>
window.__msgs = [];
window.addEventListener('message', (e) => { if (e.origin === 'http://localhost:4173' && e.data && e.data.kubiro === 1) window.__msgs.push(e.data); });
window.__send = (m) => document.getElementById('k').contentWindow.postMessage({ kubiro: 1, ...m }, 'http://localhost:4173');
</script></body></html>`;

test("an embedded Kubiro shows what the page asks for, tells the page about the selection, and touches nothing of the visitor's", async ({ page }) => {
  const glb = fs.readFileSync("tests/fixtures/red-box.glb");
  await page.route("https://models.example/red-box.glb", (r) =>
    r.fulfill({ body: glb, contentType: "model/gltf-binary", headers: { "access-control-allow-origin": "*" } }),
  );
  await page.route(HOST, (r) => r.fulfill({ body: hostPage, contentType: "text/html" }));
  // what the visitor keeps for Kubiro itself
  await page.goto("/");
  await expect(page.locator("header")).toBeVisible({ timeout: 40_000 });
  await page.evaluate(() => localStorage.setItem("kubiro_probe", "visitor-secret"));

  await page.goto(HOST);
  const frame = page.frames().find((f) => f.url().includes("embed=1"))!;
  await expect(frame.locator("header")).toBeVisible({ timeout: 40_000 });
  const msgs = () => page.evaluate(() => (window as unknown as { __msgs: Record<string, unknown>[] }).__msgs);
  const send = (m: object) => page.evaluate((x) => (window as unknown as { __send: (m: object) => void }).__send(x), m);
  const reply = async (id: number) => {
    await expect.poll(async () => (await msgs()).some((m) => m.id === id), { timeout: 30_000 }).toBe(true);
    return (await msgs()).find((m) => m.id === id) as { ok: boolean; result?: unknown; error?: string };
  };

  // hello -> ready
  await send({ hello: true });
  await expect.poll(async () => (await msgs()).some((m) => m.event === "ready")).toBe(true);

  // open a file by https address; a command outside the list is refused
  await send({ id: 1, command: "kubiro.open", args: { urls: ["https://models.example/red-box.glb"] } });
  expect((await reply(1)).ok).toBe(true);
  await expect(frame.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  // a page can also fetch a file itself and hand over the bytes
  await page.evaluate(
    (bytes) => (window as unknown as { __send: (m: object) => void }).__send({ id: 20, command: "kubiro.openFile", args: { name: "second.glb", data: new Uint8Array(bytes).buffer } }),
    Array.from(glb),
  );
  expect((await reply(20)).ok).toBe(true);
  await expect(frame.getByText("second.glb").first()).toBeVisible({ timeout: 30_000 });
  await send({ id: 2, command: "kubiro.clashSnapshot", args: { id: "x" } });
  expect((await reply(2)).ok).toBe(false);
  await send({ id: 3, command: "kubiro.models" });
  const models = (await reply(3)).result as { fileName: string }[];
  expect(models.map((m) => m.fileName).sort()).toEqual(["red-box.glb", "second.glb"]);

  // selecting in the viewer tells the page, clearing tells it too
  await frame.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
  const canvas = page.frameLocator("#k").locator("main canvas").first();
  await cameraAtRestIn(frame);
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect.poll(async () => (await msgs()).some((m) => m.event === "select" && m.selection !== null), { timeout: 15_000 }).toBe(true);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await msgs()).filter((m) => m.event === "select").pop()?.selection, { timeout: 15_000 }).toBeNull();

  // nothing of the visitor's: not read, not written, no sign-in, no modules
  expect(await frame.evaluate(() => localStorage.getItem("kubiro_probe"))).toBeNull();
  expect(await frame.evaluate(() => typeof indexedDB)).toBe("undefined");
  await frame.evaluate(() => localStorage.setItem("embed_marker", "1"));
  await expect(frame.getByTestId("nav-modules")).toHaveCount(0);
  await expect(frame.getByTestId("account-chip")).toHaveCount(0);

  await page.goto("/");
  await expect(page.locator("header")).toBeVisible({ timeout: 40_000 });
  expect(await page.evaluate(() => localStorage.getItem("kubiro_probe"))).toBe("visitor-secret");
  expect(await page.evaluate(() => localStorage.getItem("embed_marker"))).toBeNull();
});

test("a message from a page that Kubiro is not embedded in is ignored, and a Kubiro that is not embedded has no bridge", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("header")).toBeVisible({ timeout: 40_000 });
  const got = await page.evaluate(
    () =>
      new Promise<unknown[]>((resolve) => {
        const seen: unknown[] = [];
        window.addEventListener("message", (e) => seen.push(e.data));
        window.postMessage({ kubiro: 1, hello: true }, "*");
        window.postMessage({ kubiro: 1, id: 1, command: "kubiro.models" }, "*");
        setTimeout(() => resolve(seen), 500);
      }),
  );
  // only our own two messages come back to the window: no answer from Kubiro
  expect((got as { ok?: boolean; event?: string }[]).filter((m) => m.ok !== undefined || m.event !== undefined)).toEqual([]);
});

async function cameraAtRestIn(frame: import("@playwright/test").Frame) {
  const read = () => frame.locator("main canvas").first().evaluate((c) => [c.dataset.camPos, c.dataset.camTarget].join("|"));
  await expect
    .poll(async () => {
      const a = await read();
      await frame.waitForTimeout(450);
      return a === (await read());
    }, { timeout: 30_000 })
    .toBe(true);
}
