import { expect, test } from "@playwright/test";

/** One A3 sheet that saves its state `levels` times and then draws a few lines. */
const nested = (levels: number) => {
  const lines = Array.from({ length: 60 }, (_, i) => `${100 + i * 15} 100 m ${100 + i * 15} 700 l S`).join(" ");
  const content = `${"q ".repeat(levels)}${lines}`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1191 842] /Contents 4 0 R /Resources << >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let file = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const start = file.length;
    file += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const xref = file.length;
  file += `xref\n0 5\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return { name: `sheet-${levels}.pdf`, mimeType: "application/pdf", buffer: Buffer.from(file, "latin1") };
};

test("a deeply nested PDF sheet opens, and one without end is named instead of keeping Kubiro busy", async ({ page }) => {
  await page.goto("/");
  await page.setInputFiles("input[type=file]", nested(100_000));
  await expect(page.getByText(/sheet-100000\.pdf: .*nested too deeply/)).toBeVisible({ timeout: 40_000 });
  // and Kubiro goes on working
  await page.setInputFiles("input[type=file]", nested(8_000));
  await expect(page.getByTestId("scale-control")).toBeVisible({ timeout: 30_000 });
});
