import { expect, test, type Page } from "@playwright/test";
import { afterFraming } from "./camera";

// The app's first start can take well over 5 s on a busy CI runner (WASM, service worker, other workers in parallel):
// wait for the header once, with a start-up allowance, before the checks with their usual short timeouts.
const gotoApp = async (page: Page) => {
  await page.goto("/");
  await expect(page.locator("header")).toBeVisible({ timeout: 30_000 });
};

// Desktop window sizes: a small laptop, full HD and a big monitor. The same layout rules must hold in each:
// nothing overflows the window, the 3D view fills the space beside the panel, and a click still selects.
for (const [name, width, height] of [["small laptop", 1024, 600], ["full HD", 1920, 1080], ["big monitor", 2560, 1300]] as const) {
  test(`desktop ${name} (${width}x${height}): nothing overflows, the 3D view fills its area and clicking selects`, async ({ page }) => {
    page.on("pageerror", (e) => {
      throw new Error("page error: " + e.message);
    });
    await page.setViewportSize({ width, height });
    await gotoApp(page);
    await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
    await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
    await afterFraming(page); // the click below is aimed at the middle of the picture, so wait until the framing has finished
    const m = await page.evaluate(() => {
      const d = document.documentElement;
      const c = document.querySelector("main canvas") as HTMLCanvasElement;
      const r = c.getBoundingClientRect();
      const dock = document.querySelector('[data-testid="main-dock"]') as HTMLElement | null;
      const dr = dock?.getBoundingClientRect();
      return {
        overflowX: d.scrollWidth > window.innerWidth,
        overflowY: d.scrollHeight > window.innerHeight,
        canvas: { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom },
        dockInside: !!dr && dr.bottom <= window.innerHeight + 1 && dr.top >= 0,
        iw: window.innerWidth,
        ih: window.innerHeight,
      };
    });
    expect(m.overflowX, "no sideways scrolling").toBe(false);
    expect(m.overflowY, "no vertical scrolling").toBe(false);
    expect(m.canvas.right, "the 3D view ends at the window edge").toBeLessThanOrEqual(m.iw + 1);
    expect(m.canvas.bottom, "the 3D view ends at the window edge").toBeLessThanOrEqual(m.ih + 1);
    expect(m.canvas.w, "the 3D view is wide").toBeGreaterThan(m.iw * 0.4);
    expect(m.canvas.h, "the 3D view is tall").toBeGreaterThan(m.ih * 0.5);
    expect(m.dockInside, "the toolbar is inside the window").toBe(true);
    const b = (await page.locator("main canvas").first().boundingBox())!;
    await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.5);
    await expect(page.getByText("RedBox").first()).toBeVisible({ timeout: 5_000 });
    // the canvas has a real drawing buffer of its own size (no blurry stretched picture)
    const buf = await page.evaluate(() => {
      const c = document.querySelector("main canvas") as HTMLCanvasElement;
      return { bw: c.width, cw: c.clientWidth, dpr: window.devicePixelRatio };
    });
    expect(Math.abs(buf.bw - buf.cw * buf.dpr)).toBeLessThanOrEqual(Math.max(2, buf.dpr * 2));
  });
}

// A header that does not fit used to show half a button ("Do", "Me") at the common 1280 px laptop width.
for (const width of [1100, 1280, 1366, 1440, 1536, 1920]) {
  test(`desktop header at ${width} px shows whole buttons only (nothing is cut off)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await gotoApp(page);
    await expect(page.locator("header")).toBeVisible();
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll("header *")]
        .filter((el) => {
          const s = getComputedStyle(el);
          return (s.overflowX === "auto" || s.overflowX === "hidden" || s.overflowX === "scroll") && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1;
        })
        .map((el) => `${el.tagName}.${String(el.className).slice(0, 40)} ${el.scrollWidth}>${el.clientWidth}`),
    );
    expect(cut, "header parts that are wider than the space they got").toEqual([]);
  });
}

// Desktop app: a file the operating system hands over ("Open with Kubiro", a double-click on a model) opens like a
// dropped file. The Electron bridge is faked here; the real one is electron/preload.cjs.
test("desktop app: a file handed over by the operating system opens, also when it arrives before the app is ready", async ({ page }) => {
  await page.addInitScript(() => {
    const bytes = Uint8Array.from(atob("Z2xURgIAAAA="), (c) => c.charCodeAt(0)); // not a valid model: only the hand-over is tested
    (window as unknown as { __handed: number }).__handed = 0;
    (window as unknown as { kubiroDesktop: unknown }).kubiroDesktop = {
      platform: "test",
      onOpenFiles(cb: (f: { name: string; data: Uint8Array }[]) => void) {
        (window as unknown as { __handed: number }).__handed++;
        setTimeout(() => cb([{ name: "handed-over.glb", data: bytes }]), 50); // the OS file waited for the listener
        return () => undefined;
      },
    };
  });
  await gotoApp(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __handed: number }).__handed)).toBe(1);
  // the file went through the normal opening path: it is listed (a broken one is reported by name instead of vanishing)
  await expect(page.getByText("handed-over.glb").first()).toBeVisible({ timeout: 20_000 });
});

// Desktop app: a dropped project folder that only holds shortcuts opens the models they point to. The window sends
// the dropped folder's path; the main process (electron/shortcuts.cjs, unit-tested) finds and follows the shortcuts.
test("desktop app: dropping a folder of shortcuts opens the models they point to and lists the ones it could not", async ({ page }) => {
  const fs = await import("node:fs");
  const glb = Array.from(fs.readFileSync("tests/fixtures/red-box.glb"));
  await page.addInitScript((bytes) => {
    (window as unknown as { __asked: string[][] }).__asked = [];
    (window as unknown as { kubiroDesktop: unknown }).kubiroDesktop = {
      platform: "win32",
      onOpenFiles: () => () => undefined,
      pathForFile: (f: File) => (f.name === "pkg" ? "D:\\Jobs\\pkg" : ""),
      resolveShortcuts: async (paths: string[]) => {
        (window as unknown as { __asked: string[][] }).__asked.push(paths);
        return {
          files: [{ name: "linked-red-box.glb", data: new Uint8Array(bytes) }],
          unresolved: [{ shortcut: "D:\\Jobs\\pkg\\Old.lnk", target: "E:\\gone\\old.ifc", reason: "missing" }],
        };
      },
    };
  }, glb);
  await gotoApp(page);
  await page.evaluate(() => {
    const folder = new File([], "pkg");
    const entry = { isFile: false, isDirectory: true, name: "pkg", createReader: () => ({ readEntries: (ok: (e: unknown[]) => void) => ok([]) }) };
    const ev = new DragEvent("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "dataTransfer", { value: { files: [folder], items: [{ kind: "file", webkitGetAsEntry: () => entry }] } });
    document.querySelector("canvas")!.dispatchEvent(ev);
  });
  await expect(page.getByText("linked-red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => (window as unknown as { __asked: string[][] }).__asked)).toEqual([["D:\\Jobs\\pkg"]]);
  const dialog = page.getByTestId("shortcut-dialog");
  await expect(dialog).toContainText("1 shortcut(s) could not be opened");
  await expect(dialog).toContainText("E:\\gone\\old.ifc");
  await expect(page.getByText("The folder holds no file that Kubiro can open.")).toHaveCount(0);
});

test("desktop keyboard: 1-4 switch the standard views and Ctrl+O opens the file chooser", async ({ page }) => {
  await gotoApp(page);
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/red-box.glb");
  await expect(page.getByText("red-box.glb").first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  const canvas = page.locator("main canvas").first();
  const shot = async () => (await canvas.screenshot()).toString("base64");
  const iso = await shot();
  await page.keyboard.press("2");
  await page.waitForTimeout(900);
  const top = await shot();
  expect(top, "Top is a different picture than 3D").not.toBe(iso);
  await page.keyboard.press("1");
  await page.waitForTimeout(900);
  expect(await shot(), "1 goes back to the 3D view").toBe(iso);
  await page.keyboard.press("3");
  await page.waitForTimeout(900);
  const front = await shot();
  expect(front).not.toBe(iso);
  expect(front).not.toBe(top);
  // Ctrl+O asks the system file picker (stubbed: the native dialog cannot be driven)
  await page.evaluate(() => {
    (window as unknown as { __picks: number }).__picks = 0;
    (window as unknown as { showOpenFilePicker: () => Promise<never> }).showOpenFilePicker = async () => {
      (window as unknown as { __picks: number }).__picks++;
      throw new DOMException("cancelled", "AbortError");
    };
  });
  await page.keyboard.press("Control+o");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __picks: number }).__picks)).toBe(1);
});

// The header's own tabs (shown from 1440 px) open the same side panel tabs; below that they are hidden, not cut off.
test("desktop header tabs open the side panel tab at 1600 px and are hidden at 1280 px", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await gotoApp(page);
  const nav = page.locator("header nav");
  await expect(nav).toBeVisible();
  const tab = (name: RegExp) => page.getByRole("complementary").getByRole("button", { name });
  const ACTIVE = /bg-sky-500\/15/;
  await expect(tab(/^Measure( \d+)?$/)).not.toHaveClass(ACTIVE);
  await nav.getByRole("button", { name: "Measurements", exact: true }).click();
  await expect(tab(/^Measure( \d+)?$/)).toHaveClass(ACTIVE);
  await nav.getByRole("button", { name: "Layers", exact: true }).click();
  await expect(tab(/^Layers( \d+)?$/)).toHaveClass(ACTIVE);
  await expect(tab(/^Measure( \d+)?$/)).not.toHaveClass(ACTIVE);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(nav).toBeHidden();
});

// Accessibility basics: every visible button, field and slider has a name a screen reader (or a voice-control user) can use.
test("every visible control has an accessible name, in each side panel tab", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await gotoApp(page);
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const unnamed = () =>
    page.evaluate(() => {
      const out: string[] = [];
      for (const el of document.querySelectorAll("button,[role=button],input:not([type=hidden]),select,textarea,a[href]")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const labelFor = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : "";
        const name = (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || labelFor || el.closest("label")?.textContent || el.getAttribute("placeholder") || "").trim();
        if (!name) out.push(`${el.tagName} ${el.getAttribute("data-testid") ?? ""} ${el.outerHTML.slice(0, 100)}`);
      }
      return out;
    });
  expect(await unnamed(), "files tab").toEqual([]);
  for (const tab of [/^Layers/, /^Search/, /^Tree/, /^Views/, /^Issues/, /^Clash/, /^Measure/]) {
    await page.getByRole("complementary").getByRole("button", { name: tab }).first().click();
    await page.waitForTimeout(300);
    expect(await unnamed(), `tab ${tab}`).toEqual([]);
  }
});

// Narrow windows and tablets: when the header buttons do not all fit they scroll sideways and the hidden edge is
// faded, so a half-visible button reads as "more this way". Wide windows show everything and no fade.
test("header buttons that do not fit fade at the hidden edge; wide windows have no fade", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1000 });
  await gotoApp(page);
  const bar = page.getByTestId("header-actions");
  await expect(bar).toHaveAttribute("data-scrollable", "true");
  expect(await bar.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage)).toContain("gradient");
  // scrolled to the end: only the left edge fades
  await expect
    .poll(async () => {
      await bar.evaluate((el) => el.scrollTo({ left: 99999 })); // buttons that appear late move the end: scroll again
      return bar.evaluate((el) => getComputedStyle(el).maskImage);
    }).toMatch(/^linear-gradient\(to right, rgba\(0, 0, 0, 0\) 0px, rgb\(0, 0, 0\) 28px, rgb\(0, 0, 0\) 100%\)$/);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await expect(bar).toHaveAttribute("data-scrollable", "false");
  expect(await bar.evaluate((el) => getComputedStyle(el).maskImage)).toBe("none");
});

// The fade hook must attach its observers once per header element, not on every App render.
test("header fade does not pile up observers while the app re-renders", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __obs: number };
    w.__obs = 0;
    const MO = window.MutationObserver;
    const origObserve = MO.prototype.observe;
    MO.prototype.observe = function (this: MutationObserver, target: Node, opts?: MutationObserverInit) {
      if (target instanceof HTMLElement && target.dataset.testid === "header-actions") w.__obs++;
      return origObserve.call(this, target, opts);
    };
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoApp(page);
  await expect(page.getByTestId("header-actions")).toBeVisible();
  await page.waitForTimeout(1000);
  const before = await page.evaluate(() => (window as unknown as { __obs: number }).__obs);
  expect(before).toBeGreaterThan(0);
  // interactions that re-render the whole app
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("2");
    await page.keyboard.press("1");
    await page.keyboard.press("?");
    await page.keyboard.press("Escape");
  }
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => (window as unknown as { __obs: number }).__obs);
  expect(after, "observers set up on the header bar").toBe(before);
});
