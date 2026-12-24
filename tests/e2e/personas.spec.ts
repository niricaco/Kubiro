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
    // a real coordination file: the structure model of the sample project, with its last 20 % missing
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("model-download").nth(1).click()]);
    const whole = readFileSync(await download.path());
    await page.setInputFiles(fileInput, file("cut.ifc", whole.subarray(0, Math.floor(whole.length * 0.8))));
    await expect(names(page).filter({ hasText: "cut.ifc" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/incomplete|damaged|cut off|truncated/i).first()).toBeVisible({ timeout: 3000 });
  });

  test("every file that failed is named when several are opened together", async ({ page }) => {
    await page.setInputFiles(fileInput, [
      file("good.glb", readFileSync(fixture("red-box.glb"))),
      file("first.glb", readFileSync(fixture("red-box.glb")).subarray(0, 700)),
      file("second.ifc", Buffer.alloc(0)),
    ]);
    await expect(names(page)).toHaveCount(1, { timeout: 20_000 });
    await expect.poll(() => errorText(page), { timeout: 3000 }).toMatch(/first\.glb[\s\S]*second\.ifc/);
  });

  test("a file type that is left out of a mixed selection is mentioned", async ({ page }) => {
    await page.setInputFiles(fileInput, [file("storeys.ifc", readFileSync(fixture("storeys.ifc"))), file("photo.jpg", Buffer.from("x"))]);
    await expect(names(page)).toHaveCount(1, { timeout: 20_000 });
    await expect.poll(() => errorText(page), { timeout: 3000 }).toContain("photo.jpg");
  });

  for (const [name, content] of [
    ["login-page.ifc", "<!doctype html><html><body>Please sign in</body></html>"],
    ["not-a-model.glb", "this is not a model, only some text"],
  ]) {
    test(`a wrong file gets a message a person can act on: ${name}`, async ({ page }) => {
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

  test("a BCF file given to Open Models imports its issues and shows the Issues tab", async ({ page, browser }) => {
    await tab(page, "Issues");
    for (const title of ["From a colleague A", "From a colleague B"]) {
      await page.getByTestId("issue-new").click();
      await page.getByLabel("Title").fill(title);
      await page.getByTestId("issue-create-submit").click();
    }
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("bcf-export").click()]);
    const bytes = readFileSync(await download.path());
    // a second person with an empty browser receives the file and opens it like any other file
    const other = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    try {
      const p2 = await other.newPage();
      await p2.goto("/");
      await sampleReady(p2);
      await p2.setInputFiles(fileInput, file("issues.bcfzip", bytes));
      await expect(p2.getByTestId("issue-item")).toHaveCount(2, { timeout: 15_000 });
      await expect(p2.getByRole("button", { name: "From a colleague A" })).toBeVisible();
      expect(await errorText(p2)).toBe("");
    } finally {
      await other.close();
    }
  });

  test("a deleted issue can be brought back, in its old place with its comment", async ({ page }) => {
    await tab(page, "Issues");
    for (const title of ["First", "Second", "Third"]) {
      await page.getByTestId("issue-new").click();
      await page.getByLabel("Title").fill(title);
      await page.getByTestId("issue-create-submit").click();
    }
    const titles = () => page.getByTestId("issue-item").allInnerTexts().then((l) => l.map((x) => x.split("\n")[0].trim()));
    const before = await titles();
    await page.getByRole("button", { name: "Second" }).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByTestId("issue-item")).toHaveCount(2);
    await expect(page.getByTestId("issue-deleted-bar")).toBeVisible();
    await page.getByTestId("issue-undo-delete").click();
    await expect(page.getByTestId("issue-item")).toHaveCount(3);
    await expect(page.getByTestId("issue-deleted-bar")).toBeHidden();
    expect(await titles()).toEqual(before);
  });

  test("a comment being written stays with its own issue", async ({ page }) => {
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
  // the camera still settles on the new models for a moment (longer on a slow machine): a test that asks "did a key
  // move it?" waits until it rests
  const atRest = (page: Page) =>
    expect
      .poll(async () => {
        const a = await camera(page);
        await page.waitForTimeout(600);
        return a === (await camera(page));
      }, { timeout: 20_000 })
      .toBe(true);
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
    await atRest(page);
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
    expect(await moves(page, "w"), "right after the start").toBe(true);
    await page.getByRole("complementary").getByRole("checkbox").first().focus();
    expect(await moves(page, "w"), "with a checkbox focused").toBe(true);
  });

  test("Space on a focused button presses it without flying the camera", async ({ page }) => {
    const edges = page.getByRole("main").getByRole("button", { name: "Edges", exact: true });
    await edges.focus();
    expect(await moves(page, "Space")).toBe(false);
    await expect(edges).toHaveAttribute("aria-pressed", "false");
  });

  test("the model behind an open dialog does not move", async ({ page }) => {
    await page.getByTestId("nav-modules").click();
    await expect(page.getByTestId("modules-dialog")).toBeVisible();
    await atRest(page);
    expect(await moves(page, "w")).toBe(false);
  });

  test("a dialog takes the keyboard focus when it opens", async ({ page }) => {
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

  test("saved data that is valid JSON of the wrong shape does not stop the start", async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
    for (const value of ["null", "[]", "123", '{"a":null}', "[null,{},5]"]) {
      await page.evaluate((v) => {
        for (const k of ["kubiro_category_colors", "kubiro_bcf_issues_v1", "kubiro_clash_rules", "kubiro_drive_meta", "kubiro_annotations", "kubiro_pdf_scales", "kubiro_share_message", "kubiro_clash_status", "kubiro_measure_labels", "kubiro_markup_flags"]) localStorage.setItem(k, v);
      }, value);
      await page.reload();
      await expect(page.getByTestId("header-actions"), value).toBeVisible({ timeout: 40_000 });
      await sampleReady(page);
      await expect(page.getByTestId("error-retry"), value).toHaveCount(0);
    }
  });

  test("a model or a scan with invalid coordinates opens with a finite view", async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
    const pcdRows = Array.from({ length: 120 }, (_, i) => `${i % 10} ${Math.floor(i / 10)} ${i % 3}`);
    const files = [
      file("nan.obj", Buffer.from("v 0 0 0\nv 1 0 0\nv 0 1 0\nv nan 1 1\nf 1 2 3\nf 1 2 4\n")),
      file("nan.pcd", Buffer.from(`# .PCD v0.7\nVERSION 0.7\nFIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nCOUNT 1 1 1\nWIDTH 122\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS 122\nDATA ascii\n${[...pcdRows, "nan nan nan", "nan nan nan"].join("\n")}\n`)),
    ];
    for (const f of files) {
      await page.setInputFiles(fileInput, [f]);
      await expect(names(page).filter({ hasText: f.name })).toBeVisible({ timeout: 40_000 });
      await page.waitForTimeout(1500);
      const cam = await page.locator("main canvas").first().evaluate((c) => [c.dataset.camPos, c.dataset.camDist].join(","));
      expect(cam, f.name).not.toMatch(/NaN|Infinity/);
      // the notice tells that points were left out
      await expect(page.getByText(/invalid coordinates|érvénytelen koordinátájú/).first(), f.name).toBeVisible();
    }
  });

  test("a browser without WebGL says what to do, not the engine's message", async ({ page }) => {
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (/webgl/i.test(type)) return null;
        return (real as (...a: unknown[]) => unknown).call(this, type, ...rest) as never;
      } as typeof real;
    });
    await page.goto("/");
    const text = page.getByTestId("startup-error-text");
    await expect(text).toBeVisible({ timeout: 40_000 });
    await expect(text).toContainText(/hardware acceleration|hardveres gyorsítást/);
    await expect(text).not.toContainText("THREE.");
  });

  test("broken links open the app, not an error screen", async ({ page }) => {
    for (const q of ["?open=notaurl", "?open=javascript:alert(1)", "?open=%E0%A4%A&lang=%00", "#v=garbage"]) {
      await page.goto("about:blank");
      await page.goto("/" + q);
      // the first start of the app on a busy machine can take longer than the default 5 s; an error screen would still fail here
      await expect(page.getByTestId("header-actions"), q).toBeVisible({ timeout: 40_000 });
      await expect(page.getByTestId("error-retry"), q).toHaveCount(0);
    }
  });
});

test("two files opened right after the start share one origin, whatever the sample project did", async ({ page }) => {
  // b is a copy of a, shifted by 0.5 m: they overlap and stay 0.5 m apart only if both got the same origin shift
  const box = (dx: number) => {
    const c = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
    const q = [[1, 2, 3, 4], [5, 8, 7, 6], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 8, 4], [4, 8, 5, 1]];
    return Buffer.from(c.map((p) => `v ${p[0] + 40000 + dx} ${p[1] + 50000} ${p[2] + 20}`).join("\n") + "\n" + q.map((f) => `f ${f.join(" ")}`).join("\n"));
  };
  await page.goto("/");
  await page.setInputFiles(fileInput, [file("a.obj", box(0)), file("b.obj", box(0.5))]);
  await expect(names(page).filter({ hasText: "a.obj" })).toBeVisible({ timeout: 40_000 });
  await expect(names(page).filter({ hasText: "b.obj" })).toBeVisible({ timeout: 40_000 });
  // let the start-up load of the sample project run to its end
  await page.waitForTimeout(4000);
  const boxes = await page.evaluate(async () => {
    const k = (window as unknown as { kubiro: { run: (n: string) => Promise<unknown> } }).kubiro;
    return (await k.run("kubiro.models")) as { fileName: string; box: { min: number[]; max: number[] } }[];
  });
  const a = boxes.find((m) => m.fileName === "a.obj")!.box;
  const b = boxes.find((m) => m.fileName === "b.obj")!.box;
  expect(Math.abs(b.min[0] - a.min[0] - 0.5), "b sits 0.5 m beside a").toBeLessThan(0.01);
  expect(Math.abs(b.min[1] - a.min[1])).toBeLessThan(0.01);
  expect(Math.abs(b.min[2] - a.min[2])).toBeLessThan(0.01);
});

// The same project open in two tabs, both used in turn: what one tab stores must not wipe what the other one stored.
test.describe("two tabs", () => {
  const second = async (page: Page) => {
    const other = await page.context().newPage();
    await other.goto("/");
    await sampleReady(other);
    return other;
  };
  const issue = async (page: Page, title: string) => {
    await tab(page, "Issues");
    await page.getByTestId("issue-new").click();
    await page.getByLabel("Title").fill(title);
    await page.getByTestId("issue-create-submit").click();
  };

  test("issues created in both tabs are all there, in both and after a reload", async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
    const other = await second(page);
    await issue(page, "from the first tab");
    await issue(other, "from the second tab");
    for (const p of [page, other]) await expect(p.getByTestId("issue-item")).toHaveCount(2);
    // deleting in one tab deletes it in the other, and it does not come back with the next change
    await page.getByRole("button", { name: "from the second tab" }).click();
    await page.getByTestId("issue-item").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(other.getByTestId("issue-item")).toHaveCount(1);
    await issue(other, "third");
    await other.reload();
    await tab(other, "Issues");
    await expect(other.getByTestId("issue-item")).toHaveCount(2);
    await expect(other.getByRole("button", { name: "from the first tab" })).toBeVisible();
    await expect(other.getByRole("button", { name: "third" })).toBeVisible();
  });

  test("markup drawn in both tabs on the same file is all kept", async ({ page }) => {
    await page.goto("/");
    await sampleReady(page);
    const other = await second(page);
    const draw = async (p: Page, dy: number) => {
      await p.bringToFront();
      if (!(await p.getByTestId("markup-bar").isVisible())) await p.getByTestId("markup-open").click();
      await expect(p.getByTestId("markup-bar")).toBeVisible();
      const b = (await p.getByTestId("markup-canvas").boundingBox())!;
      const [x, y] = [b.x + b.width * 0.45, b.y + b.height * 0.5 + dy];
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x + 60, y + 10, { steps: 6 });
      await p.mouse.up();
    };
    const stored = () =>
      page.evaluate(() => {
        const all = JSON.parse(localStorage.getItem("kubiro_annotations") ?? "{}") as Record<string, { items: unknown[] }>;
        return Object.values(all).reduce((n, e) => n + e.items.length, 0);
      });
    await draw(page, 0);
    await expect.poll(stored).toBe(1);
    await draw(other, 40);
    await expect.poll(stored).toBe(2);
    // everything deleted in one tab stays deleted when the other one draws again
    page.once("dialog", (d) => void d.accept());
    await page.getByTestId("markup-clear").click();
    await expect.poll(stored).toBe(0);
    await draw(other, 80);
    await expect.poll(stored).toBe(1);
  });
});
