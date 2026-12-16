import { expect, test } from "@playwright/test";

const release = {
  tag_name: "v9.9.9",
  assets: [
    "latest.yml",
    "Kubiro-9.9.9-win-x64-Setup.exe",
    "Kubiro-9.9.9-win-x64-Portable.exe",
    "Kubiro-9.9.9-mac-arm64.dmg",
    "Kubiro-9.9.9-mac-x64.dmg",
    "Kubiro-9.9.9-linux-x86_64.AppImage",
    "Kubiro-9.9.9-linux-amd64.deb",
  ].map((name) => ({ name, browser_download_url: `https://example.test/${name}`, size: 120 * 1048576 })),
};

test("Install dialog offers the web app and the desktop downloads for this computer", async ({ page }) => {
  await page.route("https://api.github.com/repos/niricaco/Kubiro/releases/latest", (route) =>
    route.fulfill({ json: release }),
  );
  await page.goto("/");
  await page.getByTestId("nav-install").click();
  const dialog = page.getByTestId("install-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("install-web")).toBeVisible();
  // the test browser runs on Linux: AppImage first, the rest under "Other platforms"
  await expect(dialog.getByText("9.9.9")).toBeVisible();
  await expect(dialog.getByTestId("install-download-linux-appimage")).toHaveAttribute(
    "href",
    "https://example.test/Kubiro-9.9.9-linux-x86_64.AppImage",
  );
  await expect(dialog.getByTestId("install-download-win-setup")).toBeAttached();
  await dialog.getByRole("button", { name: /close|bezár/i }).click();
  await expect(dialog).toBeHidden();
});

test("Install dialog says so when no desktop release exists yet", async ({ page }) => {
  await page.route("https://api.github.com/repos/niricaco/Kubiro/releases/latest", (route) =>
    route.fulfill({ status: 404, json: { message: "Not Found" } }),
  );
  await page.goto("/");
  await page.getByTestId("nav-install").click();
  await expect(page.getByTestId("install-desktop")).toContainText(/not been published|még nincs kiadva/);
});
