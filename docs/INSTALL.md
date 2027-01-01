# Installing Kubiro

Kubiro runs in any modern browser at **https://kubiro.app/**, with nothing to install.
If you want it as an app with its own window and icon, pick the option for your device below.
Inside Kubiro, the **Install** button in the header shows the right steps and downloads for the device you are on.

| Device | Best option | Updates |
| :--- | :--- | :--- |
| Windows 10 / 11 | Desktop installer `Kubiro-*-win-x64-Setup.exe`, or the web app from Chrome / Edge | Automatic |
| macOS (Apple Silicon or Intel) | Web app from Safari / Chrome / Edge, or the desktop `.dmg` | Web app: automatic. Desktop: Kubiro tells you and opens the download page |
| Linux | `Kubiro-*-linux-x64.AppImage`, `.deb`, or the web app from Chrome / Edge | AppImage and web app: automatic. `.deb`: Kubiro tells you |
| iPhone / iPad | Web app: Safari → Share → **Add to Home Screen** | Automatic |
| Android | Web app: Chrome → ⋮ → **Install app** | Automatic |

## Web app (all devices)

The web app is the same Kubiro as the website, installed as an app. It is small, works offline after the first start,
and always loads the newest version when you are online. Models you open stay on your device.

- **Chrome / Edge (Windows, macOS, Linux, ChromeOS):** click the install icon at the right end of the address bar,
  or the **Install** button in Kubiro's header.
- **Safari on Mac (macOS Sonoma or later):** File → **Add to Dock**.
- **iPhone / iPad:** open Kubiro in Safari, tap **Share** (square with an arrow) → **Add to Home Screen** → **Add**.
  Chrome and Edge on iOS 16.4 or later have the same item in their Share menu.
- **Android:** open Kubiro in Chrome, tap ⋮ → **Install app** (or **Add to Home screen**).
  Samsung Internet: ≡ → **Add page to** → **Home screen**.
- **Firefox (desktop)** cannot install web apps: use the desktop app, or Chrome / Edge / Safari.

## Desktop app (Windows, macOS, Linux)

Download from the **[latest release](https://github.com/niricaco/Kubiro/releases/latest)**:

| File | For |
| :--- | :--- |
| `Kubiro-*-win-x64-Setup.exe` | Windows installer (Start menu and desktop shortcuts). Updates itself. |
| `Kubiro-*-win-x64-Portable.exe` | Windows, no installation (USB stick, locked-down PCs). Tells you about new versions. |
| `Kubiro-*-mac-arm64.dmg` | Macs with Apple Silicon (M1 and later). |
| `Kubiro-*-mac-x64.dmg` | Intel Macs. |
| `Kubiro-*-linux-x64.AppImage` | Any Linux distribution (64-bit Intel/AMD): `chmod +x Kubiro-*.AppImage && ./Kubiro-*.AppImage`. Updates itself. |
| `Kubiro-*-linux-x64.deb` | Debian / Ubuntu (64-bit): `sudo apt install ./Kubiro-*.deb`. |

The desktop app is also registered for the model formats (IFC, glTF/GLB, OBJ, STL, DWG/DXF, STEP and the other formats Kubiro
opens; not PDF): double-click a model or use "Open with" to load it in the running Kubiro window. The window remembers
its size and position.

### First start

The desktop builds are not code-signed yet, so Windows and macOS warn before the first start.

- **Windows:** "Windows protected your PC" → **More info** → **Run anyway**.
- **Linux:** the AppImage needs `chmod +x` once (`chmod +x Kubiro-*.AppImage`). The `.deb` installs with `sudo apt install ./Kubiro-*.deb`.
- **macOS:** open the `.dmg`, drag Kubiro to **Applications**, and start it. When macOS says it cannot verify the app,
  open **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.
  If macOS says the app "is damaged", run `xattr -cr /Applications/Kubiro.app` in Terminal once.

### Updates

The desktop app checks GitHub Releases at start and every few hours.
The Windows installer and the AppImage download the update in the background and install it when you restart Kubiro.
A small button beside the version number tells that a new version is ready; nothing opens by itself. A click on it offers
**Restart now** (installs without further questions and opens Kubiro again), **Later**
(installs when you close Kubiro), **Remind me in a week** and **Skip this version** (quiet until a newer version).
Running the Windows installer again over an installed Kubiro asks only one thing: update (keeps the install mode and
folder, opens Kubiro when done) or uninstall.
The Portable Windows build, the macOS `.dmg` files and the `.deb` package do not update themselves: the same button shows when a new version is out and opens the download page.

## For maintainers: making a release

1. Bump `version` in `package.json` and add the matching `## [x.y.z]` section to `CHANGELOG.md`.
2. Push to `main`. Every push that changes `package.json` makes a release (a tag `vX.Y.Z` on that commit is created); pushing a tag by hand works too. A newer push cancels a build that is still running.
3. **Build & Release Desktop Installers** builds Windows, macOS and Linux on GitHub runners and publishes the release,
   with the changelog section as release notes and the update metadata (`latest*.yml`) the apps read.

**Actions → Build & Release Desktop Installers → Run workflow** builds every installer as a test without publishing.
