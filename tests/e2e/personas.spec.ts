import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Goal-driven scenarios of clearly different users: a BIM coordinator, a phone user, a keyboard user, somebody without
// a network, somebody with damaged files, and somebody who does everything the app was not made for.
// Requires a production build (`npm run build`).
//
// `test.fail` marks a reproduced bug that is still open: the test states the right behaviour, runs every time, and
// turns the suite red as soon as the bug is fixed. The fix then removes the `test.fail` line and keeps the test.

const fixture = (name: string) => `tests/fixtures/${name}`;
const fileInput = "input[type=file] >> nth=0";
const names = (page: Page) => page.getByTestId("file-name");
const tab = (page: Page, name: string) =>
  page.getByRole("complementary").getByRole("button", { name: new RegExp(`^${name}`) }).click();
const camera = (page: Page) =>
  page.locator("main canvas").first().evaluate((c) => [c.dataset.camPos, c.dataset.camTarget].join("|"));
/** The error bar at the bottom of the screen (its close button is the only red text button there). */
const errorText = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll("button.text-red-300")).map((b) => b.parentElement?.innerText ?? "").join(" "));
const sampleReady = (page: Page) => expect(names(page)).toHaveCount(3, { timeout: 40_000 });
const file = (name: string, buffer: Buffer) => ({ name, mimeType: "application/octet-stream", buffer });
const runClash = async (page: Page) => {
  await tab(page, "Clash");
  await page.getByRole("button", { name: "Run Clash Detection" }).click();
  await expect(page.getByTestId("clash-status").first()).toBeVisible({ timeout: 40_000 });
};

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => {
    throw new Error("page error: " + e.message);
  });
});

test.describe("damaged and wrong files", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
  });

  test("a file that cannot be opened leaves the open models alone and says so", async ({ page }) => {
    await page.setInputFiles(fileInput, file("empty.ifc", Buffer.alloc(0)));
    await expect.poll(() => errorText(page)).toContain("empty.ifc");
    await expect(names(page)).toHaveCount(3);
  });

  test("an IFC file cut off half way is not shown as if it were complete", async ({ page }) => {
    test.fail(true, "open bug: the part that arrived is shown without a word");
    // a real coordination file: the structure model of the sample project, with its last 20 % missing
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("model-download").nth(1).click()]);
    const whole = readFileSync(await download.path());
    await page.setInputFiles(fileInput, file("cut.ifc", whole.subarray(0, Math.floor(whole.length * 0.8))));
    await expect(names(page).filter({ hasText: "cut.ifc" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/incomplete|damaged|cut off|truncated/i).first()).toBeVisible({ timeout: 3000 });
  });

  test("every file that failed is named when several are opened together", async ({ page }) => {
    test.fail(true, "open bug: only the last error is shown, often without a file name");
    await page.setInputFiles(fileInput, [
      file("good.glb", readFileSync(fixture("red-box.glb"))),
      file("first.glb", readFileSync(fixture("red-box.glb")).subarray(0, 700)),
      file("second.ifc", Buffer.alloc(0)),
    ]);
    await expect(names(page)).toHaveCount(1, { timeout: 20_000 });
    await expect.poll(() => errorText(page), { timeout: 3000 }).toMatch(/first\.glb[\s\S]*second\.ifc/);
  });

  test("a file type that is left out of a mixed selection is mentioned", async ({ page }) => {
    test.fail(true, "open bug: unsupported files are dropped silently when another file is supported");
    await page.setInputFiles(fileInput, [file("storeys.ifc", readFileSync(fixture("storeys.ifc"))), file("photo.jpg", Buffer.from("x"))]);
    await expect(names(page)).toHaveCount(1, { timeout: 20_000 });
    await expect.poll(() => errorText(page), { timeout: 3000 }).toContain("photo.jpg");
  });

  for (const [name, content] of [
    ["login-page.ifc", "<!doctype html><html><body>Please sign in</body></html>"],
    ["not-a-model.glb", "this is not a model, only some text"],
  ]) {
    test(`a wrong file gets a message a person can act on: ${name}`, async ({ page }) => {
      test.fail(true, "open bug: the raw JavaScript error is shown");
      await page.setInputFiles(fileInput, file(name, Buffer.from(content)));
      await expect.poll(() => errorText(page)).not.toBe("");
      expect(await errorText(page)).toContain(name);
      expect(await errorText(page)).not.toMatch(/undefined|typed array|not valid JSON|DataView/);
    });
  }
});

test.describe("BIM coordinator", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
  });

  test("issues survive a reload and re-importing the own BCF file does not double them", async ({ page }) => {
    await tab(page, "Issues");
    for (const title of ["Árvíztűrő <b>&\"1", "Second"]) {
      await page.getByTestId("issue-new").click();
      await page.getByLabel("Title").fill(title);
      await page.getByTestId("issue-create-submit").click();
    }
    await expect(page.getByTestId("issue-item")).toHaveCount(2);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("bcf-export").click()]);
    await page.getByTestId("bcf-file-input").setInputFiles(file("i.bcfzip", readFileSync(await download.path())));
    await expect(page.getByTestId("issue-item")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Árvíztűrő <b>&\"1" })).toBeVisible();
    await page.reload();
    await tab(page, "Issues");
    await expect(page.getByTestId("issue-item")).toHaveCount(2);
  });

  test("a comment being written stays with its own issue", async ({ page }) => {
    test.fail(true, "open bug: the unsent comment moves to the next issue that is opened");
    await tab(page, "Issues");
    for (const title of ["First", "Second"]) {
      await page.getByTestId("issue-new").click();
      await page.getByLabel("Title").fill(title);
      await page.getByTestId("issue-create-submit").click();
    }
    await page.getByRole("button", { name: "First" }).click();
    await page.getByLabel("Add a comment").fill("only about the first one");
    await page.getByRole("button", { name: "Second" }).click();
    await expect(page.getByLabel("Add a comment")).toHaveCount(1);
    expect(await page.getByLabel("Add a comment").inputValue()).toBe("");
  });

  test("a clash marked as approved is still approved after running the check again", async ({ page }) => {
    test.fail(true, "open bug: every run sets all clashes back to Open");
    await runClash(page);
    const status = page.getByTestId("clash-status").first();
    await status.click();
    await status.click();
    await expect(status).toHaveText("Approved");
    await page.getByRole("button", { name: "Run Clash Detection" }).click();
    // the run is over when the button is back
    await expect(page.getByRole("button", { name: "Run Clash Detection" })).toBeVisible({ timeout: 40_000 });
    await page.waitForTimeout(1000);
    expect(await status.innerText()).toBe("Approved");
  });

  test("clash results leave with the models they belong to", async ({ page }) => {
    await runClash(page);
    await tab(page, "Files");
    const removeAll = page.getByTestId("remove-all");
    await removeAll.click();
    await expect(names(page), "the first click only asks").toHaveCount(3);
    await removeAll.click();
    await expect(names(page)).toHaveCount(0);
    await tab(page, "Clash");
    await expect(page.getByTestId("clash-status")).toHaveCount(0);
  });

  test("removing a checked model does not turn the result into 'no clashes found'", async ({ page }) => {
    test.fail(true, "open bug: the remaining models are reported as free of clashes although no check has run on them");
    await runClash(page);
    await tab(page, "Files");
    await page.getByRole("button", { name: "Remove model" }).last().click();
    await expect(names(page)).toHaveCount(2);
    await tab(page, "Clash");
    await expect(page.getByTestId("clash-status")).toHaveCount(0);
    await expect(page.getByText(/No clashes found/)).toHaveCount(0, { timeout: 3000 });
  });
});

test.describe("keyboard only", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
  });

  const moves = async (page: Page, key: string) => {
    const before = await camera(page);
    await page.keyboard.down(key);
    await page.waitForTimeout(500);
    await page.keyboard.up(key);
    await page.waitForTimeout(300);
    return (await camera(page)) !== before;
  };

  test("W moves the camera, also after a checkbox was used", async ({ page }) => {
    test.fail(true, "open bug: a focused checkbox or slider switches off every shortcut");
    expect(await moves(page, "w"), "right after the start").toBe(true);
    await page.getByRole("complementary").getByRole("checkbox").first().focus();
    expect(await moves(page, "w"), "with a checkbox focused").toBe(true);
  });

  test("Space on a focused button presses it without flying the camera", async ({ page }) => {
    test.fail(true, "open bug: Space presses the button and moves the camera up");
    const edges = page.getByRole("main").getByRole("button", { name: "Edges", exact: true });
    await edges.focus();
    expect(await moves(page, "Space")).toBe(false);
    await expect(edges).toHaveAttribute("aria-pressed", "false");
  });

  test("the model behind an open dialog does not move", async ({ page }) => {
    test.fail(true, "open bug: shortcuts keep working on the model under the dialog");
    await page.getByTestId("nav-modules").click();
    await expect(page.getByTestId("modules-dialog")).toBeVisible();
    expect(await moves(page, "w")).toBe(false);
  });

  test("a dialog takes the keyboard focus when it opens", async ({ page }) => {
    test.fail(true, "open bug: focus stays on the page behind, Tab never reaches the dialog");
    await page.getByTestId("nav-modules").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("modules-dialog")).toBeVisible();
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  });
});

test.describe("no network", () => {
  for (const name of ["layers.dxf", "box.step", "plan.pdf"]) {
    test(`offline after one visit, a first ${name} either opens or says that the network is needed`, async ({ page, context }) => {
      test.fail(true, "open bug: a raw 'failed to fetch' error is shown");
      await page.goto("/");
      await sampleReady(page);
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await expect
        .poll(() => page.evaluate(async () => !!(await caches.match(new URL("wasm/web-ifc.wasm", location.href), { ignoreSearch: true }))), { timeout: 60_000 })
        .toBe(true);
      await context.setOffline(true);
      await page.reload();
      await sampleReady(page);
      await page.setInputFiles(fileInput, fixture(name));
      await expect
        .poll(async () => (await names(page).filter({ hasText: name }).count()) > 0 || /offline|internet|connection/i.test(await errorText(page)), { timeout: 15_000 })
        .toBe(true);
    });
  }
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("tapping a clash shows the clash, not the list that covers it", async ({ page }) => {
    test.fail(true, "open bug: the camera flies to the clash behind the full-screen panel");
    await page.goto("/");
    await page.getByTestId("sidebar-reopen").tap({ timeout: 40_000 });
    await runClash(page);
    await page.getByText(/^A: /).first().tap();
    await expect(page.getByTestId("inspector-aside")).toBeHidden({ timeout: 3000 });
  });

  test("turning the phone keeps the model and the chosen tool", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("sidebar-reopen")).toBeVisible({ timeout: 40_000 });
    const root = page.locator(".h-dvh");
    for (const size of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      await expect.poll(async () => Math.round((await root.boundingBox())!.width)).toBe(size.width);
      await expect(page.locator("main canvas").first()).toBeVisible();
      await expect(page.getByTestId("inspector-aside")).toBeHidden();
    }
  });
});

test.describe("everything it was not made for", () => {
  test("files handed over one after the other on the start screen all arrive", async ({ page }) => {
    test.fail(true, "open bug: while the sample is shown every open replaces the workspace, so only one file is left");
    // the desktop app passes on files like this when several are opened from the file manager
    type Bridge = { kubiroDesktop: unknown; __open: (f: { name: string; data: Uint8Array }[]) => void };
    await page.addInitScript(() => {
      const w = window as unknown as Bridge;
      w.kubiroDesktop = {
        platform: "test",
        onOpenFiles(cb: Bridge["__open"]) {
          w.__open = cb;
          return () => undefined;
        },
      };
    });
    await page.goto("/");
    await sampleReady(page);
    const files = ["red-box.glb", "box.stl", "storeys.ifc"];
    await page.evaluate((list) => {
      const w = window as unknown as Bridge;
      for (const f of list) w.__open([{ name: f.name, data: Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)) }]);
    }, files.map((name) => ({ name, data: readFileSync(fixture(name)).toString("base64") })));
    await expect(names(page).filter({ hasText: /_/ }), "the sample is gone").toHaveCount(0, { timeout: 20_000 });
    await expect(names(page)).toHaveCount(files.length, { timeout: 8000 });
  });

  test("ten formats at once all open", async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
    const ten = ["red-box.glb", "box.stl", "box.ply", "box.wrl", "two-boxes.obj", "two-boxes.dae", "two-boxes.3mf", "storeys.ifc", "layers.dxf", "plan.svg"];
    await page.setInputFiles(fileInput, ten.map(fixture));
    await expect(names(page)).toHaveCount(ten.length, { timeout: 40_000 });
    expect(await errorText(page)).toBe("");
  });

  test("extreme window sizes do not break the view", async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
    for (const [width, height] of [[200, 150], [3000, 300], [320, 1800], [1280, 800]]) await page.setViewportSize({ width, height });
    await expect(page.getByTestId("error-retry")).toHaveCount(0);
    const box = (await page.locator("main canvas").first().boundingBox())!;
    expect(box.width).toBeGreaterThan(600);
    expect(box.height).toBeGreaterThan(500);
  });

  test("damaged saved settings do not stop the start", async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
    await page.evaluate(() => {
      for (const store of [localStorage, sessionStorage]) for (const k of Object.keys(store)) store.setItem(k, "{broken");
    });
    await page.reload();
    await sampleReady(page);
  });

  test("broken links open the app, not an error screen", async ({ page }) => {
    for (const q of ["?open=notaurl", "?open=javascript:alert(1)", "?open=%E0%A4%A&lang=%00", "#v=garbage"]) {
      await page.goto("about:blank");
      await page.goto("/" + q);
      await expect(page.getByTestId("header-actions"), q).toBeVisible();
      await expect(page.getByTestId("error-retry"), q).toHaveCount(0);
    }
  });
});
