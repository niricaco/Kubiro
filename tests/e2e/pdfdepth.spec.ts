import { expect, test } from "@playwright/test";

/** A PDF with one page for each of the contents given. */
const pdf = (name: string, size: string, contents: string[]) => {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${contents.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] /Count ${contents.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...contents.flatMap((c, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size}] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F 3 0 R >> >> >>`,
      `<< /Length ${c.length} >>\nstream\n${c}\nendstream`,
    ]),
  ];
  let file = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const start = file.length;
    file += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const xref = file.length;
  const count = objects.length + 1;
  file += `xref\n0 ${count}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return { name, mimeType: "application/pdf", buffer: Buffer.from(file, "latin1") };
};
const lines = Array.from({ length: 60 }, (_, i) => `${100 + i * 15} 100 m ${100 + i * 15} 700 l S`).join(" ");
/** One A3 sheet that saves its state `levels` times and then draws a few lines. */
const nested = (levels: number) => pdf(`sheet-${levels}.pdf`, "1191 842", [`${"q ".repeat(levels)}${lines}`]);

test("a deeply nested PDF sheet opens, and one without end is named instead of keeping Kubiro busy", async ({ page }) => {
  await page.goto("/");
  await page.setInputFiles("input[type=file]", nested(60_000));
  await expect(page.getByText(/sheet-60000\.pdf: .*nested too deeply/)).toBeVisible({ timeout: 40_000 });
  // and Kubiro goes on working
  await page.setInputFiles("input[type=file]", nested(8_000));
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
});

test("a page of a document that cannot be drawn is named above it, and the other pages stay", async ({ page }) => {
  const text = `BT /F 12 Tf 60 780 Td ${Array.from({ length: 25 }, (_, i) => `(Clause ${i + 1} of the specification, in plain words) Tj 0 -24 Td`).join(" ")} ET`;
  await page.goto("/");
  await page.setInputFiles("input[type=file]", pdf("letter.pdf", "595 842", [text, text, `${"q ".repeat(31_000)}${text}`]));
  await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
  const note = page.getByText("Pages that could not be drawn: 3");
  await expect(note).toHaveCount(0);
  await page.getByTestId("doc-panel").getByRole("button", { name: "Next page" }).click();
  await page.getByTestId("doc-panel").getByRole("button", { name: "Next page" }).click();
  await expect(note).toBeVisible({ timeout: 40_000 });
});

test("a sheet opens in a tab that says it is hidden", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, "hidden", { get: () => true }));
  await page.goto("/");
  await page.setInputFiles("input[type=file]", nested(10));
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
});
