<div align="center">

  <p><a href="./README.md">English</a> · <strong>Magyar</strong></p>

  <img src="./public/icon.svg" alt="Kubiro logo" width="92" height="92" />
  <h1>Kubiro</h1>
  <p>
    <strong>Nyílt forráskódú, keresztplatformos 3D IFC BIM nézegető, mérőeszköz és geometriai ütközésvizsgáló</strong>
    <br />
    Windows · macOS · Linux · Web / PWA
  </p>

  <p>
    <a href="https://github.com/niricaco/Kubiro/releases/latest">
      <img src="https://img.shields.io/github/v/release/niricaco/Kubiro?label=Let%C3%B6lt%C3%A9s%20%2F%20Release&color=0ea5e9" alt="Release" />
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

A **Kubiro** egy gyors, modern, 100%-ban helyben (WebAssembly `web-ifc` + Three.js WebGL motorral) futó BIM nézegető. A megnyitott `.ifc` (IFC2X3, IFC4 és IFC4X3) fájlok **soha nem hagyják el a gépedet** — nincs felhős feltöltés, nincs regisztráció, nincs licenckötöttség.

> A felhasználói felület angol (alapértelmezett) és magyar nyelvet is támogat, a felső sávban található nyelvváltóval.

## Telepítés (minden platformra és eszközre)

**Telepítés nélkül:** nyisd meg a **https://kubiro.app/** oldalt bármely modern böngészőben. Ha alkalmazásként
szeretnéd, használd a fejléc **Telepítés** gombját: az adott eszközhöz mutatja a lépéseket és a letöltéseket.

| Eszköz | Hogyan | Frissítés |
| :--- | :--- | :--- |
| **Windows** | [Asztali telepítő](https://github.com/niricaco/Kubiro/releases/latest) `Kubiro-*-win-x64-Setup.exe` (vagy `-Portable.exe`), vagy webes alkalmazás Chrome / Edge böngészőből | Automatikus |
| **macOS** (Apple Silicon / Intel) | Webes app: Safari → Fájl → **Hozzáadás a Dockhoz**, vagy Chrome / Edge telepítés ikon. Asztali: `Kubiro-*-mac-arm64.dmg` / `-mac-x64.dmg` | Webes app automatikus, az asztali szól |
| **Linux** | `Kubiro-*-linux-x86_64.AppImage` vagy `.deb`, vagy webes app Chrome / Edge böngészőből | AppImage és webes app automatikus |
| **iPhone / iPad** | Safari → Megosztás → **Főképernyőhöz adás** | Automatikus |
| **Android** | Chrome → ⋮ → **Alkalmazás telepítése** | Automatikus |

A webes alkalmazás az első indítás után offline is működik, a megnyitott modellek az eszközödön maradnak.
Az asztali változat még nincs digitálisan aláírva, ezért a Windows és a macOS első indításkor figyelmeztet; a
**[telepítési útmutató](./docs/INSTALL.md)** (angol) leírja, hogyan lehet továbblépni.

--- | :--- | :--- |
| **Windows (Telepítő)** | `Kubiro-*-win-x64-Setup.exe` | Klasszikus Windows telepítő varázslóval, Asztal és Start menü parancsikonnal. |
| **Windows (Hordozható)** | `Kubiro-*-win-x64-Portable.exe` | Telepítés nélkül, közvetlenül pendrive-ról vagy bármely mappából indítható `.exe`. |
| **macOS (Apple Silicon)** | `Kubiro-*-mac-arm64.dmg` | M1 / M2 / M3 / M4 Mac gépekre. Nyisd meg a `.dmg`-t és húzd az **Applications** mappába. |
| **macOS (Intel)** | `Kubiro-*-mac-x64.dmg` | Intel processzoros Mac gépekre. Nyisd meg a `.dmg`-t és húzd az **Applications** mappába. |
| **Linux (Univerzális)** | `Kubiro-*-linux-x64.AppImage` | Bármely Linux disztribúción fut telepítés nélkül (`chmod +x *.AppImage && ./Kubiro-*.AppImage`). |
| **Linux (Debian / Ubuntu)** | `Kubiro-*-linux-x64.deb` | Natív `.deb` csomag (`sudo apt install ./Kubiro-*.deb`). |
| **Web / PWA (Böngésző)** | [Élő verzió: kubiro.app](https://kubiro.app/) | Chrome / Edge / Safari böngészőből a **Telepítés** gombbal offline asztali ablakként is telepíthető. |

> **Tipp macOS / Windows indításkor:** Mivel a nyílt forráskódú közösségi kiadások még nem rendelkeznek fizetős Apple/Microsoft kódaláírással, macOS-en az első indításnál Jobb klikk → **Megnyitás** (vagy `xattr -cr "/Applications/Kubiro.app"`), Windows SmartScreen esetén pedig a **További információ → Futtatás mindenképp** opcióval indítható.

---

## Demó

<!-- A képernyőképeket és a rövid GIF-et kézzel kell ide beilleszteni (szándékosan nem generáljuk és nem commitoljuk automatikusan).
     Javaslat: docs/images/overview.png, docs/images/point-cloud.png, docs/images/clash.gif -->

*Ide kerülnek a képernyőképek és a demó GIF.* Addig próbáld ki az [élő változatot](https://kubiro.app/), és nyomd meg a **Minta projekt betöltése** gombot.

---

## Fájl megnyitása felhő-linkről

Fájl helyett linket küldhetsz: `https://<ez az oldal>/?open=<nyilvános fájl linkje>` a fájlt a megnyitó böngészőjébe tölti és azonnal megjeleníti. Nem kell telepíteni semmit, a fájl sehova nincs feltöltve.
A fejléc felhő gombjával egy Google Drive, Dropbox vagy OneDrive linkből ilyen Kubiro linket készíthetsz (a fájlnak "Bárki, akinek van linkje" megosztásúnak kell lennie).

- **Google Drive** fordításkor böngészős API-kulcsot kér (`VITE_GOOGLE_API_KEY`, a deploy workflow a `GOOGLE_API_KEY` repository változót használja). Google Cloud Console: *Google Drive API* engedélyezése, API-kulcs létrehozása, korlátozás a *Google Drive API*-ra és az oldal HTTP referrerére (pl. `kubiro.app/*` vagy `nev.github.io/*`).
- A **Dropbox** és **OneDrive** linkeket közvetlen letöltéssé alakítjuk; hogy a böngésző letöltheti-e, a szolgáltató CORS-szabályától függ. Ha tiltja, a Kubiro szól; ilyenkor nyisd meg a gépedről, vagy oszd meg Drive-on.
- Bármely közvetlen link működik, ha a szerver küld CORS fejléceket. 100 MB fölött megerősítést kér, a határ 1,5 GB.

## Támogatott formátumok

Minden **helyben, a böngészőben** fut (semmi sem töltődik fel). A nehéz értelmezők csak az adott fájl megnyitásakor töltődnek be.

| Csoport | Formátumok | Megjegyzés |
| :--- | :--- | :--- |
| BIM | `.ifc` (IFC2X3, IFC4, IFC4X3) | Tulajdonságok, szintek, kategóriák. |
| BIM | `.rvt` (**béta**) | Revit 2023–2025 geometria, ahol dekódolható ([rvt-rs](https://github.com/DrunkOnJava/rvt-rs)); különben érthető üzenet. A Revitből exportált IFC továbbra is a jobb út. |
| CAD rajzok | `.dwg`, `.dxf` | Rétegek, szöveg, méretvonal, blokk-attribútumok (LibreDWG, GPL-3.0-or-later). |
| CAD testek | `.step`/`.stp`, `.iges`/`.igs`, `.brep`/`.brp`, `.FCStd` (FreeCAD) | Open CASCADE (occt-import-js). FreeCAD: a megjelenített objektumok, címkéjükkel és saját színükkel, egy elem objektumonként. |
| Hálók | `.gltf`/`.glb`, `.obj`, `.stl`, `.fbx`, `.3mf`, `.dae`, `.ply`, `.3ds`, `.wrl`/`.vrml`, `.skp` | SketchUp: OpenSKP. |
| 2D | `.pdf` (vektoros rajz, szken, szöveges dokumentum), `.svg` | PDF méretarány-kalibráció; a szöveges PDF dokumentum-nézőben nyílik, szerkeszthető és összefűzhető. |
| Pontfelhők | `.las`, `.laz`, `.e57`, `.xyz`, `.pts`, `.pcd`, `.ply` (csak pontok) | Pontméret, színezés RGB / intenzitás / magasság / osztályozás szerint; a LAS osztályok rétegek; a nagy fájlok egyenletesen ritkítva (max. 6 millió pont); a láb méterre átváltva. |
| Észrevételek | `.bcfzip` (BCF 2.1 / 3.0) | Import és export minden fenti formátumhoz. |

Egyelőre nem támogatott: `.nwd`/`.nwc`.

Modell megmutatása a saját weboldaladon: [Kubiro beágyazása](docs/embedding.md). Képek referencialapként: tervezett.

Minden nézegető-funkció (kijelölés, tulajdonságok, rétegek, mérés snappel, metszősíkok, zoom extents, BCF) minden formátumnál ugyanúgy működik.

---

## Főbb funkciók

- **Többformátumú 3D és BIM betöltés** húzással, közös koordináta-rendszerbe igazítva: lásd [Támogatott formátumok](#támogatott-formátumok). A rajzokat és a nehéz formátumokat helyben, Web Workerben olvassa be; a CAD rétegek a Rétegek panelen jelennek meg.
- **Modellkezelés**: Egyes fájlok külön ki/bekapcsolása, izolálása, átlátszóságának állítása (`10–100%`) és szakági színezése.
- **WASD & Orbit navigáció**:
  - **Orbit mód**: Szabad körbeforgatás egérrel + **WASD / nyilak** és **Q/E** (fel-le), `Shift` gyorsítással.
  - **WASD Séta mód (`V`)**: Belső bejárás és szabad repülés egér-körülnézéssel (húzással vagy dupla kattintásos FPS nézettel) és görgővel állítható sebességgel.
- **Pontos 3D mérés (`M`)**: Pont–pont távolságmérés automatikus sarokpont-illesztéssel (vertex snap), `ΔX / ΔY / ΔZ` bontással és `m / cm / mm` egységváltással.
- **Réteg- és szintkezelés**: Az összes IFC entitás (`IfcWall`, `IfcSlab`, `IfcBeam`, `IfcColumn`, `IfcPipeSegment`, `IfcDuctSegment` stb.) és épületszint egyenkénti ki/bekapcsolása és izolálása. Ctrl/Cmd+kattintás az izolálásra további rétegeket ad a látható halmazhoz. **Színezés IFC kategória szerint**, rétegenkénti színválasztóval.
- **Mentett nézőpontok**: kamera, metszősíkok és láthatóság elmentése névvel, visszaállítása; JSON export/import.
- **Valós 3D Ütközésvizsgálat**: Modellek vagy saját csoportok közötti geometriai átfedés- és védőtávolság-vizsgálat (párosítási mátrix, menthető szabályok, gyors „modellek 1-1 ben” mód) (háromszög-háromszög szintű szűréssel), 3D kiemeléssel, fókuszálással, státuszkezeléssel és **CSV exporttal**.
- **BIM tulajdonságvizsgáló & metszősík**: Kattintással megtekinthető IFC PropertySet-ek, CAD kontúrélek, Röntgen (átlátszó) mód és valós idejű vízszintes metszősík.
- **Jegyzetelés (ingyenes)**: toll, szöveges jegyzet, téglalap, felhő és nyíl bármely rajzon vagy modellen, tabletre szabva (az Apple Pencil rajzol, az ujj mozgatja a nézetet); fájlonként az eszközön tárolva; a nézet exportálható jegyzetekkel PNG-ként, egyoldalas PDF-ként vagy BCF észrevételként.
- **BCF észrevételek (ingyenes)**: észrevétel létrehozása az aktuális nézetből (kamera, metszősíkok, kijelölt objektum, pillanatkép), megjegyzések, státusz és prioritás, visszaugrás a nézetre, `.bcfzip` export/import (BCF 2.1 / 3.0). A Ütközés fülön minden ütközés külön BCF észrevételként exportálható (nézettel az ütközésre, mindkét elem kijelölve).
- **Pontfelhők**: LAS/LAZ/E57/XYZ/PTS/PCD színmódokkal, pontméret-szabályzóval és pontra snappeléssel.
- **PDF és dokumentumok**: vektoros PDF mérhető rajzként (méretarány-kalibráció), szöveges PDF nézőben, kereséssel. **PDF szerkesztése és összefűzése (ingyenes)**: szöveg, kiemelés, rajz és kép ráhelyezése, űrlap kitöltése; fájlok összefűzése, oldalak átrendezése, forgatása, törlése, kivétele; mentés új PDF-be. A fájl a gépeden marad.
- **Két rajzváltozat összevetése (ingyenes)**: nyiss meg egy régebbi és egy újabb rajzot (bármely rajzformátum, a PDF-oldalak is), és megmutatja, mi tűnt el (piros), mi új (kék) és mi maradt (szürke), a megváltozott szövegek listájával. Az eltolódást kiegyenlíti; az elforgatást és a más méretarányt nem, ilyenkor hamis változások helyett ezt közli. Semmi nem hagyja el a böngészőt.
- **Nézet-iránytű és nézetkocka**, forgatászár, merőleges „Felülnézet" igazítás, böngészőfülenként mentett nézetek.
- **Angol és magyar felület**, offline PWA-ként vagy asztali appként telepíthető.
- **Beépített 3 szakági minta projekt**: Azonnali kipróbálás 3 valós IFC2X3 modellel (szándékos gépészeti-szerkezeti ütközésekkel).

---

## Parancssor és MI-asszisztensek (MCP)

Ugyanazok az ellenőrzések böngésző nélkül, kötegelt futtatáshoz és szkriptekhez:
`kubiro clash statika.ifc gepeszet.ifc --bcf utkozesek.bcfzip`, `kubiro qto ./modellek -l hu -o mennyisegek.csv`,
`kubiro count modell.ifc --by category+level`, `kubiro convert alaprajz.dwg -o alaprajz.glb`,
`kubiro report ./beerkezett -o ./riportok`. Minden formátummal ugyanúgy működik.

A `kubiro mcp` egy [MCP](https://modelcontextprotocol.io) szerver: egy MI-asszisztens (pl. Claude) helyben megnyitja a
modelleket, és válaszol az olyan kérdésekre, mint *„hány sprinklerfej van a 2. szinten?”* vagy *„mi ütközik a
légcsatornákkal?”*.

Letöltés: `kubiro-cli-<verzió>.zip` a [legutóbbi kiadásból](https://github.com/niricaco/Kubiro/releases/latest)
(Node.js 22+ kell hozzá). Útmutató (angol): [docs/CLI.md](docs/CLI.md).

---

## Gyorsbillentyűk

| Billentyű | Funkció |
| :--- | :--- |
| `W` `A` `S` `D` / Nyilak | Előre, hátra, oldalazás (Orbit és Séta módban is) |
| `E` vagy `Space` / `Q` vagy `C` | Emelkedés / Süllyedés |
| `Shift` | Mozgás gyorsítása (2.8×) |
| `V` | Váltás **Orbit** és **WASD Séta** mód között |
| `M` | **3D Mérés** eszköz be/ki (`Esc` megszakítja az aktuális mérést) |
| `F` | Teljes modell kamera-illesztése |
| `H` | Alsó eszköztár elrejtése / megjelenítése (teljes képernyős nézet) |
| `1` `2` `3` `4` | Szabványos nézetek: 3D, Felül, Elöl, Oldalt |
| `Ctrl` / `⌘` + `O` | Modellek megnyitása |

---

## Fejlesztőknek (Forráskódból futtatás és fordítás)

Előfeltétel: **Node.js 20+** és **Git**

```bash
git clone https://github.com/niricaco/Kubiro.git
cd Kubiro
npm install
npm run dev
```

### Saját telepítő csomagok fordítása

```bash
npm run dist:win     # Windows Setup .exe + Portable .exe -> release/
npm run dist:mac     # macOS arm64 + x64 .dmg -> release/
npm run dist:linux   # Linux .AppImage + .deb -> release/
```

Minden `main`-re pusholt, a `package.json` verzióját emelő változtatás (vagy egy pusholt verzió tag, `vX.Y.Z`) után a GitHub elkészíti az összes telepítőt és kiadja a **Releases** oldalon; az **Actions → Build & Release Desktop Installers → Run workflow** csak próba-buildet készít, nem ad ki semmit. Részletek: [docs/INSTALL.md](./docs/INSTALL.md).

---

## Technológiai háttér

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **3D Renderelés**: Three.js (PBR `RoomEnvironment`, Shadow Map, Clipping Plane, Raycasting)
- **IFC / BIM motor**: `web-ifc` (WebAssembly STEP/IFC2X3/IFC4/IFC4X3 parser)
- **LAZ dekódolás**: [laz-perf](https://github.com/hobuinc/laz-perf) (Apache-2.0, WebAssembly, csak `.laz` fájl megnyitásakor töltődik be)
- **Revit olvasás (béta)**: [rvt-rs](https://github.com/DrunkOnJava/rvt-rs) (Apache-2.0, clean-room olvasó WebAssemblyre fordítva, helyben, workerben fut, első használatkor töltődik be); lásd [NOTICE](./NOTICE)
- **SketchUp olvasás**: [OpenSKP](https://github.com/iamahsanmehmood/openskp) (MIT, visszafejtett olvasó, helyben fut)
- **DWG / DXF olvasás**: [LibreDWG](https://github.com/LibreDWG/libredwg) WebAssembly-re fordítva (GPL-3.0-or-later, `@mlightcad/libredwg-web` csomaggal); licenc: [LICENSES/GPL-3.0.txt](./LICENSES/GPL-3.0.txt), lásd [NOTICE](./NOTICE)
- **Asztali és Offline réteg**: Electron + `electron-builder` + `vite-plugin-pwa` (Workbox)

---

## Közreműködés és Támogatás

Copyright (C) 2026 Peter Kubis ([github.com/niricaco](https://github.com/niricaco)). Ez a projekt az [AGPL-3.0-or-later licenc](./LICENSE) alatt nyílt forráskódú. Szabadon használhatod, módosíthatod és terjesztheted, céges projektekhez is, de a módosított változatokat, a hálózati szolgáltatásként futtatottakat is beleértve, ugyanezzel a licenccel, forráskóddal együtt kell közreadni. Az attribúció szabályait a [NOTICE](./NOTICE) fájl tartalmazza. A "Kubiro" nevet és logót a licenc nem fedi, használatukhoz engedély kell.
- Hibajelentéshez és fejlesztési ötletekhez használd a [GitHub Issues](https://github.com/niricaco/Kubiro/issues) felületet.
- Fejlesztői irányelvek a [CONTRIBUTING.md](./CONTRIBUTING.md) fájlban találhatók (angolul).
- **Támogatás**: Ha hasznosnak találod a projektet, egy **GitHub Csillaggal (Star)** már most támogathatod, vagy [GitHub Sponsorként](https://github.com/sponsors/niricaco), illetve a [Ko-fi-n](https://ko-fi.com/niricaco) is támogathatod.
