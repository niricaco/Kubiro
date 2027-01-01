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
  const asked: string[] = [];
  page.on("dialog", (d) => {
    asked.push(d.message());
    void d.accept();
  });
  await page.getByTestId("pdf-pages-done").click();
  await expect(page.getByTestId("doc-panel").getByText("/ 2")).toBeVisible({ timeout: 20_000 });
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("may stay hidden");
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
  await expect(page.locator(".pdfViewer .page")).toHaveCount(1); // the second document is the one shown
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
  page.once("dialog", (d) => void d.accept()); // parts of the other pages may stay in the file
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

/** A one-page PDF put together from its objects (object 1 is the catalog, 3 the page). */
const makePdf = (catalog: string, page: string, more: string[] = []) => {
  const text = "BT /F1 12 Tf 60 700 Td (This is a letter with enough words to be read as a document by the program.) Tj ET";
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${catalog} >>`,
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R ${page} >>`,
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...more,
  ];
  let out = "%PDF-1.7\n";
  const at = objects.map((o, i) => {
    const pos = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return pos;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
};
const openMade = async (page: Page, name: string, buffer: Buffer) => {
  await page.getByRole("button", { name: "Show or hide the document panel" }).click();
  await page.setInputFiles("[data-testid=doc-file-input]", { name, mimeType: "application/pdf", buffer });
};

test("reloading right after drawing asks first", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-edit").click();
  await page.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(page.locator(".annotationEditorLayer.inkEditing").first()).toBeVisible();
  await drawLine(page, 100);
  const asked = page.waitForEvent("dialog");
  void page.reload().catch(() => undefined);
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(page.getByTestId("doc-panel").getByText("spec.pdf")).toBeVisible();
});

test("a document left and closed at once still asks", async ({ page }) => {
  await openSpec(page);
  await page.setInputFiles("[data-testid=doc-file-input]", "tests/fixtures/plan-rev.pdf");
  await page.getByTestId("doc-panel").getByRole("button", { name: "spec.pdf", exact: true }).click();
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  await typeText(page, "Just typed");
  let asked = 0;
  page.on("dialog", (d) => {
    asked++;
    void d.dismiss();
  });
  await page.evaluate(() => {
    const panel = document.querySelector("[data-testid=doc-panel]")!;
    const button = (title: string) => [...panel.querySelectorAll("button")].filter((b) => b.title === title);
    button("plan-rev.pdf")[0].click();
    window.setTimeout(() => button("Close document")[0].click(), 0);
  });
  await expect.poll(() => asked).toBe(1);
  await page.getByTestId("doc-panel").getByRole("button", { name: /^spec\.pdf/ }).click();
  expect((await readPdf((await saved(page)).data))[0].notes).toEqual(["FreeText"]);
});

test("a file that cannot be read stays open when it does not become a drawing, and nothing takes its place", async ({ page }) => {
  await openMade(page, "bad.pdf", Buffer.from("no pdf"));
  await page.getByRole("button", { name: "Open as drawing" }).click();
  await expect(page.getByTestId("doc-panel").getByText("bad.pdf")).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("doc-panel").getByText("bad.pdf")).toBeVisible();
  await page.getByTestId("doc-pages").click();
  await expect(page.getByRole("alert").filter({ hasText: "bad.pdf" }).first()).toBeVisible();
  await expect(page.getByTestId("pdf-pages-add")).toBeDisabled();
  await expect(page.getByTestId("pdf-pages-done")).toBeDisabled();
});

test("layers and attached files are mentioned before pages are taken out", async ({ page }) => {
  const pdf = makePdf(
    "/OCProperties << /OCGs [6 0 R] /D << /OFF [6 0 R] /Order [6 0 R] >> >> /Names << /EmbeddedFiles << /Names [(prices.txt) 7 0 R] >> >>",
    "",
    [
      "<< /Type /OCG /Name (Old revision) >>",
      "<< /Type /Filespec /F (prices.txt) /UF (prices.txt) /EF << /F 8 0 R >> >>",
      "<< /Type /EmbeddedFile /Length 3 >>\nstream\n100\nendstream",
    ],
  );
  await openMade(page, "layers.pdf", pdf);
  await page.getByTestId("doc-pages").click();
  await page.getByTestId("pdf-page").first().click();
  let message = "";
  page.once("dialog", (d) => {
    message = d.message();
    void d.dismiss();
  });
  await page.getByRole("button", { name: "Take out" }).click();
  await expect.poll(() => message).toContain("layer settings");
  expect(message).toContain("Files attached");
  await expect(page.getByTestId("pdf-page")).toHaveCount(1); // still arranging, nothing was made
});

test("reading a form with a chosen radio button does not count as a change; choosing another does", async ({ page }) => {
  const button = (x: number, name: string, on: boolean) =>
    `<< /Type /Annot /Subtype /Widget /Parent 6 0 R /F 4 /Rect [${x} 600 ${x + 20} 620] /AS /${on ? name : "Off"} /AP << /N << /${name} 9 0 R /Off 9 0 R >> >> >>`;
  const pdf = makePdf("/AcroForm << /Fields [6 0 R] >>", "/Annots [7 0 R 8 0 R]", [
    "<< /FT /Btn /Ff 49152 /T (choice) /V /A /Kids [7 0 R 8 0 R] >>",
    button(60, "A", true),
    button(120, "B", false),
    "<< /Type /XObject /Subtype /Form /BBox [0 0 20 20] /Length 0 >>\nstream\n\nendstream",
  ]);
  await openMade(page, "form.pdf", pdf);
  const radios = page.locator(".annotationLayer input[type=radio]");
  await expect(radios).toHaveCount(2, { timeout: 30_000 });
  await page.locator(".pdfViewer .page").first().click({ position: { x: 20, y: 20 } });
  await page.waitForTimeout(2500);
  await expect(page.getByTestId("doc-panel").getByText("•")).toHaveCount(0);
  await radios.nth(1).check();
  await expect(page.getByTestId("doc-panel").getByText("•")).toBeVisible();
});

test("copy and paste work in the search box while a tool is in the hand", async ({ page }) => {
  await openSpec(page);
  await typeText(page, "Note");
  const box = page.getByTestId("doc-panel").getByRole("textbox", { name: "Search" });
  await box.fill("clause");
  await box.press("ControlOrMeta+a");
  await box.press("ControlOrMeta+c");
  await box.press("End");
  await box.press("ControlOrMeta+v");
  await expect(box).toHaveValue("clauseclause");
});

test("says so when the browser cannot keep the changes", async ({ page }) => {
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await openSpec(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await typeText(page, "Note");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alert")).toContainText("cannot keep the changes");
  // the drawing cannot be stored either: the document stays beside it
  await page.getByRole("button", { name: "Open as drawing" }).click();
  await expect(page.getByTestId("pdf-group")).toContainText("spec.pdf", { timeout: 30_000 });
  await expect(page.getByTestId("doc-panel")).toHaveAttribute("data-wide", "false");
  await expect(page.getByTestId("doc-panel").getByText("spec.pdf")).toBeVisible();
});

test("a file with a huge number of pages is refused at once", async ({ page }) => {
  const ids = Array.from({ length: 6000 }, (_, i) => i + 3);
  const many = Buffer.from(
    `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count 6000 /Kids [${ids.map((n) => `${n} 0 R`).join(" ")}] >>\nendobj\n` +
      ids.map((n) => `${n} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>\nendobj\n`).join("") +
      "trailer\n<< /Root 1 0 R >>\n",
  );
  await openSpec(page);
  await page.getByTestId("doc-pages").click();
  await expect(page.getByTestId("pdf-page")).toHaveCount(2);
  await page.setInputFiles("[data-testid=pdf-pages-input]", { name: "many.pdf", mimeType: "application/pdf", buffer: many });
  await expect(page.getByRole("alert")).toContainText("Too many pages");
  await expect(page.getByRole("alert")).toContainText("many.pdf");
  await expect(page.getByTestId("pdf-page")).toHaveCount(2);
});

test("a document from a cloud link does not expire while it has unsaved changes, and does again once saved", async ({ page }) => {
  await openSpec(page);
  const record = (cloudAt?: number) =>
    page.evaluate(
      (at) =>
        new Promise<{ cloudAt?: number; heldCloudAt?: number; edited?: boolean } | undefined>((resolve, reject) => {
          const open = indexedDB.open("kubiro_workspace_db");
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const store = open.result.transaction("models_s", "readwrite").objectStore("models_s");
            const all = store.getAll();
            all.onsuccess = () => {
              const r = all.result[0];
              if (r && at) store.put({ ...r, cloudAt: at }).onsuccess = () => resolve(r);
              else resolve(r && { cloudAt: r.cloudAt, heldCloudAt: r.heldCloudAt, edited: r.edited });
            };
          };
        }),
      cloudAt,
    );
  await expect.poll(async () => !!(await record())).toBe(true);
  const at = Date.now() - 86_400_000;
  await record(at);
  await typeText(page, "Note");
  await page.keyboard.press("Escape");
  await expect.poll(() => record()).toEqual({ heldCloudAt: at, edited: true });
  await saved(page);
  await expect.poll(() => record()).toEqual({ cloudAt: at, edited: true });
});

test("a PDF drawing is read once for its lines and its picture", async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    const seen = ((window as unknown as { pdfReads: number[] }).pdfReads = []) as number[];
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const m = args[0] as { action?: string; data?: { pageIndex?: number } } | undefined;
      if (m?.action === "GetOperatorList") seen.push(m.data?.pageIndex ?? -1);
      return (post as (...a: unknown[]) => void).apply(this, args);
    } as typeof post;
  });
  await page.goto("/");
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control").first()).toBeAttached({ timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as { pdfReads: number[] }).pdfReads)).toEqual([0]);
});

const pressed = (page: Page, name: string) => expect(page.getByTestId("doc-panel").getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");

test("on a large screen a document opens as two whole pages, and the wheel turns them", async ({ page }) => {
  await page.setViewportSize({ width: 3840, height: 2130 });
  await openSpec(page);
  await pressed(page, "Fit height");
  const sheets = page.locator(".pdfViewer .spread .page");
  await expect(sheets).toHaveCount(2);
  const area = (await page.getByTestId("doc-viewer-container").boundingBox())!;
  for (const box of [await sheets.nth(0).boundingBox(), await sheets.nth(1).boundingBox()]) {
    expect(box!.y).toBeGreaterThanOrEqual(area.y - 1);
    expect(box!.y + box!.height).toBeLessThanOrEqual(area.y + area.height + 12);
  }
  await expect(page.getByRole("button", { name: "Next page" })).toBeDisabled(); // both pages are in sight
  await page.getByTestId("doc-view").click();
  await pressed(page, "Automatic");
  await page.getByRole("button", { name: "One page", exact: true }).click();
  await expect(page.locator(".pdfViewer .page")).toHaveCount(1);
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.wheel(0, 100);
  await expect(page.locator(".pdfViewer .page")).toHaveAttribute("data-page-number", "2");
  await page.mouse.wheel(0, -100);
  await expect(page.locator(".pdfViewer .page")).toHaveAttribute("data-page-number", "1");
  await page.getByTestId("doc-viewer-container").focus();
  await page.keyboard.press("PageDown");
  await expect(page.locator(".pdfViewer .page")).toHaveAttribute("data-page-number", "2");
});

test("a page larger than the window is scrolled before the wheel turns it", async ({ page }) => {
  await openSpec(page);
  await pressed(page, "Fit width"); // as before in a smaller window
  await page.getByTestId("doc-view").click();
  await page.getByRole("button", { name: "Page by page", exact: true }).click();
  const sheet = page.locator(".pdfViewer .page");
  await expect(sheet).toHaveCount(1);
  const pane = page.getByTestId("doc-viewer-container");
  const area = (await pane.boundingBox())!;
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.wheel(0, 100);
  await expect.poll(() => pane.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  await expect(sheet).toHaveAttribute("data-page-number", "1");
  await page.mouse.wheel(0, 5000);
  await page.waitForTimeout(400);
  await expect(sheet).toHaveAttribute("data-page-number", "1");
  await page.mouse.wheel(0, 100);
  await expect(sheet).toHaveAttribute("data-page-number", "2");
  expect(await pane.evaluate((e) => e.scrollTop)).toBeLessThan(30);
  await page.waitForTimeout(400);
  await page.mouse.wheel(0, -100);
  await expect(sheet).toHaveAttribute("data-page-number", "1");
  expect(await pane.evaluate((e) => e.scrollTop)).toBeGreaterThan(100); // goes on from the bottom
});

test("the chosen view stays for every document, until it is automatic again", async ({ page }) => {
  await openSpec(page);
  await page.getByTestId("doc-view").click();
  await page.getByRole("button", { name: "Two pages", exact: true }).click();
  await page.getByRole("button", { name: "Fit height", exact: true }).click();
  await expect(page.locator(".pdfViewer .spread .page")).toHaveCount(2);
  await page.getByRole("button", { name: "Open every PDF like this" }).click();
  await page.reload();
  await expect(page.locator(".pdfViewer .spread .page")).toHaveCount(2, { timeout: 30_000 });
  await pressed(page, "Fit height");
  await page.getByTestId("doc-view").click();
  await pressed(page, "Open every PDF like this");
  await page.getByRole("button", { name: "Automatic" }).click();
  await pressed(page, "Fit width");
  await expect(page.locator(".pdfViewer .spread")).toHaveCount(0);
});

test("a drawing in the document panel opens whole, and keeps fitting when the window changes", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "tests/fixtures/plan.pdf");
  await expect(page.getByTestId("scale-control").first()).toBeAttached({ timeout: 30_000 });
  await page.getByTestId("scale-control-toggle").click();
  await page.getByTestId("open-as-document").click();
  await pressed(page, "Fit height");
  const inside = async () => {
    const box = (await page.locator(".pdfViewer .page").first().boundingBox())!;
    const area = (await page.getByTestId("doc-viewer-container").boundingBox())!;
    return box.width <= area.width && box.height <= area.height + 12 && (box.width > area.width * 0.85 || box.height > area.height * 0.85);
  };
  await expect.poll(inside).toBe(true);
  await page.setViewportSize({ width: 1000, height: 600 });
  await expect.poll(inside).toBe(true);
});
