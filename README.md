<div align="center">

  <p><strong>English</strong> · <a href="./README.hu.md">Magyar</a></p>

  <img src="./public/icon.svg" alt="Kubiro logo" width="92" height="92" />
  <h1>Kubiro</h1>
  <p>
    <strong>Open-source, cross-platform 3D IFC BIM viewer with measurement and geometric clash detection</strong>
    <br />
    Windows · macOS · Linux · Web / PWA
  </p>

  <p>
    <a href="https://github.com/niricaco/Kubiro/releases/latest">
      <img src="https://img.shields.io/github/v/release/niricaco/Kubiro?label=Download%20%2F%20Release&color=0ea5e9" alt="Release" />
    </a>
    <a href="https://github.com/niricaco/Kubiro/actions/workflows/build-desktop.yml">
      <img src="https://github.com/niricaco/Kubiro/actions/workflows/build-desktop.yml/badge.svg" alt="Build Desktop Installers" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-AGPL--3.0-10b981.svg" alt="AGPL-3.0 License" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20PWA-334155.svg" alt="Platforms" />
  </p>
</div>

---

**Kubiro** is a fast, modern BIM viewer that runs 100% locally (WebAssembly `web-ifc` + Three.js WebGL). Your `.ifc` files (IFC2X3, IFC4 and IFC4X3) **never leave your computer** — no cloud upload, no sign-up, no license lock-in.

> The user interface supports both English (default) and Hungarian with an instant language switcher in the top bar (see [ROADMAP.md](./ROADMAP.md)).

## Install (every platform and device)

**No install needed:** open **https://kubiro.app/** in any modern browser, then use the **Install** button in its header:
it shows the right steps for your device.

For a desktop app, download the file for your system from the **[latest release](https://github.com/niricaco/Kubiro/releases/latest)**:

| Your device | File to download | First start |
| :--- | :--- | :--- |
| **Windows 10 / 11** | [`Kubiro-*-win-x64-Setup.exe`](https://github.com/niricaco/Kubiro/releases/latest) (installer, updates itself), or `Kubiro-*-win-x64-Portable.exe` (no installation) | "Windows protected your PC": **More info → Run anyway** |
| **macOS, Apple Silicon** (M1 to M4) | [`Kubiro-*-mac-arm64.dmg`](https://github.com/niricaco/Kubiro/releases/latest) | Open the `.dmg`, drag Kubiro to **Applications**. If macOS blocks it: **System Settings → Privacy & Security → Open Anyway** |
| **macOS, Intel** | [`Kubiro-*-mac-x64.dmg`](https://github.com/niricaco/Kubiro/releases/latest) | Same as Apple Silicon |
| **Linux, any distribution** | [`Kubiro-*-linux-x64.AppImage`](https://github.com/niricaco/Kubiro/releases/latest) | `chmod +x Kubiro-*.AppImage && ./Kubiro-*.AppImage` |
| **Debian / Ubuntu** | [`Kubiro-*-linux-x64.deb`](https://github.com/niricaco/Kubiro/releases/latest) | `sudo apt install ./Kubiro-*.deb` |
| **iPhone / iPad** | no file: Safari → **Share** → **Add to Home Screen** | none |
| **Android** | no file: Chrome → ⋮ → **Install app** | none |
| **Any browser** | [kubiro.app](https://kubiro.app/) | none |

The desktop builds are not code-signed yet, so Windows and macOS warn on the first start. The
**[install guide](./docs/INSTALL.md)** has the details, the update behaviour and the release steps.
Updates: the Windows installer and the AppImage update themselves; the Portable build, the macOS `.dmg` and the `.deb` tell you when a new version is out.

---

## Demo

<!-- Screenshots and a short GIF are added here by hand (they are deliberately not generated or committed automatically).
     Suggested: docs/images/overview.png, docs/images/point-cloud.png, docs/images/clash.gif -->

*Screenshots and a demo GIF will be added here.* In the meantime, try the [live version](https://kubiro.app/) and press **Load Sample Project**.

---

## Open a file from a cloud link

Send a link instead of a file: `https://<this site>/?open=<link of a public file>` downloads the file into the viewer's browser and shows it at once. Nothing is installed and the file is never uploaded anywhere.
Use the cloud button in the header to turn a Google Drive, Dropbox or OneDrive link into such a Kubiro link (the file must be shared as "Anyone with the link").

- **Google Drive** needs a browser API key at build time (`VITE_GOOGLE_API_KEY`, a repository variable `GOOGLE_API_KEY` in the deploy workflow). Create it in Google Cloud Console: enable *Google Drive API*, create an API key, restrict it to the *Google Drive API* and to the HTTP referrer of your site (e.g. `kubiro.app/*` or `yourname.github.io/*`).
- **Dropbox** and **OneDrive** links are converted to direct downloads; whether a browser may fetch them depends on the provider's CORS policy. If a download is blocked, Kubiro says so; open the file from your computer or share it through Drive instead.
- Any direct link works if the server sends CORS headers. Files over 100 MB ask for confirmation; the limit is 1.5 GB.

## Supported formats

Everything is read **locally in your browser** (nothing is uploaded). Heavy parsers are loaded only when such a file is opened.

| Group | Formats | Notes |
| :--- | :--- | :--- |
| BIM | `.ifc` (IFC2X3, IFC4, IFC4X3) | Properties, storeys and categories. |
| BIM | `.rvt` (**beta**) | Revit 2023–2025 geometry where it can be decoded ([rvt-rs](https://github.com/DrunkOnJava/rvt-rs)); a clear message otherwise. Exporting IFC from Revit stays the better path. |
| CAD drawings | `.dwg`, `.dxf` | Layers, text, dimensions, block attributes (LibreDWG, GPL-3.0-or-later). |
| CAD solids | `.step`/`.stp`, `.iges`/`.igs`, `.brep`/`.brp`, `.FCStd` (FreeCAD) | Open CASCADE (occt-import-js). FreeCAD: the shown objects, named by label, in their own colours, one element each, with their properties, material and IFC type. Linked copies (App::Link, also rows of them) are drawn. Objects hidden in FreeCAD start hidden and can be switched on in the tree. Objects that cannot be drawn (copies of another file, shapes not stored in the file) are named in a message. |
| Meshes | `.gltf`/`.glb`, `.obj`, `.stl`, `.fbx`, `.3mf`, `.dae`, `.ply`, `.3ds`, `.wrl`/`.vrml`, `.skp` | SketchUp via OpenSKP. |
| 2D | `.pdf` (vector drawings, scans, text documents), `.svg` | PDF scale calibration; text PDFs open in a document viewer and can be edited and merged. |
| Point clouds | `.las`, `.laz`, `.e57`, `.xyz`, `.pts`, `.pcd`, `.ply` (points only) | Point size, colour by RGB / intensity / elevation / classification; LAS classes become layers; long files are thinned out evenly (up to 6 million points); feet are converted to metres. |
| Issues | `.bcfzip` (BCF 2.1 / 3.0) | Import and export for every format above. |

Not supported (yet): `.nwd`/`.nwc`.

To show a model on your own web page, see [Embedding Kubiro](docs/embedding.md). Images as reference sheets are planned.

All viewer features (selection, properties, layers, measuring with snapping, section planes, zoom extents, BCF) work the same for every format.

---

## Features

- **Multi-format 3D & BIM loading** by drag & drop, aligned in a shared coordinate system: see [Supported formats](#supported-formats). Drawings and heavy formats are read locally in a Web Worker; CAD layers appear in the Layers panel.
- **Model management**: toggle, isolate, set opacity (`10–100%`) and discipline colour per file.
- **WASD & Orbit navigation**:
  - **Orbit mode**: free mouse rotation + **WASD / arrows** and **Q/E** (up/down), `Shift` to speed up.
  - **WASD walk mode (`V`)**: interior walkthrough and free flight with mouse look and scroll-adjustable speed.
- **Precise 3D measurement (`M`)**: point-to-point distance with vertex snapping, `ΔX / ΔY / ΔZ` breakdown and `m / cm / mm` units.
- **Layer & storey control**: toggle and isolate each IFC entity type (`IfcWall`, `IfcSlab`, `IfcBeam`, `IfcColumn`, `IfcPipeSegment`, `IfcDuctSegment`, …) and building storey. Ctrl/Cmd+click on isolate adds layers to the visible set. **Colour by IFC category** with per-layer colour picker.
- **Saved viewpoints**: save and restore camera, section planes and visibility under a name; export/import as JSON.
- **Real 3D clash detection**: hard-clash and clearance checks between models or user-defined groups with a pair matrix, saved rule sets and a quick "models 1-to-1" mode (triangle-level), with 3D highlighting, focus, status tracking and **CSV export**.
- **BIM property inspector & section planes**: IFC PropertySets on click, CAD edges, X-ray mode and stackable X / Y / Z section planes.
- **Markup (free)**: pen, text notes, rectangles, revision clouds and arrows over any drawing or model, made for tablets (Apple Pencil draws, fingers move the view); saved per file on the device; export the view with markup as PNG, one-page PDF or BCF issue.
- **BCF issues (free)**: create issues from the current view (camera, section planes, selected object, snapshot), comment, set status and priority, fly back to a view, export/import `.bcfzip` (BCF 2.1 / 3.0). The Clash tab exports every clash as its own BCF issue (a view on the clash, both elements selected).
- **Point clouds**: LAS/LAZ/E57/XYZ/PTS/PCD with colour modes, point-size control and snapping to points.
- **PDF & documents**: vector PDFs as measurable drawings (scale calibration), text PDFs in a viewer with search. **Edit and merge PDFs (free)**: add text, highlights, drawings and pictures, fill in forms; merge files, reorder, turn, delete or take out pages; save as a new PDF. Files stay on your device.
- **Compare two drawing versions (free)**: open an older and a newer drawing (any drawing format, PDF pages included) and see what was removed (red), what is new (blue) and what stayed (grey), with the changed texts listed. A shift between the two is corrected; a rotation or another scale is not, and then Kubiro says so instead of showing false changes. Nothing leaves the browser.
- **View compass & view cube**, rotation lock, orthogonal "Top" alignment, saved views per browser tab.
- **English and Hungarian interface**, installable as an offline PWA or desktop app.
- **Built-in sample project**: try it instantly with 3 IFC2X3 discipline models (with intentional MEP–structure clashes).

---

## Command line & AI assistants (MCP)

The same checks without a browser, for batch runs and scripts: `kubiro clash structure.ifc mep.ifc --bcf clashes.bcfzip`,
`kubiro qto ./models -o quantities.csv`, `kubiro count model.ifc --by category+level`, `kubiro convert plan.dwg -o plan.glb`,
`kubiro report ./incoming -o ./reports`. Every format works the same way.

`kubiro mcp` is an [MCP](https://modelcontextprotocol.io) server: an AI assistant such as Claude can open your models
locally and answer questions like *"how many sprinkler heads are on level 2?"* or *"what clashes with the ductwork?"*.

Download `kubiro-cli-<version>.zip` from the [latest release](https://github.com/niricaco/Kubiro/releases/latest)
(needs Node.js 22+). Guide: [docs/CLI.md](docs/CLI.md).

---

## Keyboard shortcuts

| Key | Action |
| :--- | :--- |
| `W` `A` `S` `D` / arrows | Forward, back, strafe (Orbit and Walk mode) |
| `E` or `Space` / `Q` or `C` | Up / down |
| `Shift` | Move faster (2.8×) |
| `V` | Switch between **Orbit** and **WASD Walk** |
| `M` | **3D Measure** on/off (`Esc` cancels the current measurement) |
| `F` | Zoom to fit the whole model |
| `H` | Hide / show the bottom toolbar (full-screen view) |
| `1` `2` `3` `4` | Standard views: 3D, Top, Front, Right |
| `Ctrl` / `⌘` + `O` | Open models |

---

## For developers

Requirements: **Node.js 20+** and **Git**

```bash
git clone https://github.com/niricaco/Kubiro.git
cd Kubiro
npm install
npm run dev
```

### Building installers

```bash
npm run dist:win     # Windows Setup .exe + Portable .exe -> release/
npm run dist:mac     # macOS arm64 + x64 .dmg -> release/
npm run dist:linux   # Linux .AppImage + .deb -> release/
```

Every push to `main` that bumps the version in `package.json` (or a pushed version tag `vX.Y.Z`) builds every installer on GitHub and publishes them on the **Releases** page; **Actions → Build & Release Desktop Installers → Run workflow** makes a test build without publishing. See [docs/INSTALL.md](./docs/INSTALL.md).

---

## Tech stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **3D rendering**: Three.js (PBR `RoomEnvironment`, shadow maps, clipping planes, raycasting)
- **IFC / BIM engine**: `web-ifc` (WebAssembly STEP / IFC2X3 / IFC4 / IFC4X3 parser)
- **LAZ decoding**: [laz-perf](https://github.com/hobuinc/laz-perf) (Apache-2.0, WebAssembly, loaded only when a `.laz` file is opened)
- **Revit reading (beta)**: [rvt-rs](https://github.com/DrunkOnJava/rvt-rs) (Apache-2.0, clean-room reader compiled to WebAssembly, runs locally in a worker, loaded on first use); see [NOTICE](./NOTICE)
- **SketchUp reading**: [OpenSKP](https://github.com/iamahsanmehmood/openskp) (MIT, reverse-engineered parser, runs locally)
- **PDF reading**: [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0, runs locally); see [NOTICE](./NOTICE)
- **STEP / IGES / BREP / FreeCAD (FCStd) reading**: [occt-import-js](https://github.com/kovacsv/occt-import-js) (Open CASCADE compiled to WebAssembly, LGPL-2.1, loaded on first use); licence texts in [LICENSES](./LICENSES), see [NOTICE](./NOTICE)
- **DWG / DXF reading**: [LibreDWG](https://github.com/LibreDWG/libredwg) compiled to WebAssembly (GPL-3.0-or-later, via `@mlightcad/libredwg-web`); licence text: [LICENSES/GPL-3.0.txt](./LICENSES/GPL-3.0.txt), see [NOTICE](./NOTICE)
- **Desktop & offline**: Electron + `electron-builder` + `vite-plugin-pwa` (Workbox)

---

## Contributing & support

Copyright (C) 2026 Peter Kubis ([github.com/niricaco](https://github.com/niricaco)). This project is open source under the [GNU Affero General Public License v3.0 or later](./LICENSE) (AGPL-3.0-or-later). You may use, modify and distribute it, including commercially, but modified versions, including versions run as a network service, must be released under the same license with their source code. See [NOTICE](./NOTICE) for the attribution requirements. The name "Kubiro" and its logo are not covered by the license and require permission to use.
- Report bugs and suggest features in [GitHub Issues](https://github.com/niricaco/Kubiro/issues) (English or Hungarian).
- Developer guidelines: [CONTRIBUTING.md](./CONTRIBUTING.md).
- **Support**: if you find the project useful, a **GitHub Star** already helps, and you can also [become a GitHub Sponsor](https://github.com/sponsors/niricaco) or [buy me a coffee on Ko-fi](https://ko-fi.com/niricaco).
