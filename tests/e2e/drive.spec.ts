import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

// K-08: Google Drive links in the browser, against a mocked Google API. The key is fixed when the site is built, so this
// spec builds its own copy of the site with a dummy key (into dist-drive, ~1 minute) and serves it on a free port.
// Requires nothing else; no real Google account, key or file is used.
const KEY = "AIzaDummyKeyForTests0123456789abc";
let server: { url: string; close: () => Promise<void> } | undefined;

/** A fixed port can be taken by another program on the same computer. */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  execSync("npx vite build --outDir dist-drive --emptyOutDir", { stdio: "ignore", env: { ...process.env, VITE_GOOGLE_API_KEY: KEY } });
  const { preview } = await import("vite");
  const s = await preview({ build: { outDir: "dist-drive" }, preview: { port: await freePort(), strictPort: true, host: "127.0.0.1" }, logLevel: "silent" });
  const address = s.httpServer.address() as AddressInfo;
  server = { url: `http://127.0.0.1:${address.port}`, close: () => new Promise<void>((r) => (s.httpServer.close(() => r()), void 0)) };
});
test.afterAll(async () => {
  await server?.close();
});

const ROOT = "1RootFolderIdAAAAAAAAAAAAAAAAAAAAAA";
const SUB = "1SubFolderIdBBBBBBBBBBBBBBBBBBBBBBB";
const FILE_A = "1FileAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const FILE_B = "1FileBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const cors = { "access-control-allow-origin": "*" };
const json = (body: unknown, status = 200) => ({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });

test("a Drive folder link opens the models of the folder and of its sub-folder", async ({ page }) => {
  const stl = readFileSync("tests/fixtures/box.stl");
  const obj = readFileSync("tests/fixtures/two-boxes.obj");
  await page.route("https://www.googleapis.com/drive/v3/files**", (route) => {
    const u = new URL(route.request().url());
    expect(u.searchParams.get("key")).toBe(KEY);
    if (u.searchParams.get("alt") === "media") {
      const id = u.pathname.split("/").pop();
      return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/octet-stream" }, body: id === FILE_A ? stl : obj });
    }
    const q = u.searchParams.get("q") ?? "";
    if (q.includes(`'${ROOT}'`))
      return route.fulfill(json({ files: [
        { id: SUB, name: "Sub", mimeType: "application/vnd.google-apps.folder" },
        { id: FILE_A, name: "outer.stl", mimeType: "model/stl", size: String(stl.length), md5Checksum: "a" },
        { id: "1DocCCCCCCCCCCCCCCCCCCCCCCCCCCCCC", name: "notes", mimeType: "application/vnd.google-apps.document" },
      ] }));
    if (q.includes(`'${SUB}'`)) return route.fulfill(json({ files: [{ id: FILE_B, name: "inner.obj", mimeType: "text/plain", size: String(obj.length), md5Checksum: "b" }] }));
    return route.fulfill(json({ error: { message: "unexpected" } }, 404));
  });
  page.on("dialog", (d) => void d.accept());
  await page.goto(server!.url + "/?open=" + encodeURIComponent(`https://drive.google.com/drive/folders/${ROOT}?usp=sharing`));
  await expect(page.getByTestId("file-name").filter({ hasText: "outer.stl" })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId("file-name").filter({ hasText: "inner.obj" })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByTestId("file-name")).toHaveCount(2);
});

test("Drive says the key is refused: the message names the key, not the sharing", async ({ page }) => {
  await page.route("https://www.googleapis.com/drive/v3/files**", (route) =>
    route.fulfill(json({ error: { code: 403, message: "Requests from referer https://x are blocked.", errors: [{ reason: "forbidden" }], status: "PERMISSION_DENIED", details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_HTTP_REFERRER_BLOCKED" }] } }, 403)),
  );
  await page.goto(server!.url + "/?open=" + encodeURIComponent(`https://drive.google.com/file/d/${FILE_A}/view`));
  await expect(page.getByText(/Google rejected the API key for this website/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/not shared|private|permission to open/i)).toHaveCount(0);
});

test("a Drive file that is not shared says so", async ({ page }) => {
  await page.route("https://www.googleapis.com/drive/v3/files**", (route) =>
    route.fulfill(json({ error: { code: 404, message: "File not found", errors: [{ reason: "notFound" }] } }, 404)),
  );
  await page.goto(server!.url + "/?open=" + encodeURIComponent(`https://drive.google.com/file/d/${FILE_B}/view`));
  await expect(page.getByText(/shared|public|anyone with the link/i).first()).toBeVisible({ timeout: 20_000 });
});
