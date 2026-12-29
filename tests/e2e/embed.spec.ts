import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, test } from "@playwright/test";

// Kubiro inside a page of another site (docs/embedding.md). Both are https sites, as in real use (an embedded Kubiro opens
// https addresses only): the build is served under KUBIRO, the page that shows it under SITE.
const KUBIRO = "https://kubiro.example";
const SITE = "https://site.example";
const HOST = `${SITE}/host.html`;
const hostPage = (query = "", kubiro = KUBIRO) => `<!doctype html><html><body style="margin:0"><iframe id="k" src="${kubiro}/?embed=1${query}" style="width:1000px;height:700px;border:0"></iframe>
<script>
window.__msgs = [];
window.addEventListener('message', (e) => { if (e.origin === '${kubiro}' && e.data && e.data.kubiro === 1) window.__msgs.push(e.data); });
window.__send = (m) => document.getElementById('k').contentWindow.postMessage({ kubiro: 1, ...m }, '${kubiro}');
</script></body></html>`;
const glb = fs.readFileSync("tests/fixtures/red-box.glb");
const model = { body: glb, contentType: "model/gltf-binary", headers: { "access-control-allow-origin": "*" } };

async function serveKubiro(page: Page) {
  await page.route(`${KUBIRO}/**`, async (r) => {
    const u = new URL(r.request().url());
    await r.fulfill({ response: await page.request.get(`http://localhost:4173${u.pathname}${u.search}`) });
  });
}

/** Opens the page that embeds Kubiro and gives what the tests need to talk to it. */
async function openHost(page: Page, query = "") {
  await page.route(HOST, (r) => r.fulfill({ body: hostPage(query), contentType: "text/html" }));
  await page.goto(HOST);
  const frame = await (await page.waitForSelector("#k")).contentFrame();
  if (!frame) throw new Error("no frame");
  await expect(frame.locator("header")).toBeVisible({ timeout: 40_000 });
  const msgs = () => page.evaluate(() => (window as unknown as { __msgs: Record<string, unknown>[] }).__msgs);
  const send = (m: object) => page.evaluate((x) => (window as unknown as { __send: (m: object) => void }).__send(x), m);
  const reply = async (id: number) => {
    await expect.poll(async () => (await msgs()).some((m) => m.id === id), { timeout: 30_000 }).toBe(true);
    return (await msgs()).find((m) => m.id === id) as { ok: boolean; result?: unknown; error?: string };
  };
  return { frame, msgs, send, reply };
}

test("an embedded Kubiro shows what the page asks for, tells the page about the selection, and touches nothing of the visitor's", async ({ page }) => {
  await serveKubiro(page);
  await page.route(`${SITE}/red-box.glb`, (r) => r.fulfill(model));
  // what the visitor keeps for Kubiro itself
  await page.goto(`${KUBIRO}/`);
  await expect(page.locator("header")).toBeVisible({ timeout: 40_000 });
  await page.evaluate(() => localStorage.setItem("kubiro_probe", "visitor-secret"));

  const { frame, msgs, send, reply } = await openHost(page);

  // hello -> ready
  await send({ hello: true });
  await expect.poll(async () => (await msgs()).some((m) => m.event === "ready")).toBe(true);

  // open a file of the page's own site; a command outside the list is refused
  await send({ id: 1, command: "kubiro.open", args: { urls: [`${SITE}/red-box.glb`] } });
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

  await page.goto(`${KUBIRO}/`);
  await expect(page.locator("header")).toBeVisible({ timeout: 40_000 });
  expect(await page.evaluate(() => localStorage.getItem("kubiro_probe"))).toBe("visitor-secret");
  expect(await page.evaluate(() => localStorage.getItem("embed_marker"))).toBeNull();
});

test("an embedding page cannot make Kubiro fetch a file from a third site, by message or with ?open=", async ({ page, browserName }) => {
  await serveKubiro(page);
  const fetched: string[] = [];
  await page.route("https://files.company.example/**", (r) => (fetched.push(r.request().url()), r.fulfill(model)));
  await page.route(`${SITE}/moved.glb`, (r) => (r.fulfill({ status: 302, headers: { location: "https://files.company.example/moved.glb", "access-control-allow-origin": "*" } })));
  const secret = "https://files.company.example/secret.glb";
  const { frame, send, reply } = await openHost(page, `&parent=${encodeURIComponent(SITE)}&open=${encodeURIComponent(secret)}`);
  await expect(frame.getByText(/Not opened: files\.company\.example/)).toBeVisible({ timeout: 15_000 });

  await send({ id: 1, command: "kubiro.open", args: { urls: [secret] } });
  const r = await reply(1);
  expect(r.ok).toBe(false);
  expect(r.error).toContain("kubiro.openFile");
  await send({ id: 2, command: "kubiro.models" });
  expect((await reply(2)).result).toEqual([]);
  expect(fetched).toEqual([]);

  // the page's own address may not lead there either (Playwright cannot answer with a redirect in WebKit)
  if (browserName === "webkit") return;
  const asked: string[] = [];
  page.on("request", (q) => asked.push(q.url()));
  await send({ id: 3, command: "kubiro.open", args: { urls: [`${SITE}/moved.glb`] } });
  await reply(3);
  await send({ id: 4, command: "kubiro.models" });
  expect((await reply(4)).result).toEqual([]);
  expect(asked.filter((u) => u.endsWith("/moved.glb"))).toEqual([`${SITE}/moved.glb`]);
});

test("?open= in an embedded Kubiro opens a file of the page named with ?parent=, and only a share link without it", async ({ page }) => {
  await serveKubiro(page);
  let own = 0;
  await page.route(`${SITE}/red-box.glb`, (r) => (own++, r.fulfill(model)));
  await page.route("https://dl.dropboxusercontent.com/**", (r) => r.fulfill(model));
  const file = `&open=${encodeURIComponent(`${SITE}/red-box.glb`)}`;
  const named = await openHost(page, `&parent=${encodeURIComponent(SITE)}${file}`);
  await expect(named.frame.getByText("red-box.glb").first()).toBeVisible({ timeout: 30_000 });
  expect(own).toBe(1);

  await page.unroute(HOST);
  const unnamed = await openHost(page, `${file}&open=${encodeURIComponent("https://www.dropbox.com/s/abc/shared.glb?dl=0")}`);
  await expect(unnamed.frame.getByText("shared.glb").first()).toBeVisible({ timeout: 30_000 });
  await expect(unnamed.frame.getByText(/Not opened: site\.example/)).toBeVisible({ timeout: 15_000 });
  expect(own).toBe(1);
});

test("?embed=1 in a tab of its own still asks before it fetches from another host", async ({ page }) => {
  let fetched = 0;
  await page.route("https://files.company.example/**", (r) => (fetched++, r.fulfill(model)));
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d.dismiss();
  });
  await page.goto("/?embed=1&open=" + encodeURIComponent("https://files.company.example/secret.glb"));
  await expect(page.locator("header")).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => asked.join(" ")).toContain("files.company.example");
  await expect(page.getByText(/Drag & drop IFC/).first()).toBeVisible({ timeout: 40_000 });
  expect(fetched).toBe(0);
});

test("an embedded Kubiro registers no service worker, the normal one does", async ({ page }) => {
  // Real addresses and a real server for the page: a service worker does not go through the test's own routes, and Chromium
  // lets a page that came from no network address show nothing from localhost.
  const server = http.createServer((_q, a) => a.writeHead(200, { "content-type": "text/html" }).end(hostPage("", "http://localhost:4173")));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  const frame = await (await page.waitForSelector("#k")).contentFrame();
  await expect(frame!.locator("header")).toBeVisible({ timeout: 40_000 });
  const count = () => frame!.evaluate(async () => (navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0));
  await frame!.waitForLoadState("load");
  await frame!.waitForTimeout(1500); // nothing to wait for: the registration must not come
  expect(await count()).toBe(0);
  server.close();
  server.closeAllConnections();

  await page.goto("/");
  expect(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => new URL(r.active!.scriptURL).pathname))).toBe("/sw.js");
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
