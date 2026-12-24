import { expect, test, type Page } from "@playwright/test";
import { attachShot, compareToBaseline, landmarks, layoutProblems } from "./layout-guard";

// Layout guard over window sizes and app states: nothing cut off, no controls on top of each other, no label that
// does not fit, and the main parts of the screen stay where they were (layout-baseline.json, ±4 px).
// Each state's screenshot is attached to the report for a person to look at.

const gotoApp = async (page: Page) => {
  page.on("pageerror", (e) => {
    throw new Error("page error: " + e.message);
  });
  await page.goto("/");
  await expect(page.locator("header")).toBeVisible({ timeout: 30_000 });
};

// the page has stopped moving: the same main-part geometry twice in a row
const settled = async (page: Page) => {
  let last = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await landmarks(page));
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [300, 300, 500, 500, 1000] })
    .toBe(true);
};

const loadModel = async (page: Page) => {
  await page.setInputFiles("input[type=file] >> nth=0", "tests/fixtures/storeys.ifc");
  await expect(page.getByText("storeys.ifc").first()).toBeVisible({ timeout: 30_000 });
};

const check = async (page: Page, key: string, info: Parameters<typeof attachShot>[1]) => {
  await settled(page);
  await attachShot(page, info, key);
  expect(await layoutProblems(page), `layout faults in "${key}"`).toEqual([]);
  expect(compareToBaseline(key, await landmarks(page)), `main parts moved in "${key}"`).toEqual([]);
};

const TABS = [/^Layers/, /^Search/, /^Tree/, /^Views/, /^Issues/, /^Clash/, /^Measure/];

for (const [width, height] of [[1024, 600], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1300]] as const) {
  test(`layout ${width}x${height}: start, model loaded and every side panel tab`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await gotoApp(page);
    await check(page, `${width}x${height} start`, info);
    await loadModel(page);
    await check(page, `${width}x${height} model`, info);
    for (const tab of TABS) {
      await page.getByRole("complementary").getByRole("button", { name: tab }).first().click();
      await check(page, `${width}x${height} tab ${tab.source.replace(/\W/g, "")}`, info);
    }
  });
}

test.describe("tablet", () => {
  test.use({ hasTouch: true });
  for (const [width, height] of [[820, 1180], [1180, 820]] as const) {
    test(`layout tablet ${width}x${height}: start and model loaded`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await gotoApp(page);
      await check(page, `tablet ${width}x${height} start`, info);
      await loadModel(page);
      await check(page, `tablet ${width}x${height} model`, info);
    });
  }
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("layout phone 390x844: start, model loaded and the panel opened again", async ({ page }, info) => {
    await gotoApp(page);
    // on a phone the panel closes once the sample project is there: on a slow machine that is later than "settled"
    await expect(page.getByTestId("inspector-aside")).toBeHidden({ timeout: 40_000 });
    await check(page, "phone 390x844 start", info);
    await loadModel(page);
    await expect(page.getByTestId("inspector-aside")).toBeHidden({ timeout: 20_000 });
    await check(page, "phone 390x844 model", info);
    await page.getByTestId("sidebar-reopen").click();
    await check(page, "phone 390x844 panel", info);
  });
});

// The guard itself: a page with a cut-off button, two buttons on top of each other and a label that does not fit
// must be reported; a button scrolled partly out of a scrolling strip must not.
test("layout guard reports cut-off, overlapping and squeezed controls, but not a scrolled strip", async ({ page }) => {
  await page.setContent(`<body style="margin:0;width:400px;height:300px">
    <button style="position:absolute;left:380px;top:10px;width:60px">cut</button>
    <div style="position:absolute;left:10px;top:60px"><button style="width:80px">one</button><button style="width:80px;margin-left:-60px">two</button></div>
    <div style="position:absolute;left:10px;top:120px;width:300px"><button style="width:40px;overflow:hidden;white-space:nowrap">a long label</button></div>
    <div style="position:absolute;left:10px;top:180px;width:100px;overflow-x:auto;white-space:nowrap"><button style="width:80px">s1</button><button style="width:80px">s2</button></div>
  </body>`);
  await page.setViewportSize({ width: 400, height: 300 });
  const found = (await layoutProblems(page)).join("\n");
  expect(found).toMatch(/cut off .*"cut"/);
  expect(found).toMatch(/overlap .*"one".*"two"/);
  expect(found).toMatch(/label does not fit .*"a long label"/);
  expect(found).not.toMatch(/"s2"/);
});
