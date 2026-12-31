import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Documents in the panel: reading in the full window, adding to a page, arranging pages and merging files.

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/");
});

const openSpec = async (page: Page) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/spec.pdf");
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
};

const saved = async (page: Page) => {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("doc-save").click()]);
  return { name: download.suggestedFilename(), data: fs.readFileSync(await download.path()) };
};

/** Pages of a PDF as PDF.js reads them back: text, turn, kinds of annotations. */
const readPdf = async (data: Buffer) => {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 });
  const doc = await task.promise;
  const out: { text: string; rotate: number; notes: string[] }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const text = (await p.getTextContent()).items.map((t) => ("str" in t ? t.str : "")).join(" ");
    out.push({ text, rotate: p.rotate, notes: (await p.getAnnotations()).map((a) => a.subtype) });
  }
  await task.destroy();
  return out;
};

test("a document opened on its own fills the window, and can stand beside the model instead", async ({ page }) => {
  await openSpec(page);
  const panel = page.getByTestId("doc-panel");
  await expect(panel).toHaveAttribute("data-wide", "true");
  expect((await panel.boundingBox())!.width).toBeGreaterThan(900);
  await page.getByTestId("doc-wide").click();
  await expect(panel).toHaveAttribute("data-wide", "false");
  expect((await panel.boundingBox())!.width).toBeLessThan(700);
});

test("text typed on a page is saved into the PDF, with Hungarian letters too, and survives a reload", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-edit").click();
  await page.getByRole("button", { name: "Text", exact: true }).click();
  const sheet = page.locator(".pdfViewer .page").first();
  const box = (await sheet.boundingBox())!;
  await expect(page.locator(".annotationEditorLayer.freetextEditing").first()).toBeVisible();
  await page.mouse.click(box.x + box.width * 0.6, box.y + 60);
  await page.keyboard.type("Approved");
  await page.keyboard.press("Escape");
  await page.mouse.click(box.x + box.width * 0.6, box.y + 160);
  await page.keyboard.type("Tűzoltó őrség");
  await page.keyboard.press("Escape");
  const file = await saved(page);
  expect(file.name).toBe("spec-edited.pdf");
  expect((await saved(page)).name).toBe("spec-edited.pdf"); // a second save never takes the name of the original
  const pages = await readPdf(file.data);
  expect(pages).toHaveLength(2);
  expect(pages[0].text).toContain("Clause 24");
  expect(pages[0].notes.sort()).toEqual(["FreeText", "Stamp"]);

  await page.reload();
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  const second = await saved(page);
  expect(second.name).toBe("spec-edited.pdf");
  const again = await readPdf(second.data);
  expect(again[0].notes.sort()).toEqual(["FreeText", "Stamp"]);
});

test("slow typing is not disturbed: the cursor stays where it is", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-edit").click();
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await expect(page.locator(".annotationEditorLayer.freetextEditing").first()).toBeVisible();
  const box = (await page.locator(".pdfViewer .page").first().boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.6, box.y + 100);
  await page.keyboard.type("Typed slowly, letter by letter", { delay: 120 }); // longer than the pause after which edits are kept
  await expect(page.locator(".freeTextEditor .internal")).toHaveText("Typed slowly, letter by letter");
});

test("a drawing made with the pen is kept when the pages are rearranged", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-edit").click();
  await page.getByRole("button", { name: "Draw", exact: true }).click();
  const box = (await page.locator(".pdfViewer .page").first().boundingBox())!;
  await expect(page.locator(".annotationEditorLayer.inkEditing").first()).toBeVisible();
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 160, { steps: 5 });
  await page.mouse.up();
  await page.getByTestId("doc-pages").click();
  await expect(page.getByTestId("pdf-page")).toHaveCount(2);
  await page.getByTestId("pdf-page").first().click();
  await page.getByRole("button", { name: "Move later" }).click();
  await page.getByRole("button", { name: "Turn right" }).click();
  await page.getByTestId("pdf-pages-done").click();
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  const pages = await readPdf((await saved(page)).data);
  expect(pages.map((p) => p.rotate)).toEqual([0, 90]);
  expect(pages[0].text).toContain("part two");
  expect(pages[1].text).toContain("part one");
  expect(pages[1].notes).toEqual(["Ink"]);
});

test("another PDF is merged in, and pages can be deleted or taken out", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-pages").click();
  await expect(page.getByTestId("pdf-page")).toHaveCount(2);
  await page.setInputFiles("[data-testid=pdf-pages-input]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("pdf-page")).toHaveCount(3);
  await page.getByTestId("pdf-page").nth(1).click();
  await page.getByRole("button", { name: "Delete the selected pages" }).click();
  await expect(page.getByTestId("pdf-page")).toHaveCount(2);
  await page.getByTestId("pdf-pages-done").click();
  await expect(page.getByTestId("doc-panel").getByText("/ 2")).toBeVisible({ timeout: 20_000 });
  const pages = await readPdf((await saved(page)).data);
  expect(pages[0].text).toContain("part one");
  expect(pages[1].text).toContain("ROOM 101");

  await page.getByTestId("doc-pages").click();
  await page.getByTestId("pdf-page").nth(1).click();
  await page.getByRole("button", { name: "Take out" }).click();
  await expect(page.getByTestId("doc-panel").getByText("spec-pages.pdf")).toBeVisible();
  await expect(page.getByTestId("doc-panel").getByText("/ 1")).toBeVisible({ timeout: 20_000 });
});

test("open documents are merged with one click; a file that cannot be read is named", async ({ page }) => {
  await openSpec(page);
  await page.setInputFiles("[data-testid=doc-file-input]", "tests/fixtures/plan-rev.pdf");
  await page.getByTestId("doc-pages").click();
  await expect(page.getByTestId("pdf-page")).toHaveCount(1);
  await page.getByTestId("pdf-pages-add-open").click();
  await expect(page.getByTestId("pdf-page")).toHaveCount(3);
  await page.setInputFiles("[data-testid=pdf-pages-input]", { name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("no pdf") });
  await expect(page.getByRole("alert")).toContainText("bad.pdf");
  await expect(page.getByTestId("pdf-page")).toHaveCount(3);
});

test("closing a changed document asks first", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-pages").click();
  await page.getByTestId("pdf-page").first().click();
  await page.getByRole("button", { name: "Turn left" }).click();
  await page.getByTestId("pdf-pages-done").click();
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  page.once("dialog", (d) => void d.dismiss());
  await page.getByRole("button", { name: "Close document" }).first().click();
  await expect(page.getByTestId("doc-panel").getByText("spec.pdf")).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Close document" }).first().click();
  await expect(page.getByTestId("doc-panel").getByText("spec.pdf")).toHaveCount(0);
});

/** Types a text on the first page, without leaving the text box. */
const typeText = async (page: Page, text: string) => {
  await page.getByTestId("doc-edit").click();
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await expect(page.locator(".annotationEditorLayer.freetextEditing").first()).toBeVisible();
  const box = (await page.locator(".pdfViewer .page").first().boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.6, box.y + 100);
  await page.keyboard.type(text);
};
const drawLine = async (page: Page, y: number) => {
  const box = (await page.locator(".pdfViewer .page").first().boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + y + 40, { steps: 5 });
  await page.mouse.up();
};

test("closing right after typing asks first, also after a reload", async ({ page }) => {
  await openSpec(page);
  await typeText(page, "Just typed");
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d.dismiss();
  });
  await page.getByRole("button", { name: "Close document" }).first().click();
  await expect.poll(() => asked.length).toBe(1);
  await expect(page.getByTestId("doc-panel").getByText("•")).toBeVisible();
  await page.waitForTimeout(500); // the browser's storage is written
  await page.reload();
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Close document" }).first().click();
  await expect.poll(() => asked.length).toBe(2);
});

test("typed text keeps its colour when the pages are left at once", async ({ page }) => {
  await openSpec(page);
  await typeText(page, "In red");
  await page.getByTestId("doc-panel").getByRole("button", { name: "Hide panel" }).click();
  await expect(page.getByTestId("doc-panel")).toBeHidden();
  await page.getByRole("button", { name: "Show or hide the document panel" }).click();
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  const { data } = await saved(page);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 });
  const notes = await (await (await task.promise).getPage(1)).getAnnotations();
  await task.destroy();
  expect(notes).toHaveLength(1);
  // the default red #d92d20; a PDF stores each part of it to two decimals
  const parts = Array.from(notes[0].defaultAppearanceData.fontColor as Uint8ClampedArray, (v) => (v / 255).toFixed(2));
  expect(parts).toEqual([217, 45, 32].map((v) => (v / 255).toFixed(2)));
});

test("a drawing is kept by itself while the pen stays in the hand", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-edit").click();
  await page.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(page.locator(".annotationEditorLayer.inkEditing").first()).toBeVisible();
  await drawLine(page, 100);
  await expect(page.getByTestId("doc-panel").getByText("•")).toBeVisible(); // at once
  await page.waitForTimeout(2000);
  await drawLine(page, 110); // over the first one: still the same drawing, not moved
  await page.waitForTimeout(17_000);
  await page.reload();
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  expect((await readPdf((await saved(page)).data))[0].notes).toEqual(["Ink"]);
});

test("the arrangement of the pages survives taking pages out and hiding the panel", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-pages").click();
  await page.setInputFiles("[data-testid=pdf-pages-input]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("pdf-page")).toHaveCount(3);
  await page.getByTestId("pdf-page").nth(0).click();
  await page.getByRole("button", { name: "Take out" }).click();
  await expect(page.getByTestId("doc-panel").getByText("/ 1")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("doc-panel").getByRole("button", { name: "Hide panel" }).click();
  await page.getByRole("button", { name: "Show or hide the document panel" }).click();
  await page.getByTestId("doc-panel").getByRole("button", { name: "spec.pdf", exact: true }).click();
  await expect(page.getByTestId("pdf-page")).toHaveCount(3);
  await page.getByTestId("pdf-pages-done").click();
  await expect(page.getByTestId("doc-panel").getByText("/ 3")).toBeVisible({ timeout: 20_000 });
});

test("an edited document opened as a drawing is in sight, and comes back edited and as a drawing", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-wide").click();
  await page.getByTestId("doc-wide").click(); // the user asked for the full window
  await typeText(page, "Note");
  await page.getByRole("button", { name: "Open as drawing" }).click();
  await expect(page.getByTestId("pdf-group")).toContainText("spec.pdf", { timeout: 30_000 });
  await expect(page.locator("[data-testid=doc-panel][data-wide=true]")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("pdf-group")).toContainText("spec.pdf", { timeout: 30_000 });
  await expect(page.locator(".textLayer")).toHaveCount(0);
  const stored = await page.evaluate(
    () =>
      new Promise<{ edited?: boolean; size: number }[]>((resolve, reject) => {
        const open = indexedDB.open("kubiro_workspace_db");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction("models_s").objectStore("models_s").getAll();
          all.onsuccess = () => resolve(all.result.map((r) => ({ edited: r.edited, size: r.buffer.byteLength })));
        };
      }),
  );
  expect(stored).toHaveLength(1);
  expect(stored[0].edited).toBe(true);
  expect(stored[0].size).toBeGreaterThan(fs.statSync("tests/fixtures/spec.pdf").size);
});

test("the picture tool asks for the file on a page that already has an added text", async ({ page }) => {
  await openSpec(page);
  await typeText(page, "First");
  await page.getByTestId("doc-pages").click();
  await page.getByTestId("pdf-page").first().click();
  await page.getByRole("button", { name: "Turn left" }).click();
  await page.getByTestId("pdf-pages-done").click(); // the file is read again: the text is now part of it
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Picture", exact: true }).click();
  await chooser;
});
