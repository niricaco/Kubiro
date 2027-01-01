import { expect, test } from "@playwright/test";

/** One standing A4 page with a few lines of text. */
const onePage = () => {
  const text = `BT /F 14 Tf 60 760 Td ${Array.from({ length: 6 }, (_, i) => `(Clause ${i + 1} of the letter) Tj 0 -24 Td`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let file = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const start = file.length;
    file += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const xref = file.length;
  file += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(file, "latin1");
};

// Playwright hides scroll bars; on Windows they take up room, and a page that fits only without one made the fit to
// the width go back and forth for ever.
test("fit to width comes to rest when the scroll bar takes up room", async ({ playwright, browserName, baseURL }, info) => {
  test.skip(browserName !== "chromium", "the switch for scroll bars is Chromium's");
  const browser = await playwright.chromium.launch({ ...info.project.use.launchOptions, ignoreDefaultArgs: ["--hide-scrollbars"] });
  try {
    const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 1400 } });
    await page.goto("/");
    await page.setInputFiles("input[type=file]", { name: "letter.pdf", mimeType: "application/pdf", buffer: onePage() });
    await expect(page.locator(".textLayer").first()).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("doc-view").click();
    await page.getByRole("button", { name: "Scrolling", exact: true }).click();
    await page.getByRole("button", { name: "Fit width", exact: true }).click();
    const sizes = () =>
      page.evaluate(() => {
        const pane = document.querySelector<HTMLElement>("[data-testid=doc-viewer-container]")!;
        return { pane: pane.offsetHeight, page: pane.querySelector(".page")!.getBoundingClientRect().height, bar: pane.offsetWidth - pane.clientWidth };
      });
    const start = await sizes();
    expect(start.bar).toBeGreaterThan(0); // the scroll bar is there and takes up room
    // windows a little higher than the page: there it fits with the bar, and not without it
    for (let more = 5; more <= 26; more += 3) {
      await page.setViewportSize({ width: 1280, height: Math.round(1400 + start.page + more - start.pane) });
      const changes = await page.evaluate(async () => {
        const sheet = document.querySelector("[data-testid=doc-viewer-container] .page")!;
        await new Promise((r) => setTimeout(r, 300));
        let n = 0;
        const watch = new ResizeObserver(() => n++);
        watch.observe(sheet);
        await new Promise((r) => setTimeout(r, 300));
        watch.disconnect();
        return n;
      });
      expect(changes, `window ${more} px higher than the page`).toBe(1); // the first report of the observer itself
    }
  } finally {
    await browser.close();
  }
});
