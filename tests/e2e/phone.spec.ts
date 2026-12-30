import { expect, test, type CDPSession, type Page } from "@playwright/test";
import { openApp } from "./camera";

// A phone-sized touch screen (iPhone 13 class). Requires a production build (`npm run build`).
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw new Error("page error: " + e.message);
  });
  await openApp(page);
});

const sessions = new WeakMap<Page, Promise<CDPSession>>();
const touch = async (page: Page, type: "touchStart" | "touchMove" | "touchEnd", x?: number, y?: number) => {
  if (!sessions.has(page)) sessions.set(page, page.context().newCDPSession(page));
  const cdp = await sessions.get(page)!;
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: type === "touchEnd" ? [] : [{ x: x!, y: y!, id: 1 }],
  });
};

test("phone: the side panel fills the screen without overflowing, and steps aside once a model is loaded", async ({ page }) => {
  const aside = page.getByTestId("inspector-aside");
  const reopen = page.getByTestId("sidebar-reopen");
  // At the start the panel is there only until the demo building is in; then it has stepped aside and is opened by hand.
  await expect(reopen, "the panel steps aside once the first model is in").toBeVisible({ timeout: 20_000 });
  await expect(aside).toBeHidden();
  await reopen.click();
  await expect(aside).toBeVisible();
  const box = (await aside.boundingBox())!;
  expect(Math.round(box.width), "the panel is exactly as wide as the screen").toBe(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scrolling").toBe(true);
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(aside, "the model is shown, not the panel").toBeHidden({ timeout: 20_000 });
  await reopen.click();
  await expect(aside).toBeVisible();
});

// The start screen shows the demo building with the panel folded away. Opening a file used to unfold the panel over
// the whole phone screen, so the model that was just opened could not be seen.
test("phone: a file opened over the demo building shows the model, not the panel", async ({ page }) => {
  const aside = page.getByTestId("inspector-aside");
  const reopen = page.getByTestId("sidebar-reopen");
  await expect(reopen, "the demo building is shown, the panel folded away").toBeVisible({ timeout: 20_000 });
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/storeys.ifc");
  await page.waitForTimeout(1500);
  await expect(aside, "the opened model is shown, not the panel").toBeHidden();
  await reopen.click();
  await expect(page.getByText("storeys.ifc").first(), "the file is in the list").toBeVisible({ timeout: 20_000 });
});

test("phone: press-and-hold shows a loupe, keeps the camera still and places the point where the finger lifts", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByTestId("inspector-aside")).toBeHidden({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await page.locator("main").getByRole("button", { name: "Measure", exact: true }).click();
  const b = (await page.locator("main canvas").first().boundingBox())!;
  const shot = () => page.locator("main canvas").first().screenshot();
  // the camera readings the viewport publishes on its canvas (position, target, orientation)
  const camera = () =>
    page.locator("main canvas").first().evaluate((c) => [c.dataset.camPos, c.dataset.camTarget, c.dataset.camQuat].join("|"));
  const place = async (fx: number, fy: number, tx: number, ty: number) => {
    const x = b.x + b.width * fx;
    const y = b.y + b.height * fy;
    await touch(page, "touchStart", x, y);
    await page.waitForTimeout(450);
    await expect(page.getByTestId("measure-loupe"), "the loupe is up while the finger is down").toBeVisible();
    const before = await shot();
    const camBefore = await camera();
    expect(camBefore, "the camera is published").toContain(",");
    await touch(page, "touchMove", b.x + b.width * tx, b.y + b.height * ty);
    await page.waitForTimeout(150);
    expect(await camera(), "the camera stays still while the finger holds and moves").toBe(camBefore);
    await touch(page, "touchEnd");
    await expect(page.getByTestId("measure-loupe"), "the loupe goes when the finger lifts").toBeHidden();
    return before;
  };
  await place(0.45, 0.5, 0.46, 0.5);
  await place(0.55, 0.52, 0.56, 0.52);
  await page.getByTestId("sidebar-reopen").click();
  // the tab's badge counts the one finished measurement
  await expect(page.getByRole("complementary").getByRole("button", { name: /^Measure 1$/ })).toBeVisible();
  await page.getByRole("complementary").getByRole("button", { name: /^Measure 1$/ }).click();
  await expect(page.getByText(/\d+\.\d{3} m|\d+ mm|\d+\.\d cm/).first()).toBeVisible();
});

test("phone: dragging at once still turns the view and shows no loupe", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByTestId("inspector-aside")).toBeHidden({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await page.locator("main").getByRole("button", { name: "Measure", exact: true }).click();
  const b = (await page.locator("main canvas").first().boundingBox())!;
  const x = b.x + b.width * 0.5;
  const y = b.y + b.height * 0.5;
  await touch(page, "touchStart", x, y);
  await touch(page, "touchMove", x + 40, y + 10);
  await page.waitForTimeout(450);
  await expect(page.getByTestId("measure-loupe")).toHaveCount(0);
  await touch(page, "touchEnd");
});

test("phone: the app is exactly as tall as the visible screen (not the taller 100vh) and nothing scrolls", async ({ page }) => {
  await page.locator(".h-dvh").waitFor();
  const m = await page.evaluate(() => {
    const root = document.querySelector(".h-dvh") as HTMLElement;
    const r = root.getBoundingClientRect();
    return { h: Math.round(r.height), w: Math.round(r.width), ih: window.innerHeight, iw: window.innerWidth, sh: document.documentElement.scrollHeight };
  });
  expect(m.h).toBe(m.ih);
  expect(m.w).toBe(m.iw);
  expect(m.sh).toBeLessThanOrEqual(m.ih);
});

test("phone: while the panel covers the screen nothing floats on top of it and its close button is reachable", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/red-box.glb");
  await expect(page.getByTestId("inspector-aside")).toBeHidden({ timeout: 20_000 });
  await page.getByTestId("sidebar-reopen").click();
  const close = page.getByRole("button", { name: "Close panel" });
  const box = (await close.boundingBox())!;
  const top = await page.evaluate(
    ([x, y]) => (document.elementFromPoint(x, y) as HTMLElement | null)?.closest("button")?.getAttribute("aria-label") ?? "",
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(top).toBe("Close panel");
  // the bottom toolbar is behind the panel, not drawn over it
  const dockTop = await page.evaluate(() => {
    const el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 40) as HTMLElement | null;
    return !!el?.closest('[data-testid="inspector-aside"]');
  });
  expect(dockTop).toBe(true);
});

// Real touches hit whatever is on top: no header button may sit under another element.
test("phone: header buttons are not covered by the logo or the full-screen button", async ({ page }) => {
  const bar = page.getByTestId("header-actions");
  await expect(bar).toBeVisible({ timeout: 40_000 }); // start-up on a busy machine
  await page.keyboard.press("Escape"); // a start-up dialog would cover the header
  await expect(page.locator("div.fixed.inset-0.z-50")).toHaveCount(0);
  const covered = await page.evaluate(() => {
    const barEl = document.querySelector('[data-testid="header-actions"]')!;
    const bb = barEl.getBoundingClientRect();
    const out: string[] = [];
    for (const btn of Array.from(barEl.querySelectorAll("button"))) {
      const r = btn.getBoundingClientRect();
      const x = Math.min(Math.max(r.left + r.width / 2, bb.left + 1), bb.right - 1);
      if (x < r.left || x > r.right) continue; // scrolled out of view
      const hit = document.elementFromPoint(x, r.top + r.height / 2);
      if (hit && !btn.contains(hit)) out.push(`${btn.getAttribute("data-testid") ?? btn.getAttribute("aria-label")} covered by ${hit.tagName}`);
    }
    return out;
  });
  expect(covered).toEqual([]);
  // and the visible part of the Modules button really opens the Modules panel
  await bar.evaluate((el) => el.scrollTo({ left: 99999 }));
  await page.getByTestId("nav-modules").click({ timeout: 5000 });
  await expect(page.getByRole("dialog").first()).toBeVisible();
});
