# Changelog

## [1.117.2] - 2027-01-02

### Fixed
- A page of a PDF document that cannot be drawn is named above the document instead of only staying white.
- A faulty PDF opened in a browser tab in the background no longer keeps loading after the tab is shown again.

## [1.117.1] - 2027-01-01

### Fixed
- A faulty PDF page can no longer keep Kubiro busy without end: it opens, or Kubiro names the file it cannot draw.

## [1.117.0] - 2027-01-01

### Added
- PDF documents: fit to width or to height, one or two pages side by side, and scrolling or turning page by page (mouse wheel, Page Up, Page Down).
- "Open every PDF like this" keeps the chosen view for all documents.

### Changed
- Without a choice, the view follows the page and the window: on a large screen an A4 document opens whole, two pages side by side, and the wheel turns the pages; in a smaller window it fits the width as before. A large sheet in the document panel opens whole, one at a time.
- The fitted size follows the window when it is resized.
- PDF drawings open faster: each page is read once, for both its lines and its picture. A test plan with 300,000 lines opened in about 2.7 s instead of 3.1 s on a PC with a graphics card.

## [1.116.0] - 2027-01-01

### Changed
- Desktop app: a new version no longer opens a window over the work. A small button beside the version number shows it, and a click on it offers the same choices as before: restart now, later, remind me in a week, skip this version. In Hungarian too.

### Fixed
- Desktop app: "Restart now" waits while an edited PDF is not stored yet, and says so.

## [1.114.0] - 2026-12-31

### Added
- PDF documents can be edited, free of charge and without leaving the browser: type text, highlight, draw, place a picture (a signature, for example) and fill in form fields, then save it all as a new PDF. The original file is not changed. The text already printed on a page cannot be rewritten.
- PDF pages: merge several PDFs, put pages in another order, turn or delete them, or take some out into a new document. A file that cannot be read is named; no page is left out silently.
- A document opened on its own fills the window; next to a model it stays a side panel. A button switches between the two.

### Changed
- Short letters and scanned office papers (standing A4 or Letter) now open as documents, not as drawings. "Open as drawing" still changes that.
- Kubiro starts with a smaller download: the document panel is loaded with the first document.
- A dense PDF drawing is read once less while it opens.

## [1.113.1] - 2026-12-31

### Fixed
- An IFC file in which many material sets share materials with very long names no longer fills the memory when it is opened.
- The materials at both ends of a tapering profile are read, not only those at its start.
- For modules, an empty name or category in `materialDetails` can be told from a missing one.

## [1.113.0] - 2026-12-31

### Added
- Modules can read the material sets of an IFC file in full: the layers, profiles and constituents with their names and categories, and the name of the set (`materialDetails`).

## [1.112.2] - 2026-12-31

### Changed
- Modules can go through the objects of a very big IFC file page by page without each page taking longer than the one before, and can leave the type objects out.

## [1.112.1] - 2026-12-31

### Changed
- Listing the objects of a big IFC file is faster for modules and needs much less memory: objects of the same type share its properties.

## [1.112.0] - 2026-12-31

### Added
- Modules get more about the rooms and levels of an IFC file: the plan outline and height of rooms that have no body, and the height at which each level stands in the viewer. Rooms whose faces look partly in and partly out are now recognised as closed. See docs/modules.md.

### Fixed
- Modules get the predefined type of every class of IFC object, such as events, tasks, inventories, systems and orders. For some of these it was missing, or another value was given.

## [1.111.1] - 2026-12-31

### Fixed
- Storey heights of IFC files are in metres everywhere: for modules, in the command line and for AI assistants. They came in the file's own unit, 3000 instead of 3 in a millimetre file, and levels of models in different units were sorted wrongly.

## [1.111.0] - 2026-12-31

1.110.0 was not published; this version also brings what is listed there.

### Added
- Modules can read the spaces (rooms) of an IFC file: name, number, storey and the boundary as triangles. They are read only when a module asks, are not drawn and do not count as elements. See docs/modules.md.

### Fixed
- IFC files with very long chains of classification references open faster.

## [1.110.0] - 2026-12-31

### Added
- Modules can read more of an IFC file: property values as the file has them (not rounded, with their IFC type and unit), predefined types, attributes, classifications, what an element is a part of, and objects without a shape such as spaces, storeys and groups. See docs/modules.md.

## [1.109.0] - 2026-12-31

### Added
- FreeCAD files (`.FCStd`): the properties FreeCAD lists for an object appear in the properties panel by its groups, with units, and work in the search; the material an object is linked to is read as its material.
- FreeCAD files: objects hidden in FreeCAD are loaded and start hidden. They can be switched on in the tree, and count in nothing until then. The steps another object is made from (operands of a cut, features of a Body) stay out. Hidden objects that cannot be loaded are named in the message.

### Changed
- Every mesh format: objects that share a shape hold its triangles once, so files with many copies need far less memory.

### Fixed
- FreeCAD files: walls and other Arch objects are listed by their IFC type; until now they were listed as plain features.
- FreeCAD files: names of objects, groups and properties are kept to a length that can be shown.
- An issue made while a part hidden in its file was switched on shows that part again when it is opened. A BCF file cannot say that nothing is hidden, so from there the part the issue is about is shown.

## [1.108.2] - 2026-12-30

### Changed
- Modules window: the modules say that they are in development, and the fields for own links are in a closed "Advanced" part.

### Fixed
- Header: with a model open, the buttons on the right were cut off in a window 1440 px wide. Below 1600 px the header now shows the version number only; point at it to see the build and its date.

## [1.108.1] - 2026-12-30

### Added
- Groundwork for files with hidden parts: elements that a file reader marks with `hiddenInFile` start hidden. They stay in the tree, and until they are switched on there they are left out of clash detection, quantities, search, the layer and level lists and the lists that modules read; the command line leaves them out. No reader marks elements yet; FreeCAD files are to be the first.

## [1.108.0] - 2026-12-30

### Added
- FreeCAD files (`.FCStd`): linked copies (`App::Link`) are drawn where FreeCAD draws them, also scaled copies, copies of copies and rows of copies. Still named in the message instead of drawn: a copy of an object in another file or of a folder, and an array that keeps its copies in a list.

### Changed
- FreeCAD files: shapes drawn more than once may add at most 10 million triangles per file, and a copy placed or scaled out of all proportion is not drawn; what is left out is named in the message. Labels are kept to 200 characters.

## [1.107.2] - 2026-12-30

### Fixed
- Quantities: a tilted wall, slab or roof plate of one thickness has its own sizes in its own plane. A wall of 6 x 3 x 0.2 m that leans over is 6, 3 and 0.2; until now its length and height were those of its shadow in plan and its rise. Upright walls, level slabs and parts that are not plates of one thickness are measured as before.

## [1.107.1] - 2026-12-30

### Fixed
- FreeCAD files (`.FCStd`): objects that FreeCAD shows and Kubiro cannot draw (linked copies, shapes the file does not store or that cannot be read) were left out without a word. A message after loading now names them, in the app and in the command line tool.
- FreeCAD files: objects in nested groups keep every group above them, the outermost as the level, like STEP assemblies.
- FreeCAD files: the page stays responsive while a file with thousands of parts loads; a shape that several objects share is read once.
- Zip-based files (FreeCAD, BCF, 3MF): stricter size check before unpacking. A FreeCAD file may hold at most 100,000 entries and 50,000 drawn objects; objects over the limit are named in the message.

## [1.107.0] - 2026-12-30

### Fixed
- Clash detection: finely divided shapes no longer hide clashes. Only the triangles around the contact are compared, but all of them; where even that is too much, the clash list, the CSV (new last column), the command line and the modules say "not fully checked".
- Clash detection with a clearance: parts that are merely near no longer count into the depth of a clash. Until now a part that only stood on another one could be listed as a hard clash, and depths were too large.
- Quantities: length, width and height are taken along the element's own directions. A turned or sloping beam or pipe now has its real length and section, a turned wall or slab its real length and width; until now they were those of the box along the axes of the model.
- Quantities: a volume is only given for closed bodies. An element whose surface has gaps, or whose bodies lie in each other, has no volume and a note that says why (new last column of the CSV); until now it had a number that meant nothing.

## [1.106.0] - 2026-12-30

### Added
- Properties panel: a click on the type or on a material of an element finds every element that has it.

### Fixed
- Search: a value with spaces can be given in quotes after a property name (`fire="REI 60"`); until now this found nothing.

## [1.105.0] - 2026-12-30

### Added
- Properties panel: an IFC element shows its type (with the property sets of the type) and its materials, when the file has them. Both can be searched (`type=`, `material=`, or as plain text), are two new columns at the end of the quantities CSV, and are given by `kubiro props` on the command line.

## [1.104.0] - 2026-12-30

### Added
- Modules: elements tell their type object and their materials (IFC): `typeInfo` (name and the type's own properties) and `materials` (names, also from layer, profile and constituent sets) with `models.element`, and in `models.elements` / `kubiro.elements` when asked for with `include`. `typeStatus` and `materialStatus` of a model tell a file without such data from one where it was not looked for.

## [1.103.0] - 2026-12-30

### Fixed
- Parts of a few millimetres are viewed like big ones: they fill the view when they open, can be zoomed in on without being cut open, and lengths under 1 cm are written in hundredths of a millimetre (before, a 5 mm part opened as a small dot and everything on it measured 0.000 m).
- Modules (`viewport.pick`, `kubiro.pick`): a point snapped to an edge lies exactly under the pointer. On edges running towards the viewer it was off, by several percent of the edge's length.
- Modules (`models.elements`, `kubiro.elements`): every element that matches is returned. Before, the list stopped at 20 000 elements without saying so; `offset` (new) with `limit` reads a very big model in parts.

## [1.102.0] - 2026-12-30

No release of its own: published with 1.103.0.

### Added
- Undo after removing a file: for ten seconds a bar offers to put back what the last click removed (one file, all pages of a PDF, or all files), in its old place, with its visibility and colours, its measurements, the clashes it was part of, and its saved copy.

## [1.101.7] - 2026-12-30

### Fixed
- Full screen: Esc pressed within a second after it was switched on brings the header and the panel back. Before, they could stay hidden until Esc was pressed again. Switching it off before the browser had entered full screen no longer leaves the browser in it.

## [1.101.6] - 2026-12-30

No release of its own: published with 1.101.7.

### Fixed
- Opening a file right after a reload, while the files of the last visit are still coming back: the new file joins them and the view shows them all. Before, the earlier files were left out of the view until the next reload, and the camera of the last visit could stand inside the new model.

## [1.101.5] - 2026-12-30

### Security
- A FreeCAD, DXF or DWG file, or an Internet shortcut, made to be slow to read could freeze the tab for minutes. The text in these files is now read in one pass. Nothing in such a file could run or leave the computer. Ordinary files open as before.

## [1.101.4] - 2026-12-30

No release of its own: published with 1.101.5.

### Fixed
- FreeCAD files (`.FCStd`) open in the colours and transparency the objects have in FreeCAD. Before, every part was grey. A part whose faces have different colours is shown in the colour that covers the most of it. Files without colours look as before.

## [1.101.3] - 2026-12-30

### Fixed
- Zooming with a touchpad swipe or a wheel with fine steps: the speed grows evenly with the size of the movement. Before, it jumped at a certain size. A notch of an ordinary mouse wheel zooms as before.

## [1.101.2] - 2026-12-30

### Fixed
- Zooming in with the mouse wheel: every notch zooms by the same amount, however fast the wheel is turned and however busy the computer is. A step meant for a stuck camera was also taken when the camera was moving. A notch now zooms a little more by itself, so the usual pace of zooming in stays about the same, and zooming out is as fast as zooming in; touchpads and pinching are unchanged.

## [1.101.1] - 2026-12-30

### Fixed
- Closing a file while a clash check is running no longer leaves clashes of the closed file in the list. When nothing else was found, the list says that no check was run instead of showing old results.
- The browser storage is closed also when reading or writing fails (storage full, private window, a database that answers too late). A connection that stayed open could block the update of the storage in another tab.
- Saving a viewpoint when the storage is full no longer waits for ever.
- When the browser storage fails once while Kubiro starts, it is tried again at the next save or load. Before, nothing was saved until the page was reloaded.

## [1.101.0] - 2026-12-29

### Added
- `kubiro.setVisible` also shows or hides elements by name (`names`), by place in the file's tree (`path`) and by `layer` (the same as `type`), alone or together with `modelId`, and answers how many elements matched. `kubiro.elements` and `kubiro.element` give each element's `path`: the named nodes or assemblies of the file (glTF, STEP, FBX ...), or level, type and name for files without such a tree.

### Changed
- In a portrait view (a phone, a narrow embedded frame) opening a file and focusing on a box frame the model by its real outline, so it fills the view instead of standing small in the middle.
- `kubiro.setVisible` with both `modelId` and `type` applies to that type in that model; before, the type was ignored and the whole model was switched. Showing a type also shows its elements that were hidden one by one.
- The fonts are part of the app. Kubiro no longer asks Google Fonts for them, works offline with its own look from the first visit, and can be served under a strict Content-Security-Policy for fonts and styles.

## [1.100.0] - 2026-12-29

### Added
- Kubiro can be shown in a page of another site (`?embed=1`, see docs/embedding.md): in this embedded mode it keeps and reads nothing in the visitor's browser, has no sign-in or Google Drive and starts no installed module. The page opens files, shows or hides models and hears the selection through `postMessage`, with a short list of commands (`open`, `openFile`, `setVisible`, `models`, `elements`, `element`, `selection`, `camera`, `setCamera`, `focus`).
- `kubiro.openFile`: open a file the calling page already has, from its bytes (for files behind the page's own sign-in).
- `VITE_BUILTIN_MODULES`: a site that serves its own Kubiro can list modules of its own site that start with the app.

### Changed
- A file opened from a link is downloaded without the visitor's cookies; a link on Kubiro's own site is opened without a question only inside the folder Kubiro is served from, and follows no redirect. Links elsewhere ask first, as before.
- An embedded Kubiro opens files by address only from the origin of the page that shows it, from public Google Drive, Dropbox or OneDrive share links and from its own site; other files are handed over by the page with `kubiro.openFile`. `?embed=1` applies only inside a frame, and an embedded Kubiro registers no service worker.

## [1.99.0] - 2026-12-29

### Added
- A page that serves its own copy of Kubiro on the same address can drive it: `kubiro.open` (open files by address), `kubiro.setVisible` (show or hide a model, or every element of one type or layer) and `kubiro.selection`, and a `kubiro:select` window event with the selected element, or null when the selection is cleared. Modules get the same through `host.models.selection()` and `host.models.onSelect(cb)`.

### Changed
- `?open=<address>` for an address on the same site as Kubiro no longer asks which host it comes from.

## [1.98.1] - 2026-12-28

### Fixed
- E57 files from real scanners did not open: the header's two fields for where the XML description starts and how long it is were read in swapped order (the test files were written the same way, so the tests did not show it). Also, points an E57 scanner marked invalid are no longer reported as "thinned out".

## [1.98.0] - 2026-12-28

### Added
- E57 point clouds (the exchange format of laser scanners) open like the other point clouds, in the app, the desktop app and the command line: every scan is placed with its pose, cartesian and spherical coordinates are read, colour and intensity are used when the file has them, and points the scanner marked invalid are left out. Long files are thinned out evenly like the others. Only the standard bit-packing of E57 exists in files from scanners, so that is what is read.

## [1.97.1] - 2026-12-27

### Fixed
- Setting the scale of a drawing by hand no longer removes the measurements of the other open files (and no longer deletes their stored copies); a measurement on that drawing alone follows the new scale.
- `host.clash.tested()` counts a pair as checked in a run that stopped at the result limit only when the pair is among the results; `lastRun()` now also says `truncated`.
- A measurement between two files is kept with its first file when the second one is closed, and comes back when both are open. The stored measurements stay within about 1 MB of the browser's storage; the files used longest ago make room.
- The clash test reported "No clashes found" for files that do clash when a file chosen as a clash target had been closed: the target kept naming the closed file, matched nothing, and the select still showed "All models". A target whose file (or type) is no longer open now goes back to "All models & layers".

## [1.97.0] - 2026-12-27

### Added
- Measurements are kept with the file they were made on (by name and size) and come back after a reload or when the same file is opened again. They follow the drawing scale of a PDF when the scale is detected after the file opened.
- The Modules panel lists Kubiro Thermal.
- Module API (optional, version stays 1): `models.geometry(id)` also gives `roundSides` for a part that is round all along; `host.clash.lastRun()` says how the last run was started (null before the first run); `host.clash.tested(idA, idB)` says whether two elements were checked against each other in that run, after its targets, groups and filters.

### Changed
- Jumping to an issue whose object is not in the open files now says so, and names the file to open when the issue knows it.

## [1.96.2] - 2026-12-26

### Fixed
- Drawing comparison: the same drawing with its lines one pixel thick, placed half a pixel off (as happens when each drawing is centred on its own extent and drawn without smoothing), was refused as "do not line up". The tile check now allows for the one pixel by which thin lines round differently. The "do not line up" message also mentions that a large part of one drawing may have moved.

## [1.96.1] - 2026-12-26

### Fixed
- Drawing comparison: a small rotation (a quarter of a degree) or a scale one percent off no longer passes as "lined up" and shows changes all over; the sheet is checked tile by tile, and when the tiles disagree about the shift the dialog says the two do not line up. A drawing that grew on one side (a wing added) keeps its new part in the picture, because the window now holds both drawings after the shift. When neither drawing has texts Kubiro can read (SVG, IFC and other formats), the dialog says text comparison is not available for them instead of "No text changed".

## [1.96.0] - 2026-12-26

### Added
- Compare two drawing versions, free for everyone: with two files open, "Compare two drawings" in the Files tab asks for the older and the newer one, draws both from above at the same scale, finds the shift between them from the pictures and shows what was removed (red), what is new (blue) and what stayed (grey), with the changed texts listed ("DN50 → DN65") and the picture saved as PNG on request. It works from the rendered view, so it is the same for every drawing format, PDF pages included; where the two files put their origin does not matter. A rotation or another scale is not corrected: when the two cannot be lined up the dialog says so and shows nothing, not false changes. Everything runs in the browser.

## [1.95.7] - 2026-12-25

### Fixed
- The desktop app starts no update check and installs nothing when it is started with `KUBIRO_NO_UPDATE=1` in its environment (it was only a convention before; nothing read it). Runs that start the installed app for testing can no longer cause it to download an update, restart and open a visible window. Normal updates are unchanged.

## [1.95.6] - 2026-12-24

### Fixed
- The clash report CSV opens in columns in Hungarian Excel: with the Hungarian language it uses semicolons and decimal commas, like the quantities CSV, and its first column header is translated. The command line tools and the MCP server do the same in Hungarian (`--lang hu`), as their help already said: a script that reads that file must expect semicolons and decimal commas. The English file keeps its format; the app now ends its lines with CRLF.
- Element search ignores accents: "foldszint" finds "Földszint", and the other way round.
- Clash rows no longer show "— × —" when groups are switched on but neither element is in one.

## [1.95.5] - 2026-12-24

### Fixed
- A damaged IFC file (a bracket that is never closed) no longer keeps the page busy for minutes: the text reader ends every line of the file at its `;`.
- Clash detection between big models stays fast when one element lies far from all the others, for example a point left at 0,0,0 in a model with map coordinates (50,000 elements: 17 s became 0.14 s). The pairs found are unchanged.
- Markup on models with map coordinates is stored where it was drawn; before, saving moved it to the nearest 10 cm or metre. Marks saved earlier stay where they were stored.
- IFC property values followed by a comment, binary values and text in a national code page (Hungarian ő and ű among them) are shown as they are in the file.
- Saving markup works also when the computer's clock was put right, or when one stored entry is damaged.
- Several clash pictures asked for at once leave the user's own clash active.

## [1.95.4] - 2026-12-24

### Fixed
- Kubiro open in two tabs: an issue or a markup made in one tab was deleted from the browser as soon as the other tab stored its own. Both are now kept, whichever tab stores last, and issues, markup and deletions made in one tab show up in the other at once. Comments added to the same issue in both tabs are all kept; when both tabs change the same field of an issue, the tab that stores last wins. An issue there was no room to store is still kept by its own tab.
- The close button of the cloud link dialog has a Hungarian name for screen readers.

## [1.95.3] - 2026-12-24

### Changed
- A model file is opened from its own bytes only, in every format (glTF/GLB, FBX, 3MF, 3DS, VRML, COLLADA, OBJ, STL, PLY, SVG; app, command line and MCP server alike). Textures or other resources that a file keeps outside itself are not loaded: the model opens with those surfaces in a plain colour and a notice says how many resources were left out. A file whose geometry is in a separate file is not opened and the message says why.
- 3MF files (zip archives) have an unpack limit of 512 MB; a larger one is not opened and the message says so. BCF files use the same size check.
- Desktop app: a shortcut in a dropped folder is followed to this computer, or to the network share the shortcut itself is on. A shortcut to another computer or to a device path is listed in the shortcut dialog with the reason, and the file can be chosen by hand there.
- Desktop app: the window is granted only what Kubiro uses (copy to clipboard, full screen, mouse look, saving to a file chosen in a dialog); every other permission request is refused.
- The clash report CSV exported in the app keeps text from model files as text when opened in a spreadsheet, like the quantities CSV and the command line exports already did; all CSV exports now write their cells through one helper (`src/utils/csv.ts`).
- MCP server: the instructions tell the assistant that names, properties and text from model files are data, not instructions. A `rules_path` file that is not a rules file is reported with a fixed message.
- BCF issue files: the XML inside is read in time that grows with its size, whatever the text looks like (`src/engine/xmlLite.ts`).
- Workflows: the command line tools zip is built in a job that can only read the repository, and only the Pages deploy job may write to Pages; the jobs that publish install no packages.

## [1.95.2] - 2026-12-24

### Fixed
- A clash picture for modules draws only the corner of the canvas it needs, in the shape asked for, so it costs a fraction of a full frame. Pictures of other shapes than the viewport are no longer cropped from it: the camera is set for that shape.

## [1.95.1] - 2026-12-24

### Fixed
- Clash detection: a part that only touches another element around its edges is no longer reported as a hard clash. A stiffener between the flanges and the web of a beam, or a wall standing in the corner of a slab with an upstand, used to be reported with its whole thickness as the depth, for example 200 mm for a 20 cm wall.
- Clash detection finds two kinds of clash it missed: a piece of an element that lies wholly inside another element while the rest of it stands outside (the plate of a railing post in a slab), and a part that ends less than a millimetre short of the far face of the element it goes into.

## [1.95.0] - 2026-12-24

### Changed
- X-ray and faded models draw every batch once per frame instead of twice, which halves the drawing work. Real glass is still drawn back faces first.
- Clash detection works through the triangles of touching elements without making an object for every corner, and leaves a pair of triangles as soon as one lies clear of the other's plane. A complete run of everything against everything on 200,000 generated elements (450,000 overlapping pairs) takes 6.4 s instead of 9.8 s. Very detailed elements (5,000 triangles each) are tested twice as fast, and with a clearance distance about ten times as fast: triangles further apart than the clearance are no longer measured. The clashes, depths and places are the same.

### Fixed
- A beam or pipe straight through a flat part thinner than 5 mm (a steel plate, a pane) was taken for two faces that only touch and was not reported. It is now a hard clash. Parts that lie against each other, touch only along their edges (a stiffener in a beam) or sit in a groove are still left out.

## [1.94.1] - 2026-12-24

### Fixed
- A clash picture for modules no longer makes the viewer compile its shaders again: what is in front of the overlap is cut away with the camera's near plane instead of a clipping plane. The page was held for about 1.7 s by the pictures of a short list; this is what let the 1.93.0 desktop release fail its own test.

## [1.94.0] - 2026-12-24

### Changed
- IFC files of 2 MB and more are read by the engine in a web worker, next to the page instead of inside it, while the page reads names and property sets from the file text at the same time. One file of 100,000 elements (117 MB) opens in 15.7 s instead of 19.6 s, the page is held for 5.9 s in all instead of 8.5 s, and the single call that opened the file (1.5 s without a break) no longer runs in the page. The worker is closed after each file, which gives the engine's memory back. Smaller files, the command line tools and browsers without workers read in the calling thread as before; the model is the same either way.

### Fixed
- A start-up load that the user's own files had replaced could put its loading screen back over the work when its current file finished late. Its reports are now ignored from the moment it is replaced.

## [1.93.0] - 2026-12-24

### Added
- Module API, one optional addition (API version stays 1): `host.clash.snapshot(id, { width?, height? })` gives a PNG picture of one clash as the viewer shows it, with the two elements highlighted, the camera on the overlap and everything in front of it cut away so walls do not hide it. The user's camera and active clash are put back right after each picture (the picture is drawn before the page paints, so the view does not jump), pictures are taken one at a time with a moment for the page to draw between them, and a viewer without it simply has no `snapshot`. The script command `kubiro.clashSnapshot` returns the same picture as a data URL. Sections and hidden elements stay as the user has them.

## [1.91.0] - 2026-12-23

### Changed
- The first view after a load, "zoom to extents" and "focus" frame a model by its own size. A 100 mm part now fills the view and the grid follows it, for every format; before, the view was never closer than about 2.5 m, so small parts looked like dots. Models of building size keep the view they had.

### Fixed
- Saving markup is five times faster once the stored markup nears its size limit: a save no longer writes the whole store out again for every old file it drops, and an unchanged file's text is reused. A pen stroke on a full store took about 50 ms of page time.


## [1.90.0] - 2026-12-23

Huge models (measured on two generated IFC files of 100,000 elements each, 235 MB together; every format benefits from the parts that are not about reading IFC).

### Changed
- Opening big IFC files: 38 s became 24 s for the pair, and the page stays responsive meanwhile (main thread blocked 18 s before, 9 s now). Property sets and element names are read straight from the file text instead of one engine call per property, and the shapes are asked for in blocks of elements instead of in one call. The text reading is used only when it finds exactly the lines the engine found; otherwise the old path runs.
- Memory of a loaded model is less than half: 1.2 GB became 0.55 GB for the pair. An element's shape is read from the batch that draws it instead of a second copy, there is no object per piece any more, and identical property sets are kept once.
- A click recolours only the elements it changes (it used to walk all of them), and typing in the search box no longer rebuilds every edge line at each key; the search itself runs in short slices and can be overtaken by the next key.
- Drawing: pieces that are neighbours in the building share a batch, and a batch that is completely in view is no longer tested piece by piece on every frame (13.6 ms a frame became 0.1 ms for 200,000 pieces). Picking and snapping skip the batches the ray misses (30 ms became 12 ms a pick).
- Clash detection between two big models: 10 s became 2.4 s. The first step asks a tree of boxes which elements can touch at all, instead of sweeping along one axis, where every storey and every long beam or pipe run overlaps most of the building. The pairs found and their order are unchanged.
- Property values that are lists, enumerations, logicals or times are shown as their content where the old reader gave an empty or raw value.

### Fixed
- Quantities: the volume of round parts of an IFC file (round columns, pipes, tubes, bars) was too low, because it was measured on the polygon the part is drawn with: 1.8 % low in small files, 3.8 % over 8 MB and 7.9 % over 30 MB (135 round columns gave 28.97 instead of 31.30 m³). A part that is round all along now gets the volume of the round part, in the CSV export, the command line `qto` and the MCP `quantities` tool. Parts that mix round and flat solids, and the surface area, are still measured on the mesh.

## [1.89.0] - 2026-12-23

### Added
- Module API, four optional additions (API version stays 1; old modules are not affected, new ones check that a member exists):
  - `models.list()` entries carry `lengthUnit`, the metres per length unit of the file, when the format states one: IFC project units, a drawing's `$INSUNITS`, glTF. Property values come as the file has them, so a module needs this to read stated lengths.
  - `viewport.setCamera({ position, target })` (and the script command `kubiro.setCamera`) puts the camera where a module asks, with the usual smooth move; bad values throw and move nothing. The automatic framing after a load leaves it alone, like any camera move by the user.
  - `models.geometry(id, { maxTriangles })` gives the triangles of one element in viewer space, as a copy, for every format; null for elements without surfaces or above the limit.
  - `host.clash` (`results()`, `truncated()`, `onChange`) and the script command `kubiro.clashes` give the results of the viewer's last clash run, with element ids in the form `models.element` takes.

## [1.88.1] - 2026-12-23

### Fixed
- Release and web deploy of 1.88.0 stopped before publishing: the new BCF schema test needs `xmllint`, which the GitHub runners do not have. The test workflows now install it (libxml2-utils) before the unit tests. Build setup only; the app is unchanged.

## [1.88.0] - 2026-12-23

### Added
- FreeCAD documents (`.FCStd`) open like every other format: selection, properties, layers, measuring, section planes, clash detection, BCF, and the command line / assistant tools. Each object that FreeCAD shows becomes one element, named by its label, listed under its kind (`Pad`, `Wall` for Arch objects ...) and the group it sits in; hidden objects, sketches without a shape and the features inside a PartDesign Body (the Body draws its Tip) are left out. Read with Open CASCADE (the reader that already opens STEP and BREP); nothing new is added to the app. Not read: colours and materials, `App::Link` instances, and objects whose shape FreeCAD does not store.

## [1.87.1] - 2026-12-23

### Fixed
- BCF files written by Kubiro are now valid against the official buildingSMART schemas (2.1 and 3.0), checked with `xmllint` in a new unit test. Found and fixed: an empty `<Selection/>` when nothing was selected (both versions), an empty `<Description/>` or `<Priority/>` and an empty priority in the BCF 3.0 extensions list, and, for topics read from other programs that had none, an empty title, status, author or comment text (a stand-in is written: "(untitled)", "Open", "unknown", "-"). Other programs that validate strictly no longer reject the file.
- Element ids of mesh files (STEP, OBJ, STL ...) were random at every opening; they are now numbered in file order (`mesh_<n>`), so the same file gives the same ids. Modules (`guid`) and anything that names elements get a stable id for the same file.

## [1.87.0] - 2026-12-23

### Added
- Module API: elements carry an optional `guid`, the element's own id in its file (IFC GlobalId, a drawing entity's handle; made up per session for meshes and point clouds), in `models.element(id)` and in `models.elements`. Modules can recognise an element in another version of a file and name it to other programs. The API version stays 1; old modules are not affected.

## [1.86.23] - 2026-12-23

### Fixed
- Open Models now offers BCF issue files (.bcfzip, .bcf) in the file dialog too. 1.86.22 imported them when they were dropped on the window, but the dialog's file type filter hid them, so they could not be picked there.

## [1.86.22] - 2026-12-23

### Added
- A BCF file (`.bcfzip` / `.bcf`) given to Open Models, dropped on the window or opened with the app now imports its issues and shows the Issues tab, instead of being refused as an unknown format. Mixed with models, the models open as usual.
- Deleting an issue shows a bar with Undo for ten seconds; the issue returns to its old place with its comments and views. Before, one wrong click lost it for good.

### Fixed
- The macOS start-up test (no graphics there) looked at the page right after it was parsed, before the app had drawn anything, and reported an empty window. It now waits for the app to draw. Test setup only.
- A dialog took part in Escape and took the keyboard focus only in a passive effect, a moment after it appeared: a fast Escape right after it opened was ignored (it made the Escape test flaky once). The dialog now registers when it is put on screen.

## [1.86.21] - 2026-12-23

### Fixed
- Importing a clash rules file that is valid JSON but not an object (for example `null`) failed with an engine error; it now gives empty rules. A group id containing `|` (the separator inside a switched-off pair) is dropped instead of silently losing the switched-off pairs that name it.

## [1.86.20] - 2026-12-23

### Fixed
- MCP `find_clashes`: `overwrite: true` now also replaces an existing clash CSV (1.86.19 refused it even when asked), and both output paths are checked before anything is written, so a refused BCF file no longer leaves a new CSV behind. The `quantities` tool lists the `overwrite` switch in its description too, so an assistant can find it.

## [1.86.19] - 2026-12-23

### Fixed
- The command-line / assistant (MCP) tools `find_clashes` and `convert_models` silently replaced an existing file at the output path although they are marked as not destructive. They now refuse and say so, unless `overwrite: true` is passed.
- The release gate failed on slow runners (5 s waits right after a page load or reload in the app and phone tests). Every navigation in those two test files now waits once, up to 40 s, for the header, like the other specs (`openApp` / `reloadApp` in `tests/e2e/camera.ts`); the checks themselves are unchanged. Test setup only.

## [1.86.18] - 2026-12-23

### Fixed
- The macOS desktop start-up test crashed Electron itself (`--in-process-gpu` makes a failed graphics start fatal there); the flag is removed, so the app starts, opens its window and the test reports that drawing is not tested on that machine. Test setup only; the app is unchanged.

## [1.86.17] - 2026-12-23

### Fixed
- The file dialog did not offer `.brp` files (three separate lists of openable formats had drifted apart); they now come from one list, and a unit test keeps the app, the desktop file associations, the link check and the dialog equal.
- The desktop-size test that clicks the middle of the picture failed now and then on a slow machine: it clicked before the framing after the load had finished. It now waits for the framing, like the other pixel-aimed tests (the shared wait moved to `tests/e2e/camera.ts`).

## [1.86.16] - 2026-12-23

### Changed
- When the browser cannot start 3D drawing (WebGL is blocked, or the machine is a remote desktop or virtual machine without graphics), the start screen now says what to do (hardware acceleration, driver, another browser or the desktop app) instead of showing the engine's message.

### Fixed
- A very short negative length in feet and inches read `-0"`; it now reads `0"`.

## [1.86.15] - 2026-12-23

### Fixed
- A model far from the origin (georeferenced coordinates) with one invalid point: the corner of the left-out triangle was moved to 0,0,0, so the model's bounds stretched to the origin and the view framed a box hundreds of kilometres wide around a dot. The left-out corner now sits on one of the model's own points (1.86.14 only).

## [1.86.14] - 2026-12-23

Found in a review of the whole viewer (odd files and odd saved data).

### Fixed
- A model or scan with a point that has no valid coordinates (NaN or infinite, as depth scanners write for a failed measurement) turned the camera into NaN: the view stayed blank until the page was reloaded. Such points and triangles are now left out (point clouds, OBJ, STL, PLY, 3MF and the other mesh formats, STEP included) and a notice tells how many.
- A BCF file with a character reference outside Unicode (for example `&#99999999;`) stopped the whole import with a raw error; it now reads as a replacement character.
- GUIDs read from a BCF file are checked: one with quotes, `<` or `..` could break the XML or the zip paths when the issues were exported again. Such a value gets a new GUID; ordinary ones stay as they are.
- Saved data of the right JSON but the wrong shape no longer stops the app: a colour setting of `null` showed the error screen at every start, and stored issues that are not issues (or lack parts) are cleaned instead of breaking the Issues tab; the same for the Drive settings.

## [1.86.13] - 2026-12-22

### Changed
- The desktop start-up test on macOS now tries `--in-process-gpu` too. Where the machine cannot create a WebGL context at all (the macOS test VM), the test checks that the packaged app starts and opens its window, says that drawing is not tested there, and is strict again; Windows and Linux still open a model, a STEP file and a PDF. Test setup only; the app is unchanged.

## [1.86.12] - 2026-12-22

### Fixed
- Three end-to-end tests (broken links, phone header buttons, unit switch) failed in the release gate on a slow machine: they gave the app only 5 s to show its header after loading the page. They now wait up to 40 s, as the other start-up waits do; the checks themselves are unchanged, and an error screen would still fail them.

### Changed
- The desktop start-up test on macOS tries another software-drawing setting, and that job no longer turns the whole run red while the macOS virtual machine cannot create a WebGL context (Windows and Linux stay strict).

## [1.86.11] - 2026-12-22

### Fixed
- Walking with W, A, S, D, Q, E, C, Space or the arrow keys now counts as moving the view yourself, so the framing that follows opening a file no longer overrides a walk that began while the file was loading. Only the unit test covers the framing rule; the end-to-end test cannot reach that moment.

### Changed
- The test that checks the view survives a reload now waits for the file card's name, not for text that the loading card also shows.

## [1.86.10] - 2026-12-22

### Fixed
- The desktop start-up test on macOS could not start 3D drawing (the test machine has no graphics hardware, so no WebGL context was created). It now asks for software drawing there, as the Linux run does. Test setup only; the app is unchanged.

## [1.86.9] - 2026-12-22

### Fixed
- The automatic framing that follows opening a file no longer overrides the view you set meanwhile: if you dragged, zoomed or pressed a view button after the file was opened, the view stays as you left it. On a slow computer with a large model the framing can come more than a second late, and the view used to jump while you were working.

## [1.86.8] - 2026-12-22

### Fixed
- Release gate: the desktop start-up test now waits for the STEP and PDF model cards, not just the file name. A failure message names the file too, so a STEP file that did not open passed the check before.

## [1.86.7] - 2026-12-22

### Fixed
- Four end-to-end tests failed when the machine was busy (the drawing-line snap, the property links, the zoomed-in line pick, and the per-format select-and-measure test for STEP): they aimed at the model (or pressed "zoom to extents") while the automatic framing after a load was still on its way, which then moved the view away from where the test aimed. The tests now wait for that framing to finish first and then for the camera to be at rest. (In the app the same order is possible only within the first second after opening a file; the later framing is the same kind of view, so nothing is lost for a user.)

### Changed
- The release gate now also runs the command line tool tests, and starts the real desktop app (Linux) which opens a 3D model, a STEP file and a PDF before anything is published.

## [1.86.6] - 2026-12-22

### Fixed
- The command line tool could not open STEP files ("Failed to fetch the STEP engine"), which stopped the website deploy: the check for the STEP engine's download now runs only in a browser on http(s), not in the command line tool and not in the desktop app (which loads from file: addresses). The same holds for the scale reader's check.
- The build step that copies the unbundled assets follows `--outDir` instead of a fixed `dist` folder.

## [1.86.5] - 2026-12-22

### Changed
- Tests: Google Drive links are tested in the browser against a mocked Google API (a folder with a sub-folder, a refused key, a file that is not shared). The test builds its own copy of the site with a dummy key.

## [1.86.4] - 2026-12-22

### Changed
- Tests: the BCF size limit is checked with a small prepared file, so the test no longer runs into its time limit on slower machines. No change in the program.

## [1.86.3] - 2026-12-22

### Fixed
- Clash statuses kept between runs: an Approved (or Fix) clash whose overlap changed, for example in a new version of a file, now comes back as Open instead of staying Approved without a word. The same element id that names another element (other name or type) no longer inherits the status either. Statuses saved by 1.86.1 had no such check and are not reused.
- The "file looks cut off" note no longer appears for whole IFC/STEP files that end with blank lines, NUL padding or a lower-case END-ISO-10303-21.
- When a second open arrives while files are still loading, the message naming a file that failed stays on screen instead of being wiped by the next open.

## [1.86.2] - 2026-12-22

### Changed
- BCF import: a file that would unpack to more than 256 MB is refused with a message before it is unpacked.
- Release workflow: only the job that publishes the release may write to the repository, and the release action is pinned to an exact commit. A unit test keeps both that way.

## [1.86.1] - 2026-12-22

### Fixed
- An IFC file cut off during download is no longer shown as if it were complete: a notice names the file and the number of elements that arrived.
- Files opened one after the other while the demo building is shown (the desktop app's "Open with", quick opens) are loaded one after the other, so all of them arrive, not only one.
- Removing a model after a clash run no longer reports "No clashes found" for models that were not checked again; the Clash tab goes back to "not run".
- A clash keeps its status (Approved, To fix) when the check runs again and after a reload (same two elements of the same two files).
- Files opened right after the start no longer end up apart: a start-up load that the user's files replaced could write the sample project's origin shift into their workspace (the second model landed 100 m away, or a real 0.5 m offset vanished). Each load now keeps its own shared origin and only the current one publishes it.
- Wrong files get a message a person can act on, with the file name, instead of engine errors ("reading 'arguments'", "not valid JSON"); when several files fail every one is named; files of an unsupported type in a mixed selection are listed as not opened.
- Without a network, the first STEP/IGES file or PDF says that its engine needs a connection once (it no longer hangs or raises an uncaught error); the PDF worker is now part of the offline cache and the scale reader stays quiet when it cannot load.
- Shortcuts keep working after a checkbox or slider was used (only text fields take the keys); Space on a focused button no longer also flies the camera; W/A/S/D and the other shortcuts do nothing behind an open dialog.
- Dialogs take the keyboard focus when they open, keep Tab inside, give the focus back when they close, and the help and cloud-link dialogs are announced as dialogs.
- On a phone, tapping a clash, an issue or a saved view closes the full-screen panel so the camera move can be seen.
- A half-written issue comment no longer moves to the next issue that is opened.
- BCF export of clashes: the topic ids are made from the two elements, so exporting again updates the topics in other tools instead of duplicating them.
- When the browser has no room left for the issues, a message says so (they would be gone after a reload).
- Desktop start-up test: on failure it prints the renderer log, the window state and WebGL support.

### Changed
- Tests: scenarios of different users (BIM coordinator, phone, keyboard only, offline, damaged files, misuse) in `tests/e2e/personas.spec.ts`. Reproduced bugs that are still open are marked `test.fail` with the reason; the fix removes the mark.

## [1.86.0] - 2026-12-22

### Added
- Clash tab: "Export BCF" writes every clash as its own BCF 2.1 issue (a view on the clash, both elements selected, clash text in the description). Imported under Issues, each one jumps back to its clash; the same files open in other BCF tools. Round trip covered by an e2e test.

## [1.85.4] - 2026-12-22

### Changed
- Tests: the Escape test is split in two, so the modules and help dialogs are checked in every browser engine and the shortcuts dialog only where files can be written to the origin-private file system (not WebKit). The macOS desktop start-up check runs on macos-15-intel like the release build.

## [1.85.3] - 2026-12-22

### Fixed
- Escape: the help dialog only takes part while it is open, so a dialog that was already open no longer sits under it in the Escape order.

## [1.85.2] - 2026-12-22

### Fixed
- Releasing a model's GPU buffers is now safe to run twice (three's BatchedMesh throws on a second release), so a state update or effect that React runs again can no longer bring up the error screen. The release lives in one place (`src/utils/releaseModels.ts`) with unit tests on real three.js objects; an e2e test checks that replacing and removing models gives every WebGL buffer, texture and vertex array back.

## [1.85.1] - 2026-12-22

### Fixed
- Removing a model released its GPU buffers inside the state update. If React ran that update more than once (two quick taps), the second release threw and the error screen came up; "Try again" then restarted the 3D view with already released batches and every frame failed (`Cannot read properties of null (reading 'image')`). Buffers are now released once, after the screen no longer shows the model.
- Escape closes dialogs (shortcuts, modules, help, install, cloud link, bug report), the topmost first.

## [1.85.0] - 2026-12-20

### Added
- Desktop update message: **Remind me in a week** and **Skip this version** (no message until a newer version comes); both are remembered between starts and do not install the waiting update when Kubiro closes.
- Edges only where they help: the edges of a part are hidden while the part is smaller than about 10 pixels on screen and fade in as you zoom closer, so pipes, sprinkler heads and other thin parts no longer turn into black smudges from far away, while walls, slabs and other large parts keep their edges. The part sizes are worked out once when the edges are built; the graphics card does the rest, so orbiting and zooming stay as fast as before. The "edges only" display mode still shows every edge. Works for every format.
- Windows installer run by hand over an installed Kubiro: its first page offers **Update** (recommended) or **Uninstall**. Update keeps the install mode and folder without asking and opens Kubiro when done; Uninstall starts the installed app's uninstaller.

### Changed
- **Restart now** installs the update silently (no installer pages, no "Run Kubiro" question) and opens Kubiro again by itself.
- The Windows installer no longer has a folder page: a fresh install goes to the standard folder, an update keeps the existing folder.
- Release builds install the Windows installer on the build runner and click through the update and uninstall pages before anything is published.

## [1.84.0] - 2026-12-20

### Added
- Windows shortcuts in a dropped folder: a project folder that only holds shortcuts (`.lnk`, or `.url` with a `file:///` address) to models elsewhere on the computer now opens those models in the desktop app. Shortcuts in sub-folders and shortcuts to a whole folder are followed too; shortcuts whose target is missing or not a model are listed with the reason.
- Browser: such shortcuts cannot be followed by a web page. Kubiro now says so, shows where each shortcut points (read from the shortcut file) and offers the file chooser or the desktop app, instead of reporting an empty folder.

## [1.83.0] - 2026-12-19

### Added
- glTF/GLB: a node's `extras.category` (e.g. `IfcPipeSegment` from a module's 3D export) becomes the element type, so such models can be filtered, coloured and clash-tested by type like IFC.

## [1.82.1] - 2026-12-19

### Fixed
- Phone: a file opened while the demo building is shown now shows the model; the side panel no longer unfolds over the whole screen.

### Added
- Layout guard e2e test: 9 window sizes, every side panel tab; reports cut-off, overlapping or squeezed controls and main parts that moved (geometry baseline in `tests/e2e/layout-baseline.json`, screenshots in the test report).

## [1.82.0] - 2026-12-18

### Added
- Module API: `models.list()` gives each model's `originOffset` (viewer = file + originOffset), so a module can place data made from the file's own coordinates, e.g. a command-line run, where the model is shown.

## [1.81.0] - 2026-12-18

### Added
- Module API: `models.elements({ modelId, types, box, visibleOnly, limit })` and the command `kubiro.elements` list the elements of the open models with type, name, storey and box (no properties), for every format that has elements. Modules can read the building, e.g. find the columns, beams and slabs of a hall.
- CLI: `kubiro list --json --bounds` adds each element's box (model coordinates, metres, Z up).

## [1.80.15] - 2026-12-18

### Changed
- Install information is one clear table in the README: each device, the exact file to download (linked to the latest release), and the first-start step. The duplicated second table is gone.
- docs/INSTALL.md uses the real file names (`linux-x64.AppImage`, `linux-x64.deb`, not `x86_64` / `amd64`), gives the Linux first-start commands, and fixes the update paragraph.

## [1.80.14] - 2026-12-18

### Fixed
- README: the desktop installer table renders as a table (it had no header row), and the macOS rows link to the Releases page for the `.dmg` files.

## [1.80.13] - 2026-12-18

### Fixed
- `viewport.focus` (and `kubiro.focus`) now also frames the extra split views (Top, Front, Side), each in its own direction, so something outside the loaded models stays in view in every view.

## [1.80.12] - 2026-12-18

### Fixed
- A model kept in the browser whose save took longer than 12 s (a big file, a slow disk) was treated as not saved, so it did not come back after a reload although it was stored. Only a browser that never answers when the database is opened is given up on now (8 s); a save that is slow but working is waited for.

## [1.80.11] - 2026-12-18

### Fixed
- Loading screen could stay up for ever when the browser's IndexedDB never answered (seen in Firefox, after the model was already listed): opening the cache now gives up after 8 s and saving/cleaning it after 12 s; the model stays usable, just not cached.
- Desktop app: the window may navigate only to its own index.html (any #hash), and to the dev server (localhost:3000) only when ELECTRON_DEV=1.

## [1.80.10] - 2026-12-18

### Fixed
- Release gate: the desktop layout tests waited only 5 s for the app to start, which is not enough on the busy GitHub runner (the 1.80.8 release stopped there). They now wait up to 30 s for the header once at start-up; every check after that keeps its usual timeout.
- Release gate: the 30,000-box performance budgets set in 1.80.8 (10 s / 5 s) were calibrated on a fast machine; the GitHub runner needs 5.3–5.9 s to list the model and freezes the page for 5.2–6.0 s. Budgets are now 20 s / 15 s (about 3× the runner). The ~5 s freeze is a known performance issue to work on.

## [1.80.9] - 2026-12-18

### Fixed
- Phone header: the right-hand buttons ran off screen and squeezed the scrolling button row (including Modules) to zero width. On phones the app name is hidden (the logo stays), spacing is tighter, and every header button can be tapped.

## [1.80.8] - 2026-12-18

### Fixed
- Header scroll fade: observers are attached once per header element (callback ref) instead of on every render.
- Performance smoke test limits tightened to 10 s (listing) and 5 s (longest stall).

## [1.80.7] - 2026-12-18

### Added
- Tests: an offline test (`tests/e2e/offline.spec.ts`): after one visit the web app starts and opens an IFC file with no network.

### Changed
- Desktop app: the window never navigates away from the app (a link that would replace it opens in the system browser), and only web and mail links leave the app at all (no file: or custom-scheme links).

## [1.80.6] - 2026-12-18

### Changed
- Narrow windows and tablets: header buttons that do not fit now fade at the hidden edge (and the fade follows the scrolling), so a half-visible button reads as "more this way" and not as a cut-off.

## [1.80.5] - 2026-12-18

### Added
- Tests: a performance smoke test (`tests/e2e/perf.spec.ts`) opens a synthetic 30,000-box model (360,000 triangles) and checks the time to list it and the longest page stall against generous budgets.

## [1.80.4] - 2026-12-18

### Fixed
- Full screen (Shift+F / the header button): pressing it again quickly could be undone by the browser's late "left full screen" report of the earlier change, so the header came back by itself. Reports that arrive within 0.7 s of a toggle are ignored. A test delays that report by 400 ms and fails without the fix.

### Changed
- Tests in Firefox (`PW_BROWSER=firefox`) get a 120 s timeout per test (software WebGL on a CI runner is slow); assertions are unchanged.

## [1.80.3] - 2026-12-18

### Changed
- Hungarian wording: Orbit is "Forgatás" (the same word as in the controls help; "Körüljárás" read like walking), the projection button is "Orto" next to "Pers", the clash CSV columns read "A modell", "A elem", "A kategória" like the existing "A csoport", and the 1-4 shortcut help says "Oldalt" like the view button.
- Desktop releases: a running release build is no longer cancelled by the next version bump. With frequent pushes every build was cancelled, so no desktop release came out after 1.78.1; now the running one finishes and the newest waiting bump runs after it.

## [1.80.2] - 2026-12-18

### Fixed
- Hungarian strings that were still English: the view navigation and orthographic labels, the CSV export headers of clash results, and the Drive backup link name are now Hungarian. A unit test fails when a Hungarian string equals the English one without being on the list of deliberate brand and technical terms.

## [1.80.1] - 2026-12-18

### Fixed
- Accessibility: the icon buttons of a model card (show only this model, zoom to model), the opacity slider and the walk speed slider now have names for screen readers and voice control; a test checks that every visible control in every side panel tab has a name.

### Changed
- README (EN/HU) and the install guide list the new desktop shortcuts and "Open with Kubiro".

## [1.80.0] - 2026-12-18

### Added
- Module API: optional `host.viewport.focus(target, { keepDirection })` moves the camera (and every split view) to a point or box, with a matching `kubiro.focus` script command (documented in docs/modules.md).
- Scripting: `kubiro.project { point }` gives the viewport pixels of a model point (the counterpart of `kubiro.pick`); the BCF-on-drawing test clicks the line where the model projects it instead of at fixed pixels, so it does not depend on the engine's framing.
- Desktop keyboard: 1 / 2 / 3 / 4 switch to the 3D, Top, Front and Right views; Ctrl/Cmd+O opens models. Both are listed in the Controls dialog.
- Desktop app: the window remembers its size, position and maximized state (and stays on a connected screen).

## [1.79.1] - 2026-12-18

### Changed
- Test for the header's own tabs: at 1600 px they open the matching side panel tab, at 1280 px they are hidden (since 1.79.0 no other test clicked them).

## [1.79.0] - 2026-12-18

### Added
- Desktop app: "Open with Kubiro" and double-click for model formats (file associations), one running window (a second start hands its files to the first), files dropped onto the app icon. PDF is not associated on purpose.
- CLI: a mistyped command names the closest real one ("did you mean info?"). MCP: protocol tests for every tool with empty and wrong arguments, malformed requests and ping.
- Tests: desktop window sizes (small laptop, full HD, big monitor) and header checks at common widths.

### Fixed
- Desktop header at the common 1280 px laptop width no longer shows half a button ("Do", "Me"): the header tabs appear from 1440 px up and the Install label from 1440 px, where they fit.

## [1.78.1] - 2026-12-18

### Changed
- Regression test for the model card's meta line (1.77.2): at the narrowest and a wide panel it has no dot separators and no value (number with its unit) breaks over two lines.

## [1.78.0] - 2026-12-18

### Added
- Tests: a module-API contract test (`tests/e2e/contract.spec.ts` + `tests/contract/module-host-api.json`) fails when a member that modules rely on is removed or changes type; a Firefox and WebKit (Safari engine) run of the core flows (`e2e-browsers.yml`, `PW_BROWSER=firefox|webkit`, reporting only for now); a desktop start-up test of the real Electron app on Windows, macOS and Linux (`desktop-smoke.yml`, `tests/desktop/smoke.mjs`).

### Fixed
- Phone / installed app on iPhone: the app is as tall as the visible screen (it used the taller 100vh, which pushed the bottom toolbar under the browser bar) and keeps clear of the notch, status bar and home indicator (safe-area insets).
- Phone: the full-screen side panel now covers the floating buttons and the toolbar instead of letting them show through, and its close button is no longer hidden by the markup button.

## [1.77.2] - 2026-12-18

### Fixed
- In a narrow Files panel, the metadata line of a model card (format, element count, size) no longer leaves a dot at the end of a wrapped line. Each value wraps as a whole onto its own line, without separators.

## [1.77.1] - 2026-12-17

### Fixed
- The touch loupe canvas and a pending press-and-hold timer are removed when the viewer is torn down, so no stale loupe stays in the page.
- The phone e2e test for press-and-hold now checks that the camera position, target and orientation stay unchanged while the finger holds and moves. The viewport publishes its orientation on the canvas (`data-cam-quat`).

## [1.77.0] - 2026-12-17

### Added
- Phone: measuring by touch uses a magnifier. Press and hold on the model: a loupe appears above the finger showing the snap point, the camera stays still, and the point is placed where the finger lifts (same for the second point). A quick tap and ordinary dragging work as before.

### Changed
- Phone layout: the side panel takes the whole narrow screen (no sliver of model left, no sideways overflow) and closes itself once the first model is loaded; the exit-fullscreen button moved to the top left so it no longer covers the markup button; the measure hint on touch screens no longer mentions Esc.

### Fixed
- Opening a Google Drive link: when Google refuses the request itself (403 "Permission denied on the service", e.g. the API key's website or API restrictions do not cover this site) the message now says so and what to change, instead of wrongly blaming the file's sharing.
- Opening a Drive folder link now also opens the models in its sub-folders (up to 3 levels).

## [1.76.1] - 2026-12-17

### Changed
- Desktop releases are published only after the type check, unit tests and the full end-to-end suite pass, and after a check that the update files (`latest*.yml`) match the installers, so installed apps can always update to the new version.
- Rules for AI coding agents in `AGENTS.md` (read by Claude Code through `CLAUDE.md`), including: every bug fix comes with a regression test.

## [1.76.0] - 2026-12-17

### Changed
- Split screen: all extra views (Top, Front, Side) now share ONE WebGL renderer and one canvas laid over the split area, each view drawn into its own rectangle. Before, every view had its own WebGL context that compiled every shader again and kept its own copy of the geometry: three extra views cost about three times the shader compile time and GPU memory. On a machine without a GPU, opening four views froze the page for tens of seconds (this made the split-screen end-to-end tests time out on the CI machine); it is about a third of that now, and the drawing is faster on normal machines too.
- Dragging a divider moves the layout through a CSS variable and saves on release, without re-rendering the whole app for every pointer move; size changes of the views are drawn once per frame.
- Extra views no longer use multisampling on a machine without a GPU.

### Fixed
- Split screen: a divider released right after its last move saved a position one step short; the position at the release is saved.
- Module API: `canvas()` returns the clicked split view's element (not a canvas of its own any more); use its `getBoundingClientRect()` and `dataset.splitView`.

## [1.75.6] - 2026-12-17

### Changed
- The split smoke test measures the Top view's frame after a reload, not its canvas. The log from 1.75.5 showed the saved ratio comes back right on GitHub's runner, but the canvas was not there yet when the test measured it: an extra view only makes its canvas once the main view is up. The test now waits up to 30 s for that canvas separately.

## [1.75.5] - 2026-12-17

### Changed
- When the split smoke test's reload check fails, it writes the shares before and after, the saved ratios and the layout width to the log: the check fails only in the full suite on GitHub's runner, never locally.

## [1.75.4] - 2026-12-17

### Changed
- The split smoke test compares the Top view's share of the split area after a reload, not its pixel width: on GitHub's runner the area itself came up a different width after the reload, so the pixel check kept failing although the saved ratio was right.

## [1.75.3] - 2026-12-17

### Changed
- The regression test for the split divider now sends the last move and the release in the same task (what a slow CI machine does), so it fails on the old code; the CPU-throttled version passed on both.

## [1.75.2] - 2026-12-17

### Fixed
- Split screen: a divider dragged and released right after its last move could be saved one step short (the saved ratio came from the last drawn layout, not from the release point), so the layout after a reload differed from the one left. The release point is saved now.
- The split-screen smoke test read the view width before the layout had settled after the drag (it failed on the slower CI machine and blocked the web deploy); it waits for the width to settle now, and a regression test covers the saved divider position.

## [1.75.1] - 2026-12-17

### Fixed
- NOTICE names linkedom (ISC License), which the command line tools bundle.

## [1.75.0] - 2026-12-17

### Added
- **Command line tools** (`kubiro`): the app's loaders and checks without a browser, for every format the app opens except PDF. Commands: `info`, `list`, `count`, `props`, `qto` (quantity CSV), `clash` (models against each other, tolerance, clearance, clash rules from the app; CSV, JSON and BCF output), `bcf` (read a BCF file), `convert` (to glb, gltf, obj, stl, ply) and `report` (batch over a folder: summary, quantities, clashes as CSV, JSON and BCF). Human-readable tables or `--json`; `-l hu` for Hungarian Excel CSV. Guide: docs/CLI.md.
- **MCP server** (`kubiro mcp`): AI assistants such as Claude can open models locally and ask about them (open models, counts by category and level, element lists and properties, quantities, clashes, BCF, conversion).
- Each release now includes `kubiro-cli-<version>.zip` (runs on Node.js 22+ on any platform).

## [1.74.1] - 2026-12-17

### Fixed
- Drop overlay in Safari: it no longer flickers off and on while files are dragged over the app (Safari reports no related element when the pointer moves between elements; leaving the window is now told by the pointer position).
- Split screen smoke test waits for the layout to settle after a reload (it failed now and then).

## [1.74.0] - 2026-12-17

### Changed
- Kubiro now lives at its own address: **https://kubiro.app**. The old address (niricaco.github.io/Kubiro) redirects there. Links, README, install guide and share previews point to the new address. Models you kept in the browser at the old address stay there; open them again once at kubiro.app.

## [1.73.3] - 2026-12-17

### Fixed
- The "Drop BIM or 3D files" overlay could stay stuck over the whole app (a drag that ended without a drop, e.g. Esc, or a drag that was not of files). It now appears only while files are dragged over the window and disappears by itself when the drag stops.
- The slow-performance notice no longer appears while models are loading (opening big files stalls the page by nature). Those stalls stay in the problem report; the notice is for stalls after loading.

## [1.73.2] - 2026-12-17

### Fixed
- Parallel (Ortho) view: zooming out stopped at the perspective distance limit until the 3D button was pressed. Switching to Ortho now sets the distance limits for the parallel camera.
- The slow-performance notice no longer suggests the desktop app when it is already running in the desktop app.

### Changed
- Desktop installers are built and published on every version bump pushed to `main` (the release tag is created automatically), so the desktop apps' auto-update always has the newest version.

## [1.73.1] - 2026-12-17

### Fixed
- Module API: an error in one module's pointer-move handler no longer stops the handlers of the other modules.

## [1.73.0] - 2026-12-17

### Added
- Module API: `host.viewport.onPointerMove(cb)` (optional, Kubiro 1.73+) gives a module every pointer move over the main view and the extra split views, e.g. for a cursor preview.
- Module API: while an event of an extra split view is handled (a click or a pointer move), `ray`, `project`, `pick`, `camera` and `canvas` answer for that view: `project` returns pixels relative to that view's canvas, `canvas()` is that view's canvas. Module drawing tools therefore work in the Top / Front / Side views.

## [1.72.1] - 2026-12-17

### Fixed
- Split views, low-resolution option: it halves the view's own resolution (on a Retina iPad 1 instead of 2 pixels per point). Before it drew at half a CSS pixel, a quarter of that, which looked very blurred on tablets.

## [1.72.0] - 2026-12-17

### Added
- Split screen: finished measurements and the first-point cross are now drawn in every view, with the same adaptive colour as in the main view (the value labels stay in the main 3D view). Objects added by modules already show in all views.
- Split screen: module tools that take clicks (placing a head, a pipe point, ...) also receive clicks made in the extra views; the module's pick runs through the clicked view's camera.
- Split screen: a "½" button on the extra views draws them at half the resolution (a quarter of the pixels) for weak devices; the choice is remembered.

## [1.71.0] - 2026-12-17

### Added
- Split screen: clicking, measuring and snapping now work in every view. A click in the Top, Front or Side view selects (Shift+click deselects, as in 3D), and with the Measure tool the snap marker, the vertex / edge / surface snapping and the perpendicular hints run through that view's own parallel camera; a measurement can be started in one view and finished in another. Module tools that take clicks and the measurement lines themselves are still drawn in the main 3D view only.
- The Top view and the 3D view show the adaptive grid; Front and Side views show an elevation grid (it follows the grid toggle).
- The dividers between the views can be dragged (left/right and up/down); the sizes are remembered.

### Fixed
- The extra split views looked darker than the main view: the studio environment light was a texture of the main renderer and did not exist in the other views. Each view now builds its own.
- The Markup button and the markup layer no longer sit on top of the extra split views; they belong to the main 3D view.

## [1.70.1] - 2026-12-17

### Fixed
- Debug recording: error and console messages no longer carry the real names of open files unless "include file names" was chosen; the names are replaced by the same "file 1.ifc"-style labels as elsewhere in the recording.
- Split views: closing a view frees its WebGL context at once, so switching the layout repeatedly cannot make the browser drop the main view's context.
- End-to-end tests of module picking wait for the camera to frame the model (they failed now and then).

## [1.70.0] - 2026-12-17

### Added
- Split screen (header button, remembered): "2 views" = Top (parallel) next to the main 3D view; "4 views" = Top, Front, Side and 3D. Every view has its own camera (pan and zoom, fit button) and draws the same scene, so selection highlights, colours, clipping and hidden elements are shared. Works for every format and in module workspaces; a workspace can ask for a layout with `view.split` / `setView({ split })`. 
- The compass's north arrow follows true / map north from the IFC (IfcMapConversion rotation, else the context's TrueNorth) when the file has it; otherwise the model's +Y as before.

## [1.68.0] - 2026-12-17

### Added
- Full screen / distraction-free mode: header button or Shift+F (not while a module workspace is active, which owns the letters). The browser goes full screen where it allows it, and the header and the left panel disappear; a small exit button (top right) or Esc brings them back. Works in the viewer and in module workspaces.

### Fixed
- The view compass / view cube was hidden under a module workspace's left tool strip; it now sits next to it.

## [1.67.0] - 2026-12-17

### Added
- Debug recording (Help > Report a problem > "Record a session for debugging"): logs mouse, wheel, touch and key events, the camera over time (so the state before and after each action is in the timeline), file sizes, app version, browser and graphics card, and errors. A red bar shows while recording; "Stop and save" downloads one JSON file. Off by default, in memory only, never uploaded. No model content; file names are replaced by "file 1", "file 2" unless ticked; text typed into fields is not recorded; small screenshots every 5 s only if ticked.

## [1.66.0] - 2026-12-17

### Added
- Module workspaces (generic, optional in the MIT `src/extensions/api.ts`): `ui.addWorkspace`, `ui.onWorkspaceChange`, `ui.activeWorkspace` and `viewport.setView`. A workspace can hide the sidebar, dock, properties panel and grid, fills left, right and status regions, and sets projection, top view and a cut-above plane. The header gets a Kubiro-owned switch "Viewer | <workspace>". The viewer's own panel, projection and section state is only overridden while a workspace is active and is exactly back on leave. While one is active Kubiro's own single-letter shortcuts (H, M, F, V, walk) are off. The last active workspace is remembered and entered again when its module registers it; a stopped or removed module leaves it automatically. Scripting: `kubiro.workspace {id|null}`, `kubiro.workspaces`.

## [1.65.5] - 2026-12-17

### Added
- Help > About shows a GitHub Sponsors link next to the Ko-fi support link (English and Hungarian labels).

## [1.65.4] - 2026-12-17

### Fixed
- Wheel zoom in with the cursor over empty space (between members, over the floor grid) could stall: the step left the camera where it was. A wheel step that moves nothing is now followed by a dolly along the cursor ray (camera and target together). The root cause could not be reproduced with the test models, so this is a safety net; `data-zoom-stall-fix` on the canvas counts how often it fired.

## [1.65.3] - 2026-12-17

### Fixed
- Wheel zoom toward the cursor next to a surface: zooming in started and then jumped back out, and zooming out crawled. The zoom pivot is no longer put nearer than twice the minimum distance (the controls clamped the camera back out), and zooming out only ever moves the pivot farther.

## [1.65.2] - 2026-12-16

### Changed
- Desktop releases: the release notes now collect every CHANGELOG section since the previous release, not only the newest version's. The first desktop release, v1.65.1, is out on GitHub Releases.

## [1.65.1] - 2026-12-16

### Fixed
- Desktop build: the macOS installers are built on GitHub's Intel macOS runner, because jobs for the Apple Silicon runners were cancelled for lack of capacity. Both `.dmg` files (Apple Silicon and Intel) are still produced, ad-hoc signed and without the hardened runtime (which needs notarization and would stop the app from starting).

## [1.65.0] - 2026-12-16

### Added
- Module API: `pick` also snaps to model edges and their midpoints (any format: mesh triangle edges and drawing lines) and reports `snapKind` and the `edge`; new `viewport.raycast(origin, direction, maxDistance)` finds the first model surface along a ray (e.g. clash checks of drawn pipes).

## [1.64.1] - 2026-12-16

### Fixed
- Header: Sign in, Install and Open Model sit in their own group at the right end that never scrolls away; before, on a tablet or a 1280 px window the scrolling button row pushed Open Model out of view, and the account menu's drop-down would have been clipped by it. The other buttons still scroll sideways when they do not fit.

## [1.64.0] - 2026-12-16

### Added
- CAD style mouse: middle-drag pans and Shift + middle-drag orbits (wheel zooms at the cursor as before). Left-drag still orbits, so a touchpad works as before. Listed under keyboard shortcuts.
- Module API: `viewport.setClickInterceptor` gives a module's drawing tool the clicks (press and release without dragging), so the view can still be orbited, panned and zoomed while a tool is active.

## [1.63.0] - 2026-12-16

### Added
- "Sign in with Google" in the header (shown only when the build has a Google client ID, same one as the Drive back-up). It asks for `openid email profile` only, shows the name and e-mail, and keeps the token and profile in memory: nothing is stored in the browser, a reload signs out.
- Module API: `host.auth.user()` and `host.auth.onChange()` (`src/extensions/api.ts`, MIT part) give modules the signed-in account (`sub`, e-mail, name); the token is never handed over.

## [1.62.2] - 2026-12-16

### Changed
- The "Dark CAD" viewport background is pure black (#000000) instead of #0E1116, so OLED screens switch those pixels off. The grid lines stay as before.

## [1.62.1] - 2026-12-16

### Fixed
- The GitHub Pages build now passes the repository variable `MODULE_LINKS` as `VITE_MODULE_LINKS`, so module links set for the build actually appear (before, only links typed on the device worked).

## [1.62.0] - 2026-12-16

### Added
- The Modules dialog can link each planned module to its page. A link set at build time (`VITE_MODULE_LINKS`, a JSON object such as `{"stock":"https://…"}`, https only) or typed in the dialog (kept on this computer only) shows an "Open" button in a new tab; without a link the module stays "Coming soon". No link is built into the app.

## [1.61.1] - 2026-12-16

### Security
- Installing a module from a file now asks for confirmation first, naming the file and saying that it is program code that runs with the app's access; a declined confirmation installs and runs nothing. The warning under the button is shown more clearly.
- Safe start: `?safe` at the end of Kubiro's address starts it without any installed module, so a module that breaks the app can be switched off or removed (described in docs/modules.md and in the warning).

## [1.61.0] - 2026-12-16

### Added
- Modules: the Modules dialog can install a module from a file (.js), switch it on or off and remove it. Installed modules are kept in the browser and start with the app. A module gets a generic, format-agnostic API (src/extensions/api.ts, MIT licensed): pick a point with its face normal and element on any model, draw its own 3D objects, a floating panel, keyboard handlers that run before Kubiro's shortcuts, private storage, and saving files. See docs/modules.md.
- Scripting: `window.kubiro.commands()` and `window.kubiro.run(name, args)` run Kubiro's commands (models, element properties, camera, pick) and the commands of installed modules with JSON in and out, for scripts, browser automation and AI agents.

## [1.60.0] - 2026-12-16

### Added
- **Install** button in the header opens an Install dialog for every device: one-click install of the web app where the browser offers it, otherwise the exact steps for iPhone / iPad (Safari, Chrome, Edge), Android (Chrome, Samsung Internet), Safari on Mac and Chrome / Edge; Firefox users are pointed to the desktop app. On a computer it lists the latest desktop downloads from GitHub Releases, the ones for this computer first (Apple Silicon vs Intel guessed where the browser tells), with sizes and the first-start security steps.
- Desktop app updates itself from GitHub Releases: the Windows installer and the Linux AppImage download new versions in the background and install them on restart; macOS, Windows Portable and `.deb` show a message with a link to the download page.
- Install guide: `docs/INSTALL.md`; README install section for every platform and device.

### Changed
- Desktop build: the Electron main process is bundled into one file and the packaged app carries no `node_modules` (smaller installers). Releases are made by pushing a `vX.Y.Z` tag that matches `package.json`; the workflow checks the match, uses the CHANGELOG section as release notes and publishes the update metadata. "Run workflow" by hand makes a test build without publishing.

## [1.59.2] - 2026-12-16

### Added
- Render smoke tests (tests/e2e/smoke.spec.ts): one small public sample per format family (IFC, georeferenced IFC, DXF, PDF plan, glTF, STEP, point cloud, OBJ) must load, draw a non-blank viewport and raise no page or console errors; plus the Modules dialog and a narrow window.
- CI: the Pages deploy now waits for type check, unit tests and these smoke tests, so a broken build is not published. The full end-to-end suite keeps running on every push and pull request, now with type check and unit tests first and the failure artifacts kept.

## [1.59.1] - 2026-12-16

### Fixed
- Header on a tablet or a narrow window: the buttons on the right (Open Model, Docs, ...) no longer run off screen. Controls and Modules are now icon buttons next to Docs, so they are always reachable; the repeated side-panel tabs (Files, Layers, ...) show in the header only on wide screens (1280 px and up), and on a phone the button row scrolls sideways. Below 1024 px the Open Model button shows its icon only.
- Modules panel: a water-drop icon for Kubiro Sprinkler, dialog role for screen readers, and clearer Hungarian wording.

## [1.59.0] - 2026-12-16

### Added
- A "Modules" entry in the header lists the modules planned on top of the free viewer, each with a one-line description and a "Coming soon" badge: Kubiro Cloud (sharing, teamwork, reports), Kubiro Sprinkler (sprinkler design and hydraulic sizing) and Kubiro Stock (warehouse and inventory). Information only, in English and Hungarian.

## [1.58.1] - 2026-12-16

### Fixed
- Flatten to 2D: covered by tests that picking (ray hits, snapping) and the element boxes used by the clash run come out flat too, because they are all computed from the world matrices at use time; the merged edge overlay is rebuilt when the switch changes.

## [1.58.0] - 2026-12-16

### Added
- "Flatten to 2D" switch on every model card (any format): squashes the height axis so a drawing that carries real elevations (e.g. an underlay with +150 m objects) looks like the plan again. Positions in plan stay the same; switching it off restores the heights.

## [1.57.4] - 2026-12-16

### Fixed
- DWG: entities whose extrusion direction is stored as a zero vector (as in the road/axis layers of some underlays) collapsed to the drawing origin, which looked like a far-away stray group of thousands of points. A zero vector now means "not set" (plain XY plane). Checked on the real file: no vertex is left near the origin and the top view matches the PDF.

## [1.57.3] - 2026-12-16

### Fixed
- DWG with bound external references (underlays) fell apart: an xref block inserted with a unit-conversion scale such as 0.001, although its coordinates already sit in the drawing's own system, was shrunk a thousandfold into a far-away "stray" group. When the content lines up with the other underlays only without that scale, the scale is now ignored (listed in the file diagnostics as `unitScaleIgnored`).

## [1.57.2] - 2026-12-16

### Fixed
- iPhone and iPad: .ifc, .dwg and other CAD files were greyed out in the Open file picker, because iOS disables every file type it does not know when the input has a type filter. On iOS/iPadOS the filter is now left off for the open, PDF and BCF pickers (desktop keeps it); unsupported files are still turned down with a message after the pick.

## [1.57.1] - 2026-12-15

### Added
- Files > Storage lists the copies kept of every export (newest first, up to 40), with "Save again" (share sheet or download) and remove. Before, the copies were kept but could not be reached.

### Fixed
- Closing the share sheet without saving no longer clears the "not exported yet" mark of the markup.
- Drive back-up: the waiting markup of one drawing no longer replaces the waiting markup of another (each drawing, and each file of the same name, keeps its own entry and its own Drive file).
- Drive back-up: a rate limit or a Google server error (429, 5xx) keeps the file waiting for the next pass instead of marking it failed at once.
- Drive back-up: the markup is queued at once but uploaded a few seconds after the last stroke, not after every stroke; a renewal of the Google sign-in without a tap is tried at most once every 10 minutes (it can be blocked as a pop-up, especially in Safari).
- Markup history reads only the drawing's own entries (it read every drawing's history on each stroke, slow on a tablet), and strokes made within a minute of each other update the newest entry, so the 30 kept states span more time; an erase or a clear always starts a new entry.

## [1.57.0] - 2026-12-15

### Added
- Optional back-up to your own Google Drive (off by default; the block appears under Files > Storage only when the build has a Google client ID, `VITE_GOOGLE_CLIENT_ID` / repository variable `GOOGLE_CLIENT_ID`). After "Connect Google Drive", every export (PDF, BCF, PNG) and the markup of each drawing are copied to a "Kubiro" folder in the Drive, one sub-folder per drawing (the markup as one small JSON file that is updated in place). It uses the drive.file permission, so Kubiro only sees files it created itself, and the drawings are never uploaded. Files wait in a queue in the browser and go up when the network is back, when the app returns to the front and every minute; a sign-in that ran out shows "sign in again" and waits for one click. A short status ("Drive ✓", "2 waiting", "failed") shows in the markup bar and in Storage.

## [1.56.0] - 2026-12-15

### Added
- Nothing made in Kubiro is lost any more. Markup exports (PDF, PNG, BCF), the view PNG and the BCF issue export now go through one path: on a tablet the system share sheet opens (iPad: Save to Files, the Google Drive app, ...), elsewhere the file downloads as before; and a copy of every exported file is kept in this browser (the last 40, up to 200 MB) in case the sheet is closed by mistake.
- Markup keeps its earlier versions: every saved state is also stored in the browser's database (the last 30 per file), and a history button in the markup bar brings an older state back (for example after "Clear all").
- A "not exported yet" warning (and an amber dot on the Markup button) shows while the markup exists only in this browser.

## [1.55.1] - 2026-12-15

### Fixed
- PDF scale detection: the pattern no longer uses a regular-expression lookbehind, which Safari before 16.4 cannot read; there, it stopped the whole app from loading.
- Walk mode: Shift is also the run key, so Shift + drag selects only while no movement key is held; running and turning the view with the mouse works as before. Not while the pointer is locked for mouse-look either.
- Walk mode from a Top view: looking straight down, the heading is taken from which way is up on the screen, so entering Walk keeps the view turned as it was (before, it always swung to face the same direction).
- PDF scale: a detected scale that arrives while the user's own scale is still being built no longer replaces it, and when two scales are started one after the other only the last one's result is kept (the other is freed).
- The end-to-end tests for detected PDF scales now check the automatic behaviour of 1.55.0.

## [1.55.0] - 2026-12-15

### Changed
- The scale a PDF sheet states (in its text, or read by text recognition when the letters are outlines) is now applied automatically: no Enter or Set needed. The best one is used (the title block first, then the bottom edge), the header shows it as "1:100 (detected)", and the other scales found on the sheet stay as quick buttons; one click on a button switches to that scale.
- A scale the user has set or calibrated is never replaced by a detected one, and only that user-set or calibrated scale is remembered for the file. Detection alone is not remembered.

## [1.54.0] - 2026-12-15

### Added
- Scale of a PDF whose letters are drawn as outlines (no text to read): the bottom strip of the page picture is read by text recognition, in three pieces, in a background worker, and the result is offered exactly like a scale found in the text (in the field, confirmed with Enter or Set; nothing is applied by itself). It only runs for sheets that have no scale in their text, one sheet at a time, and the worker is shut down afterwards so its memory is freed. The recognition files (about 15 MB: engine and the English model) are served from Kubiro's own address, never from another site, are loaded on the first such sheet only and are not part of the install-time cache; the drawing itself never leaves the browser. Offline on the very first use the scale simply stays manual.

## [1.53.3] - 2026-12-15

### Fixed
- Switching to Walk mode from a Top (or Bottom) view no longer tilts the view on the first WASD move. The walk heading and pitch are taken from the view direction instead of unstable Euler angles.

## [1.53.2] - 2026-12-15

### Fixed
- Walk mode: Shift + drag makes a box selection instead of turning the view. Holding Shift suspends mouse-look for that drag.

## [1.53.1] - 2026-12-15

### Fixed
- PDF on the new white background: with the page picture hidden (or not made), the lines and texts were lifted to light grey for a dark background and vanished on white. Their colours now follow the actual background: dark colours are lifted on a dark background, light ones darkened on a light one, and with the picture shown the real colours stay.
- File cards: the grip also works from the keyboard (arrow up / down moves the card one place, the focus stays on it); the card order is saved as soon as it changes; two loaded files with the same name no longer share one card identity.
- PDF page pictures: a margin tile counts as blank only when it really is (checked on a 256 px copy instead of 48 px), so a small mark in a margin is no longer dropped.
- Cancelling a load also frees the page-picture textures of PDF pages read so far.
- Scale field: an enlargement (ratio below 1, e.g. a 250:1 detail) no longer shows as 1:0.
- PDF names: only a real Windows short name (8 characters, like UNI-TI-2.PDF or PLAN~1.PDF) is replaced by the document title; ordinary upper-case drawing names such as PLAN-2.PDF or S-01.PDF keep their own name.
- Markup on a tablet: a palm or finger that lands while the Pencil draws no longer cancels the stroke or moves the view.
- Markup storage: coordinates are kept to 7 significant digits (a pen stroke takes about half the room) and the limit is raised to 3.5 MB; when the browser still refuses to store, the bar says so instead of losing the marks silently. Pending marks are also saved at once when the tab goes to the background (iPadOS may close background tabs).

## [1.53.0] - 2026-12-15

### Added
- PDF drawing scale is read from the sheet itself: on every PDF page the text is searched for "M1:100", "1:50", "SCALE / LÉPTÉK / MÉRETARÁNY : 1:100" and similar (a scale label next to the number, standard scales, and the bottom strip and title block corner count most). The scale block opens with the best one in the field; one Enter (or Set) confirms it, nothing is applied by itself. If several scales are written (detail views), they are offered as buttons. Calibrating by measuring still overrides it, and a scale confirmed once is remembered for that file.

## [1.52.7] - 2026-12-15

### Fixed
- The viewport background goes back to the saved colour when the last PDF is removed. A colour picked while a PDF is shown now applies to that PDF view only and is not saved as the background.

## [1.52.6] - 2026-12-15

### Fixed
- Closing the left panel crashed the whole app ("Application Startup Error", React error #300): the Files card code (v1.48.5 onwards) used hooks after the early return that hides the closed panel. The return now comes after every hook; a test closes and reopens the panel with a PDF and the markup bar open.
- The error screen now has "Try again (keeps the session)" next to the page reload: the open files, views and markup are kept in the browser, so showing the app again restores them.

## [1.52.5] - 2026-12-15

### Fixed
- A PDF whose name arrives as a Windows short name (for example UNI-TI-2.PDF) gets its readable name from the document's Title. The short name stays as a hint in the tooltip. Without a Title the name is kept as it was.

## [1.52.4] - 2026-12-15

### Fixed
- PDF text labels (legend, title block) were drawn about 40% too large and overlapped: the PDF gives the font size (one em) but the viewer treated it as the cap height. They now have the right size and each string is fitted to the exact length it has in the file, so the labels no longer run into each other or past their frames. (With the page picture shown, the picture's own text is what you see; this fixes the selectable text layer and the view with the picture hidden.)

## [1.52.3] - 2026-12-15

### Fixed
- PDF scale: after a calibration or a set, the "1 :" field shows the new scale. Values within 0.1 % of a standard scale show as that scale (for example 1:100), other values with up to two decimals.

## [1.52.2] - 2026-12-15

### Changed
- While a PDF sheet is visible the viewport background is white, so the sheet reads like paper. When no PDF is shown, the background goes back to the one chosen before. A manual pick still wins while the PDF is shown.

## [1.52.1] - 2026-12-15

### Fixed
- Opening new files that replace the saved set removes the old saved copies only after the new files have loaded. A cancel or a failed load keeps the previous saved models.

## [1.52.0] - 2026-12-15

### Added
- Cancel button on the file loading overlay. It stops the remaining queued files; a file already being parsed finishes its current step and its result is dropped. Files that were open stay open. Cloud downloads have no cancel yet.

## [1.51.0] - 2026-12-15

### Added
- Markup on any drawing or model (made with a tablet in mind): a pen, text notes, rectangles, revision clouds and arrows in six colours and three widths, an eraser, undo/redo and show/hide. The Apple Pencil (or a mouse) draws and fingers move the view; "Finger: draws" lets touch draw too (a second finger cancels the stroke, so two-finger pan and zoom still work). Marks stay on the drawing when you pan, zoom or rescale it, and are saved per file on this device only (a new open of the same file brings them back).
- Export the marked-up view as a PNG, as a one-page PDF (a picture of the view, the original PDF is not modified) or as a BCF issue (snapshot with the markup, notes as comments, also added to Issues).

## [1.50.1] - 2026-12-15

### Changed
- The Files panel card order is saved with the rest of the workspace, so it survives a reload and a browser restart, like the other saved session state.

## [1.50.0] - 2026-12-15

### Added
- Files panel: drag the grip on a file card to move it up or down (mouse and touch). The order is kept for the browser session.

## [1.49.2] - 2026-12-15

### Changed
- Lower memory for big plans and models, measured on a PDF with a million paths and a 325 MB IFC (nothing is dropped): the PDF peak went from about 4.7 GB to 3.7 GB of browser memory and settles at 1.4 GB (was 1.5 GB); a large IFC settles at 1.5 GB instead of 2.15 GB, because the IFC engine's WebAssembly memory, which never shrinks, is released after files over 48 MB.
- PDF pages: line colours are stored as bytes (a quarter of the memory), the page's operator list is freed before the picture is rendered, blank white margin tiles of the page picture are plain white quads without a texture, and the picture size follows the device memory (4096 px at 4 GB or less, 3072 px at 2 GB, 8192 px otherwise).
- Reading a big PDF page no longer freezes the interface: the reader hands the thread back every 40 000 operators.

## [1.49.1] - 2026-12-15

### Fixed
- PDF page pictures share one memory budget per file (about 64 million pixels on a computer, 9 million on a phone). One sheet keeps the full size; in a long set every sheet is drawn somewhat smaller. Before, a 20-sheet A1 set kept about 4 GB of pictures in memory.
- A very large sheet is drawn smaller instead of failing (the picture was never drawn below 1:1, so a huge sheet went past the browser's canvas limit).
- With the page picture shown, the text labels of the line layer are no longer drawn on top of the picture's own text (they looked doubled and shifted); they stay selectable. With the picture layer hidden, the labels come back and dark lines are lifted again so they read on the dark background (they stayed black before).
- Removing one PDF file also frees its picture textures.

## [1.49.0] - 2026-12-15

### Added
- A vector PDF page now shows exactly what a PDF viewer shows. The page is rendered by the PDF engine (solid fills, text, images, clipping, colours, annotations) and placed as a picture under the vector lines, in texture-sized tiles (up to 8192 px on the long side, 3000 on phones). The lines stay on top for snapping and measuring. Filled sprinkler symbols, raster images and everything else the line reader cannot express are therefore no longer missing. Turn the "Original picture" layer off to see only the lines.
- If a page is ever too large for the line reader, or the picture cannot be made, a notice says so instead of silently dropping content (the picture still shows the whole page).

### Changed
- With the picture underneath, the lines keep their real colours (black stays black); without a picture they are still lifted to be readable on the dark background.

## [1.48.9] - 2026-12-15

### Fixed
- PDF: the line width (and the stroke and fill colours) now go back to their earlier value when the PDF restores its drawing state (Q), as the PDF standard says. Before, one thick line left every later hairline on the page drawn as thick parallel lines too. A line width set through a graphics-state resource (gs) is read as well.
- PDF: the extra parallel lines of thick strokes count against the segment limit, so the memory cap holds.

## [1.48.8] - 2026-12-15

### Fixed
- Large PDF plans were cut off part-way: a plan whose text is drawn as outlines (every letter a path) can have a million paths, and Kubiro stopped at 600 000, so everything painted last (legend, title block, drawing frame, much of the text) was missing. The limits are now 2 000 000 paths and 6 000 000 line segments, and the page is read into compact typed buffers instead of plain number arrays (much less memory). A real 1 M path plan now opens complete, with dimension texts, legend, title block, frame and revision clouds.
- Thick PDF strokes (pipes, frames; from 1.2 pt wide) were drawn as hairlines. They are now drawn as a few parallel lines, still as one drawing object each.

## [1.48.7] - 2026-12-15

### Fixed
- Files panel: the shortened file name now uses all the free width next to the buttons and grows again when the side panel is widened. Before, the name column was only as wide as its own (already shortened) text, so a wider panel never showed more of the name.

## [1.48.6] - 2026-12-15

### Added
- The scale of a PDF page (typed or calibrated by measuring) is remembered on this computer, keyed by page name and file size. Opening the same drawing again, also after a restart, uses that scale at once and does not ask to calibrate again. Only the ratio is stored (no file contents, no paths); the most recent 300 are kept.

## [1.48.5] - 2026-12-15

### Changed
- Long file names in the Files panel are shortened in the middle, keeping the start and the end visible, and re-fitted when the panel is resized. The tooltip and the click-to-expand still show the full name.

## [1.48.4] - 2026-12-15

### Changed
- Long file names in the Files panel: the full name is in the tooltip, and a click shows it in full (wrapped). A second click cuts it again.

## [1.48.3] - 2026-12-15

### Changed
- Files panel cards are more distinct: a clearer border, a slightly lighter background than the panel, a soft shadow and a sky-blue accent on the left edge. Spacing is unchanged.

## [1.48.2] - 2026-12-15

### Fixed
- Measuring an uncalibrated PDF opens its scale block only for the first measurement on that page. Before, every further measurement switched the side panel back to Files and moved the keyboard focus into the length field, which turned the viewport shortcuts (WASD, Esc, M) off until the user clicked the view again.
- Files panel: a file's size no longer breaks between the number and "KB" (and the element count between number and "elems") in the narrower cards.

## [1.48.1] - 2026-12-15

### Fixed
- The scale auto-focus after a PDF measurement moves only keyboard focus: the side panel does not scroll and the mouse pointer is not moved.

## [1.48.0] - 2026-12-15

### Added
- Measuring on a PDF whose drawing scale was never set: the Files tab opens, that file's scale block opens too, and the measured length is filled into the "actual length" field, selected. Enter calibrates. Files whose scale is already set are left alone.

## [1.47.7] - 2026-12-15

### Changed
- Files panel: each file is a compact card with its own background, border and rounded corners, with a small gap between cards. Hidden (toggled-off) files are slightly dimmed.

## [1.47.6] - 2026-12-15

### Fixed
- PDF drawing scale block: a chevron shows that the closed block opens (the browser's own marker was hidden, so nothing said it was clickable; Safari also hides its marker now). End-to-end test for Enter in the scale field.
- Enter in the scale, calibration and cloud link fields is ignored while an input method (IME) is still composing text.

## [1.47.5] - 2026-12-15

### Fixed
- Loading several files stalled while the Kubiro tab was in the background. The loader gave the browser time to breathe with `setTimeout(0)` and `requestAnimationFrame`; hidden tabs clamp timers to one second (later one per minute) and never run animation frames. It now yields through a message channel, which browsers do not throttle, and only waits for a paint while the tab is visible. In a simulated background tab a six-file load that did not get past the first file in 100 s now finishes in about a second.

## [1.47.4] - 2026-12-15

### Changed
- Enter in an input runs its own button: in the PDF scale block the ratio field sets the scale and the actual-length field calibrates; in the cloud link dialog the link field opens the link.

## [1.47.3] - 2026-12-15

### Changed
- The fine background grid appears later when zooming in: its lines show only once they are at least about 8 px apart, and are fully drawn from about 20 px. The view stays calmer at close zoom.

## [1.47.2] - 2026-12-15

### Changed
- PDF drawing scale in the Files panel: hidden files show no scale block. Visible files show it as a collapsible section, closed by default, with the current scale (for example 1:50) in its header.

## [1.47.1] - 2026-12-15

### Fixed
- Problem report: the "open an issue" address is now kept under GitHub's limit by its encoded length. The old 6000-character cap was on the text, but accented letters and line breaks grow 3–6 times when encoded, so a long Hungarian report made an address GitHub refuses. The cut also never splits an emoji (which made the link fail).
- Removed the unused "show more" text of the paged clash list (the list is virtualised since 1.47.0).

## [1.47.0] - 2026-12-15

### Added
- Stall watch: when several multi-second stalls happen within a minute, an unobtrusive notice says where the time most likely goes. In Chromium it reads the script that ran, so a browser extension (password manager, autofill) is named as the probable cause; it then suggests a private window without extensions or the desktop app (with the download link). Nothing is sent anywhere.
- Optional performance overlay (Controls dialog): frame time, draw calls, JS memory and stall count.
- Opt-in problem report (from the notice and the Controls dialog): tick what to include (app and browser, performance numbers, long stalls as summary or in full, settings, model counts; file names are off by default), see the exact text in a preview, then open a prefilled GitHub issue or copy it. No server, no geometry, no file contents.

### Changed
- The clash list is now truly virtualised: only the rows around the viewport are in the page, however many clashes there are (replaces the "show more" paging of 1.46.8).
- Form controls in the side panels carry autofill-ignore hints (autocomplete off, 1Password, LastPass and Bitwarden-style opt-outs) so password managers do not scan them.

## [1.46.9] - 2026-12-15

### Fixed
- Clash list: changing the status of a row beyond the first page folded the list back to 60 rows, so the row just changed disappeared. The list now goes back to the first page only for a new clash run.

## [1.46.8] - 2026-12-15

### Fixed
- Viewport froze for seconds after a big clash run. A browser trace showed the cause: a browser extension (password-manager autofill) rescanned the page for about 3 s on every change, because the clash list put hundreds of dropdowns into the page. The list now shows 60 rows at a time ("Show more" for the rest) and the per-row dropdown became a small button that cycles Open → Fix → Approved.

## [1.46.7] - 2026-12-15

### Fixed
- Clash groups matrix fits the side panel again: with full names as column headers (1.46.4) it grew to about 730 px and needed sideways scrolling at the default panel width. Columns are now numbered (1, 2, 3 …) like the rows, and the row names use all the remaining width; full names stay in the tooltips.
- Clash dots keep their size on HiDPI / Retina screens again (the merged markers of 1.46.5 dropped the pixel-ratio scaling of 1.44.3).
- The Reopen action of the empty workspace card is covered by an end-to-end test.

## [1.46.6] - 2026-12-15

### Changed
- When models from the last visit need permission to reopen, the centre empty card and the Files panel show the Reopen prompt as the first action, above Open Model and Sample Project. The top bar stays.

## [1.46.5] - 2026-12-15

### Fixed
- The viewport no longer slows to a crawl after a large clash run (965 results on three big models made panning stutter and orbiting nearly impossible, and it was smooth again after Clear). Causes fixed: every clash had its own box and dot object (about two thousand draw calls per frame; now all markers are merged into a few objects, the active clash separate), a new run rebuilt the edges of the whole model although they do not depend on the results unless the view is isolated to them, and the result list (hundreds of rows) was re-rendered on every app update; it is now rendered only when the results or the active clash change.

## [1.46.4] - 2026-12-15

### Fixed
- Clash groups matrix: column and row names show in full when the panel is wide enough. Column names wrap instead of being cut off; row names are cut only when they are longer than the space. Full names stay in the tooltip.

## [1.46.3] - 2026-12-14

### Fixed
- Dropping a folder with more than 20 files that Kubiro can open asks first (with the file count and total size) instead of loading up to 300 models at once; when the folder has more than 300, a note says that only the first 300 were read.
- End-to-end test of a real folder drop (directory handle) and of a folder with nothing to open.

## [1.46.2] - 2026-12-14

### Added
- Drop a whole folder on Kubiro: it is read recursively (Chromium via file handles, other browsers via the entry API) and every supported file inside is opened; unsupported files are skipped quietly. A folder without any openable file shows a clear message instead of a format error. Files dropped next to a folder are handled as before.

## [1.46.1] - 2026-12-14

### Fixed
- Clash depth: a pipe or beam that ends inside a wall (only one face crossed) was measured as 0 mm deep and dropped as a flush contact. The depth now also takes the vertices of each element that lie inside the other, so such clashes are found again with their real depth (e.g. a beam end 50 mm into a wall reports 50 mm). Flush contacts (a wall butting against another, a slab resting on a wall) stay ignored. On the 49 MB Schependomlaan sample this brings back about 100 clashes at the same speed (~3 s for all against all).

## [1.46.0] - 2026-12-14

### Fixed
- Clash detection no longer reports pairs whose bounding boxes merely overlap. The old "wholly inside" fallback tested the centre of the box overlap, which is always inside both boxes, so any long diagonal pipe near a beam (whose boxes are huge and mostly empty) was reported as a hard clash. Containment is now a real inside test (ray parity on sample vertices, only when one element's box lies inside the other's).
- The reported depth is the real overlap of the touching surfaces (the smallest dimension of the region where triangles actually intersect), not the size of a bounding box. The same 107 mm on every clash came from the box.
- Containment and clearance are also found when no surface lies in the contact region.

### Changed
- The tolerance now means what it does in other clash tools: a penetration up to this depth is ignored, so raising it makes shallow clashes disappear (flush contacts under 5 mm are always ignored). New separate option "Clearance test (mm)" (off by default) reports pairs that do not touch but are closer than that distance.
- Clash rows show both model names on their own lines.

## [1.45.3] - 2026-12-14

### Changed
- The cloud link dialog note says the recipient can also save the model to their own computer, so anyone with the link can keep a copy.

## [1.45.2] - 2026-12-14

### Fixed
- Dialogs (cloud link, help, iOS install guide) no longer close when a text selection is dragged out of the window and released over the backdrop. A dialog closes on a backdrop click only when the press also started on the backdrop.

## [1.45.1] - 2026-12-14

### Fixed
- A model referenced from disk that needs the browser's permission again was deleted from the tab's saved work at start-up, so it was lost if "Reopen" was not clicked in that visit (also when restoring a closed tab). The reference now stays until it is reopened or removed.

## [1.45.0] - 2026-12-14

### Changed
- Models opened from your computer are no longer copied into the browser by default. In Chromium browsers (Chrome, Edge) the app keeps a reference to the file on disk (File System Access API) and reopens it after a reload, asking for permission with a "Reopen" button when the browser requires it; only the settings (views, viewpoints, clash rules) stay in the browser. In other browsers a model is not restored after a reload unless you switch on **Storage → Keep models in this browser too**, which also gives back the old behaviour everywhere.
- "Save to computer" on a model opened from a cloud link removes its copy from the browser (cache entry and the tab's copy). In Chromium it uses the system "save as" dialog and then keeps a reference to the saved file; elsewhere it is a normal download and the model is opened from disk next time.
- The Storage section shows which models are referenced from disk and has the new "keep models" switch; Open models and drag-and-drop pick up file handles where the browser provides them.

## [1.44.4] - 2026-12-14

### Added
- Social preview: link cards for LinkedIn, email and chat now show a Kubiro image (1200×630, logo on blueprint blue) with a short English description (Open Graph and Twitter card tags).

## [1.44.3] - 2026-12-14

### Fixed
- WASD speed: a mouse wheel is still recognised as a mouse wheel with page zoom or display scaling (its step is then e.g. 90.9 or 125 px), so wheel forward keeps speeding up instead of slowing down.
- Clash markers keep the same on-screen size on HiDPI / Retina screens (they were half as big there).

## [1.44.2] - 2026-12-14

### Fixed
- Running clash detection again (for example with another tolerance) no longer moves the camera: the view you set stays, so you can see whether a clash disappears. The camera only flies to a clash when you click it in the list.
- The clash markers are small fixed-size dots instead of large spheres, so they no longer cover the contact point; the overlap box outline still shows the actual overlap.
- Walk speed by scrolling: scrolling up now means faster, for a mouse wheel (forward) and for a touchpad (fingers moving up, the macOS default and the Windows precision touchpad alike). Before, a touchpad swipe up slowed it down.
- Clash groups: a model that is in no group is now a group of its own, so its elements are no longer tested against each other (a pipe against its own fitting). New option "Also check inside the same model (self-check)", off by default, for checking one model's own quality; the matrix label of the ungrouped row is clearer.

## [1.44.1] - 2026-12-14

### Fixed
- Opening several cloud links: the full-screen download loader stays up between files instead of flashing the empty viewport after each one. While a link downloads, its progress is shown even if the app is still starting up (the start-up card used to cover it).
- Bottom toolbar: the Grid button has a label and tooltip like the other icon-only buttons, and reports whether it is on.

## [1.44.0] - 2026-12-14

### Changed
- A link with `?open=` (file or folder) no longer loads the sample project, also on the first visit. The download shows the full-screen loading card with the file name (x/y for folders), MB and percent, until the models are open or an error appears; the small bar at the bottom is gone.
- The bottom toolbar fits laptop screens (MacBook Air 1280x800 up to 1470x956) without hidden parts: labels turn into icons with tooltips as the space shrinks (display modes first, then modes and tools; the walk speed shows only in walk mode on narrow screens). If it still does not fit, fade and arrow buttons show that there is more.
- The side panel's "Open models" / "Load sample project" buttons wrap instead of being cut off in long languages.
- New end-to-end checks for 1280x800, 1440x900 and 1470x956 in both languages.

## [1.43.4] - 2026-12-14

### Fixed
- A local file opened later under the same name as a cloud file is no longer saved as a cloud file (which made it expire after 7 days, or stored it as a reference to the cloud copy's bytes). The cloud mark now covers only the save right after the download.
- Very large cloud files (over 512 MB) are not put into the download cache, so opening them does not need an extra full copy in memory; the tab keeps its own copy.
- Storage panel: each Delete button names its file for screen readers.

## [1.43.3] - 2026-12-14

### Changed
- A cloud file held by the cache is stored once: the tab's saved model keeps only a reference to the cache entry instead of a second copy, and both expire together after 7 days. If the cache entry is deleted or expired, the saved model is dropped with it. Files from providers without a cache (Dropbox, OneDrive, plain links) still have their single copy in the tab.

## [1.43.2] - 2026-12-14

### Fixed
- Zoom and pan feel the same over empty ground as over the model: when the cursor is not on geometry, the depth now comes from the ground plane under the cursor (else the content box, else the last surface hit) instead of a short default, so a right-drag or wheel step beside the model moves as much as on it. All formats.

## [1.43.1] - 2026-12-14

### Fixed
- Share message: "Open in email" uses CRLF line breaks (Outlook drops bare line feeds) and warns when the message is too long for a mailto link (about 2000 characters).
- The cloud link dialog scrolls on short screens instead of cutting off its top and bottom.
- The viewport shows the Blueprint Blue default while the 3D view starts, not the old dark colour.

## [1.43.0] - 2026-12-14

### Added
- Cloud files are cached: a Google Drive file (or folder entry) that is unchanged since the last download opens from the browser, also in another tab, without downloading it again. A changed file is downloaded again and replaces the old copy, so there is never more than one version. Other providers have no cheap version marker and are downloaded each time.
- Files opened from a cloud link expire after 7 days (local files after 30). The expiry runs at start-up and every few minutes.
- Storage panel: lists the cloud files held in the browser with their size and expiry, lets you delete each one, and "Delete stored data" clears the cache too.

### Changed
- The download confirmation now says that the files are kept in the browser for 7 days and where to delete them.
- The Storage figures refresh by themselves whenever a model is stored or removed (before, they were only current when the panel was opened).
- Note: a cached cloud file and the copy saved with the tab each hold the bytes, so it takes about twice the file size.

## [1.42.1] - 2026-12-14

### Changed
- The 3D viewport starts on Blueprint Blue everywhere (web, installed app, desktop app). A background picked in the viewport menu is still kept in this browser; the default is not stored.

## [1.42.0] - 2026-12-14

### Added
- The share dialog has a ready-to-send message under the Kubiro link: subject and message, in the language of the link switch, with the link inserted. Each part has its own copy button, there is "Copy all" and "Open in email". The text is editable and the edited version is kept per language in this browser; "Reset to default" brings back the standard text.

## [1.41.4] - 2026-12-14

### Changed
- Removed an unused translation (`cloud.copyManual`).

## [1.41.3] - 2026-12-14

### Fixed
- A Drive `open?id=` link that points to a folder (Drive for desktop "Copy link") is now opened as a folder instead of failing.
- Cloud link errors now name the real cause instead of always saying the file is not public: HTTP status and Google's reason are shown, with their own messages for a rejected referrer, an invalid key, a disabled Drive API and an exhausted quota.

## [1.41.2] - 2026-12-14

### Fixed
- Copy buttons stay real buttons for keyboards and screen readers (the result is announced from the label); on Mac and iOS the fallback hint says ⌘C. New end-to-end test for the copy feedback.

## [1.41.1] - 2026-12-14

### Fixed
- Copy buttons (cloud link, view link) now show what happened: a check and "Copied!" for two seconds after a successful copy, and "Press Ctrl+C" with the text selected when the browser blocks the clipboard. The Diagnostics copy button already had feedback and is unchanged.

## [1.41.0] - 2026-12-14

### Added
- Open a whole publicly shared Google Drive folder from a cloud link (`?open=<folder link>` or the Cloud link dialog): the supported files directly inside are downloaded and opened one by one like several files opened from the app. Documents, subfolders and unsupported files are skipped and listed in a short summary; a confirmation appears above 100 MB in total (limits: 40 files, 2 GB).

## [1.40.2] - 2026-12-14

### Fixed
- The old `bimscope_lang` value is no longer copied on the BIMScope → Kubiro storage migration (it was not an explicit choice).
- End-to-end test of the cloud link dialog follows the `&lang=` part of the link; new test for `?lang=` and the remembered pick.

## [1.40.1] - 2026-12-14

### Fixed
- The language choice is stored under a new key, so the value written on every visit by earlier versions no longer makes a `?lang=` link ineffective. The old key is removed on startup.

## [1.40.0] - 2026-12-14

### Added
- Language can be set by link: `?lang=hu` or `?lang=en` opens the app in that language for this visit. A language picked in the app is remembered in this browser and wins over the link; without either, the app starts in English.
- Cloud link and view link dialogs have an EN/HU choice that adds `lang` to the link they produce.

### Changed
- The app no longer picks Hungarian from the browser language. It starts in English unless a link or a stored pick says otherwise.
- The language is stored only when chosen in the app, not on every visit.

## [1.39.1] - 2026-12-14

### Security
- `?open=` links to hosts other than Google Drive, Dropbox and OneDrive ask before downloading and name the host, so a crafted link cannot make the browser fetch from arbitrary or internal servers unnoticed.

### Fixed
- Large cloud downloads no longer hold the file twice in memory (up to 3 GB peak for a 1.5 GB file).

## [1.39.0] - 2026-12-14

### Added
- Open from a cloud link: `?open=<link>` downloads a publicly shared file (Google Drive with an API key, Dropbox, OneDrive, or any CORS-enabled URL) into the browser and opens it like a local file, with a progress bar, clear errors and a confirmation above 100 MB. A cloud button in the header opens a dialog to open such a link or to build the Kubiro link to send. The file is never uploaded anywhere.

## [1.38.4] - 2026-12-13

### Fixed
- Measurements belong to the files whose elements were actually picked, not to every file whose bounding box contains the points. Where discipline models overlap (architecture, structure, MEP of the same building), removing or hiding one file no longer takes the other files' measurements with it. Point clouds and other picks without an element still use the bounding-box rule.

## [1.38.3] - 2026-12-13

### Fixed
- Measurements belong to the files they were made on: they leave with those files (also when another file overlaps them) and are hidden while those files are hidden.
- Switching between Orbit and WASD Walk: dragging turns the view by the same angle per pixel in both modes, and returning to Orbit keeps the previous rotation-centre distance instead of pulling the pivot close to the camera.

## [1.38.2] - 2026-12-13

### Fixed
- The grid is hidden while the camera flies (zoom to an object, jump to distant objects, saved views, fly-through, view presets) and redrawn when the view arrives, so it no longer streams past underneath.

## [1.38.1] - 2026-12-13

### Fixed
- View links stay short: at most 200 individually hidden elements travel in a link (about 7,000 characters). With more, the link is copied without them and a message points to saved views or BCF issues, which keep every hidden element.

## [1.38.0] - 2026-12-13

### Added
- Individually hidden elements are now saved in saved views, in view links (IFC by GlobalId, other formats by position in the file list, so no file names) and in BCF issues (as visibility exceptions; BCF files from other tools that hide components are shown the same way).

### Changed
- Dragging, scrolling or touching the 3D view, or pressing a key outside the side panel, stops the fly-through.

## [1.37.0] - 2026-12-13

### Added
- Tree tab: IFC files show Project > Site > Building above the levels (group eyes hide or show all their levels), and every element row has its own eye to hide just that element ("Show all" brings everything back).

## [1.36.1] - 2026-12-13

### Fixed
- Box selection works in the exploded view (it uses the lifted level positions).
- The box-selection bar no longer scans every element of every model on each render (large models stay responsive).
- Tree: levels without a storey elevation are ordered by their lowest point on the vertical axis (was a horizontal one).

## [1.36.0] - 2026-12-13

### Added
- Fly-through: in the Views tab, play / previous / next fly the camera through the saved viewpoints or the BCF issues that have a viewpoint, with an adjustable pause per stop. Works for every format.

## [1.35.1] - 2026-12-13

### Fixed
- Tree panel: expanded rows stay open when you switch sidebar tabs, and levels are sorted bottom-up by storey elevation (falling back to the lowest element height), not by name.

## [1.35.0] - 2026-12-13

### Added
- Box selection: Shift + drag in the select tool draws a rectangle. Left-to-right selects what lies fully inside, right-to-left everything the rectangle touches; Ctrl adds to the selection. A bar offers Hide, Isolate, hide/keep only the selected elements' layers, Clear and Show all. Works for every format.

## [1.34.1] - 2026-12-13

### Fixed
- Exploded view: selecting an element no longer rewrites every instance of every model (it only moves the selection outline), so clicking stays fast on large models.

## [1.34.0] - 2026-12-13

### Added
- Tree tab: file > level (storey, top-level group or layer, depending on the format) > category > element. Clicking an element selects it and flies to it; the eye buttons hide files, levels and categories. Large categories load 300 rows at a time.

## [1.33.0] - 2026-12-13

### Added
- Exploded view: in the Layers tab a slider pulls the levels apart vertically (levels = storeys, or the top-level groups of other formats, ordered by height). Picking, layers and sections keep working; edges are hidden while exploded; measurements and clash markers are not moved.

## [1.32.1] - 2026-12-13

### Fixed
- Quantity CSV opens cleanly in Excel: `;` separator and decimal comma when the app is in Hungarian (`,` and `.` in English), CRLF line ends, and text from model files that starts with `=`, `+`, `-` or `@` can no longer run as a spreadsheet formula. Faster area calculation on large models.

## [1.32.0] - 2026-12-13

### Added
- Quantity export: a header button writes a CSV with one row per element (file, category, level, name, GlobalId, length/width/height from the bounding box, surface area and volume from the mesh, plus any quantities stored in the file's property sets). Works for every format; grouping and pivots stay out of the free version.

## [1.31.0] - 2026-12-13

- **New Kubiro logo.** "K" monogram folded from three planes with an orange section cut. Updated favicon, PWA icons (incl. maskable), Apple touch icon, desktop app icon and the header (logo next to the app name). Wordmarks for documents and email: `docs/brand/kubiro-wordmark-{dark,light}.svg`.

## [1.30.4] - 2026-12-13

- **Support link on by default.** Help > About shows "Support Kubiro" linking to Ko-fi without any build setting; `VITE_SUPPORT_URL` still overrides it.

## [1.30.3] - 2026-12-13

- **Ko-fi link.** Added `ko_fi` to `.github/FUNDING.yml` and a Ko-fi link next to the Sponsors link in the README (EN/HU).

## [1.30.2] - 2026-12-13

- **GitHub Sponsors.** Added `.github/FUNDING.yml` and a sponsor link in the README (EN/HU).

## [1.30.1] - 2026-12-13

### Fixed
- Measure tab: area entries show "4 points · Perimeter …" from the translations (was a hard-coded "pts" and a diameter sign).

## [1.30.0] - 2026-12-13

### Added
- Angle measurement (three clicks: point, vertex, point) and area measurement (polygon corners; close by clicking the first point, double-click or Enter) in the Measure tool, shown in 3D, in the labels and in the Measure tab. Works for every format; areas follow the unit setting.

## [1.29.0] - 2026-12-13

### Added
- Orthographic (parallel) projection: a header button switches between perspective and parallel projection. Selection, measuring, sections, zoom, fit, views, BCF and links work as before in both; walk mode always uses perspective.

## [1.28.2] - 2026-12-13

- **Share view without file names.** "Include file names" is off by default when copying a view link, so client or project names stay out of the link. The link still restores the camera, sections and visibility; the receiver loads the same files in the same order.

## [1.28.1] - 2026-12-13

### Fixed
- IFC map conversion in millimetre (or feet) projects: Eastings / Northings / height are read in the map unit (the CRS MapUnit, or the project length unit when it is not given) and Scale is applied between project and map units, so the georeference and the E/N/H readout are in metres for every file (a mm file showed values 1000 times too large).
- Test file: resolved a merge leftover in the end-to-end tests from the previous commit.

## [1.28.0] - 2026-12-13

### Added
- Shareable view link: Views tab > "Copy link to this view". The link (#v=...) carries the camera, section planes/box, X-ray and layer/level/file visibility. Files are never uploaded: whoever opens the link loads the same files and the view applies automatically. Opening the link before loading files shows which files to open.

## [1.27.0] - 2026-12-13

### Added
- Coordinate readout: a pin button in the header shows the X / Y / Z of the surface point under the cursor, in file coordinates (the viewer's re-centring is removed). Works for every format; off by default.
- IFC4 georeference: when a file carries an IfcMapConversion, the Files tab shows the coordinate system, eastings, northings, height and rotation, and the readout adds the projected E / N / H.

## [1.26.2] - 2026-12-13

- **Section box and plane labels follow the unit setting.** The sliders show values in the chosen unit (m, cm, mm, ft or in) instead of always metres.

## [1.26.1] - 2026-12-13

### Fixed
- "Edges only" display mode: the edges were near-black and almost invisible on the dark background; with no surfaces behind them they now take the background's contrast colour (light on dark, dark on light).

## [1.26.0] - 2026-12-13

### Added
- Section box: in the Section bar a new "Box" button clips the model with six faces. Drag the blue handles in the 3D view or use the range sliders per axis. It works with the existing section planes, for every format, and is saved with views.

## [1.25.0] - 2026-12-13

### Added
- Search tab: find elements by name, category, level, GlobalId or any property value (e.g. `wall`, `fire=REI60`, `type=door level=2`). Works for every format. Hits are highlighted in yellow and listed; clicking one selects it and zooms to it. "Show only the results" isolates them.

### Changed
- The sidebar tabs wrap to a second row instead of scrolling out of sight.

## [1.24.0] - 2026-12-13

- **Display modes.** A header button cycles shaded, wireframe and edges-only. Edges-only hides the model surfaces and keeps the edges visible (EN/HU).

## [1.23.0] - 2026-12-13

- **Save the view as PNG.** A camera button in the header saves the current 3D view at full canvas resolution. Browser printing (Ctrl+P) also works on the view.

## [1.22.7] - 2026-12-13

### Changed
- Files: the pages of one multi-page PDF are shown as a single collapsible entry (page count, how many are visible) with one eye (show/hide all pages) and one bin (remove the whole PDF). Pages are listed inside when expanded.
- Files: new "Remove all files" button (asks to click again to confirm).
- A PDF with more pages than the drawing limit (20) now says so ("first 20 of N pages opened as drawings, use Open as document to read it all") instead of silently dropping the rest.

### Fixed
- The format shown for a PDF page in the Files tab is "PDF" (it showed the page number).

## [1.22.6] - 2026-12-13

### Changed
- The ground grid is now infinite and adaptive: it follows the camera, shows lines in 10x steps (0.1 m ... 1 km) that fade in and out with the zoom level, and melts away toward the horizon instead of ending as a square.

## [1.22.5] - 2026-12-13

### Changed
- **Files: Ctrl+click on the eye shows only that file.** A plain click still shows or hides the file. Ctrl+click (Cmd on Mac) on a visible file hides all others; the same again restores everything. The button has a tooltip explaining both (EN/HU).

## [1.22.4] - 2026-12-13

### Added
- STEP assemblies: the product tree is read. Parts become categories (named after the direct parent assembly), top-level assemblies become levels, and the Properties panel shows the assembly path.

### Fixed
- Orbit zoom no longer gets stuck close to a model: on every wheel step the orbit target moves to the surface under the cursor, so zooming in does not jitter and zooming out is not slow. Works for every format.
- Panning over empty background no longer crawls: the target keeps a sensible depth (last hit surface / model size) when nothing is under the pointer.

## [1.22.3] - 2026-12-13

### Added
- Optional "Support Kubiro" link in Help > About. It appears only when the build sets `VITE_SUPPORT_URL` to an https address (see `.env.example`); by default nothing is shown.

## [1.22.2] - 2026-12-13

### Changed
- LAS/LAZ: length units declared in the file (feet, US survey feet) are read and converted to metres; the notice says so.
- The Files tab counts point clouds in "points", not "elems".
- Notices that are not errors (thinned-out point cloud, unit conversion, drawing remarks) show in a blue info box instead of the red error box.
- README (EN/HU): new Supported formats table, refreshed feature list and a Demo section with a placeholder for screenshots.

## [1.22.1] - 2026-12-13

### Fixed
- Point clouds over 6 million points were thinned twice (a 10.6 M point LAZ showed 2.7 M points instead of 5.3 M).
- Opening a large LAS/LAZ no longer freezes the page while decoding (it yields regularly), and LAZ points are read without a copy per point.

## [1.22.0] - 2026-12-13

### Added
- Point clouds: LAS, LAZ (laz-perf, Apache-2.0, WebAssembly loaded only for .laz), XYZ/PTS text, PCD and PLY without faces. Files over 6 million points are thinned out evenly while reading (the Files tab shows shown/total). While the camera moves only part of the points is drawn.
- Point size slider and colour mode (RGB, intensity, elevation, classification) per cloud; LAS classes become layers in the Layers panel.
- Clicking or measuring snaps to the nearest point; the properties panel shows the point's file coordinates, intensity, class and colour. Section planes, layers, zoom extents and BCF work as for other formats.

## [1.21.1] - 2026-12-13

### Fixed
- VRML: a Background node no longer wraps the model in a large sky sphere that hid it.
- SVG: overlapping shapes keep their paint order instead of flickering into each other, and 1 SVG unit is always read as 1 mm (small drawings were shown 1000 times too big).

## [1.21.0] - 2026-12-13

### Added
- More open formats, all through the shared mesh pipeline (selection, properties, layers, measuring, sections, BCF): PLY (with vertex colours), 3DS, VRML/WRL and SVG (2D drawing laid flat, 1 unit = 1 mm). The parsers are loaded only when such a file is opened.
- A PLY with no faces (a point cloud) gets a clear "point clouds are not supported yet" message.

## [1.20.0] - 2026-12-13

### Added
- Revit files (.rvt, **beta**): decoded locally with rvt-rs (Apache-2.0, WebAssembly in a worker, loaded only when you open an .rvt file) and loaded through the IFC pipeline, so selection, properties, layers by category, measuring and BCF work as for IFC. Revit 2023–2025 geometry is supported where it can be decoded; the model is labelled "RVT beta" in the Files tab.
- If a Revit file has no decodable geometry or is not a readable Revit file, a clear message explains it and recommends exporting IFC from Revit.

## [1.19.1] - 2026-12-13

### Fixed
- BCF coordinates are now the model's own coordinates: the shift the viewer applies to bring a model near the origin is removed on export and added back when jumping to a viewpoint, so issues line up with other BCF tools.
- BCF 3.0 export: topics use the TopicType/TopicStatus attributes, the camera has the required AspectRatio, and the file includes extensions.xml.
- XML reader no longer re-copies the whole file on every tag (large BCF files import faster).

## [1.19.0] - 2026-12-13

### Added
- BCF issues (free, every format): the new Issues tab creates an issue from the current view (camera, section planes, the selected object by IFC GlobalId or by a stable file|id for DWG/DXF/STEP/PDF/mesh files, plus a snapshot) with title, description, status, priority and comments. Clicking an issue flies back to its view, restores the section planes and re-selects the object.
- BCF export and import as .bcfzip, BCF 2.1 or 3.0 (import reads 2.x and 3.0). Issues are kept in this browser.

## [1.18.4] - 2026-12-12

- **Compass clears the reopen button.** With the sidebar folded, the view compass moves below the "Files" button in the top-left corner.

## [1.18.3] - 2026-12-12

### Changed
- In a window narrower than 1000 px, opening the document panel folds the sidebar away so the 3D area keeps room.

## [1.18.2] - 2026-12-12

### Fixed
- The bottom toolbar stays inside the 3D area (it scrolls sideways when the area is narrow) and no longer slides under the sidebar or the document panel; the document panel leaves the 3D area at least ~460 px.

## [1.18.1] - 2026-12-12

- **Document panel: links and toolbar.** External links in a PDF open in a new tab. The bottom toolbar fits the viewport width and no longer runs under an open document panel.

## [1.18.0] - 2026-12-12

### Added
- Document panel on the right (header button "Docs"): text PDFs such as specifications open in pdf.js' normal page view with paging, zoom, text search and selectable text, in tabs, next to the model. The viewport shrinks to make room (resizable, remembered). A PDF is opened as a document automatically when it is mostly text; "Open as drawing" / "Open as document" override this. Documents are kept with the tab's session.
- PDF calibration shows the last measurement and takes the real length in the selected unit (m, cm, mm, ft, in).

### Fixed
- Measuring in 3D: the vertex snap radius is 12 screen pixels (it was at least 12 cm in the world, which grabbed corner points of small parts); hold Alt to switch snapping off temporarily.
- STEP/IGES/BREP and SKP files show their real size in the Files tab (was 0 KB).
- Deep zoom and right-drag pan no longer crawl: the orbit target stays inside the depth range of the content under the pointer. Flat drawings get a much nearer near plane and minimum distance.
- The view compass could stay at a slightly stale, tilted state at rest (throttled update); it now always catches up. "Top" views are exactly vertical.
- Opening a PDF drawing frames it (top view, north up) instead of keeping the previous orbit target.
- The rotation lock is released when the view leaves the axis-aligned view it was set in; rotating into a top view by hand no longer locks again.
- A start-up sample load that the user's own file replaced no longer leaves a loading screen over the UI.

## [1.17.0] - 2026-12-12

### Added
- Four view compass styles (clean axes, clickable view cube with face/edge/corner views, north arrow, cube + axes); switch with the small button under the compass, remembered.
- Rotation lock (padlock at the end of the view buttons), shown only in axis-aligned views such as Top/Front/Right; pan and zoom keep working.
- Esc in the measure tool cancels a pending measurement and returns to Select.

### Fixed
- Changing a PDF's drawing scale no longer leaves the old drawing behind under the new one.
- PDF pages with a /Rotate entry (e.g. upside-down sprinkler sheets) are shown the way a PDF viewer shows them.
- "Top" keeps the current heading and only snaps it to the nearest 90 degrees instead of flipping the drawing back to north-up.
- Orbit zoom no longer stalls at the minimum distance (the camera dollies through), and the minimum distance / near plane are smaller so drawing details can be inspected.
- Measuring on large drawings: the pick/snap radius follows the depth of the drawing itself, so lines and end points are found again after heavy zooming.
- Removing a model also removes the measurements that were made on it (all of them when the last model goes).
- Empty-state and error texts list all supported formats (DWG/DXF, STEP/IGES/BREP, PDF, SKP, ...).

## [1.16.2] - 2026-12-12

### Changed
- After placing a measurement the tool switches back to Select (press M for the next one).

### Fixed
- Right-drag pan no longer crawls when zoomed in: the orbit target slides to the depth of the object under the cursor, so a drag moves it 1:1 with the pointer.

## [1.16.1] - 2026-12-12

### Fixed
- A file opened by the user while the start-up sample project was still loading was overwritten by the sample a moment later (seen on cold starts). A user load now cancels the pending start-up load.
- PDF: the parsed document is released after reading, scanned pages use smaller images and fewer pages on phones, pdfjs-dist and occt-import-js versions are pinned exactly.
- End-to-end tests aim at drawing lines relative to the canvas instead of fixed screen pixels.

## [1.16.0] - 2026-12-12

### Added
- PDF import (PDF.js, Apache-2.0, runs locally, loaded on first use). Vector PDFs (e.g. exported from CAD) become drawings like DWG: lines are snappable and measurable, strokes are selectable with a properties card, text stays text, and PDF layers (optional content) appear in the Layers panel. Multi-page PDFs open one model per page (first page visible, up to 20 pages).
- Scanned PDFs (a page that is an image with almost no vectors) are shown as the picture inside a border line.
- Drawing scale for PDF pages (Files tab): the scale is assumed 1:50 until set; type the printed scale or calibrate from the latest measurement and a known real length. Changing the scale rebuilds the page and clears measurements.

### Fixed
- Very small drawings (under 500 points) are no longer split into "distant object" groups.

## [1.15.1] - 2026-12-12

- **Properties card label translated.** The "Model" / "Modell" label on the element card now comes from the EN/HU dictionary.

## [1.15.0] - 2026-12-12

### Added
- Metric / imperial switch next to the language switch (metres, cm, mm or feet-inches and decimal inches), remembered locally.
- Measuring hints: with a first point set, the foot of the perpendicular on the hovered drawing line or face is offered as a snap and named in the status bar ("Perpendicular 90°", or "Shortest distance between parallel faces" when both faces are parallel). It snaps only when the cursor is already within a few pixels, so the cursor does not jump around.
- Links in the properties card: the type/layer, storey and model entries open the matching entry of the left sidebar (Layers or Files tab) and flash it.

### Changed
- Clicking a measurement label bubble opens the Measure tab and flashes its row, like the line already did.
- Clicking a measurement row in the Measure tab first slides the view so the measurement is centred (no zoom, no rotation); a second click, when it is already centred, zooms in. A measurement behind or too close to the camera is reached by moving the camera back along the view direction, never by turning it.
- Measurement labels follow the camera on every frame with sub-pixel positions, so they no longer jump while panning or orbiting.

## [1.14.0] - 2026-12-12

### Added
- STEP (.step/.stp), IGES (.iges/.igs) and BREP (.brep) import with Open CASCADE (occt-import-js, LGPL-2.1, WebAssembly, loaded only when such a file is opened and cached after first use). Solids go through the common model: selection, properties, layers, sections, measuring. Licence texts are in LICENSES/, see NOTICE.

## [1.13.1] - 2026-12-12

### Added
- End-to-end checks of the every-format rule: select, properties, layers and measuring for GLB, OBJ, STL, DAE and 3MF fixtures (own-generated), and snapping on DXF lines.

## [1.13.0] - 2026-12-12

### Added
- 2D drawings (DWG/DXF) are now selectable like any other model: click a line, polyline, circle, block or text to select it. The entity is highlighted and the properties panel shows type, layer, handle, colour, linetype, lineweight, length, area, radius, text content, block name and block attributes, position.
- ARCHITECTURE.md: the rule that selection, properties, layers, measuring, clusters and navigation work the same for every format, and a checklist for adding a format. An e2e test checks selection for GLB and DXF fixtures.

## [1.12.1] - 2026-12-12

### Changed
- Clicking a measurement in the Measure tab flies to it keeping the current view direction (a top view stays a top view) and flashes its label in the viewport.

### Fixed
- MTEXT alignment codes ending in a slash ("\A1/", "\A12/") no longer show up in drawing text.

## [1.12.0] - 2026-12-12

### Added
- Axis compass (top left): shows how the world axes X, Y (north) and Z (up) point on screen, so the camera rotation is always visible.
- Far-away clusters of a drawing now work as switchable "sheets": clicking a red marker (or an entry in the Models tab) makes that cluster the active one, the grid and framing follow it and the rest is hidden; the main drawing then shows as a marker and as a "Main drawing" entry to come back.
- Measurement label size setting (4 sizes, Measure tab), remembered locally and dropped after 30 days without use.
- Clicking a measurement line in the viewport opens the Measure tab and flashes that entry.

### Changed
- Measurement labels are larger by default.
- Jumping to a far-away cluster keeps the current view direction (a top view stays a top view).

## [1.11.0] - 2026-12-12

### Added
- Measuring and clicking now work on 2D drawing lines (DWG/DXF): the pointer snaps to line endpoints, midpoints, or the line itself, so distances can be measured directly on a drawing without any 3D geometry.

### Changed
- Initial framing of drawings with several clusters is refined on the densest part only, so the main drawing fills the view instead of appearing small.
- The "Top" view keeps the current target and distance instead of jumping to the scene centre.
- Minimum orbit zoom distance is capped (0.3 units), so you can always zoom in close, also on very large drawings.
- MTEXT cleaning removes more formatting codes (alignment, paragraph, colour, height) including ones whose backslash was lost ("qc;", "xqc;", "t0;", "\A1;").

## [1.10.2] - 2026-12-12

### Docs
- Roadmap: basic BCF export / import (clashes and viewpoints, file-based) planned as an open-source feature.

## [1.10.1] - 2026-12-12

### Fixed
- The main body of a drawing is now found by density (coarse 3D grid, largest group of points) instead of percentiles. A drawing with a sizeable far-away cluster (more than 0.5% of the points, e.g. a second sheet or a moved part) is framed on its densest part and the far groups are marked, where the percentile cut found nothing and the view stayed 686 km wide. Neighbouring buildings of one plan stay together.

### Added
- "Copy diagnostics" button for every CAD drawing (Models tab): copies counts, extents, percentiles, a 16x16 density grid, cluster list and header values as JSON for bug reports. No text content; layer names only if the checkbox is ticked.

## [1.10.0] - 2026-12-12

### Changed
- Far-away objects in a CAD drawing are no longer dropped. They stay in the model; the view is still framed on the main drawing, and every distant group is marked in red: a ring on the objects when they are on screen, an arrow with the distance at the screen edge when they are not (always visible, any zoom). Clicking a marker, or an entry in the new "Distant objects" box of the Models tab, jumps to the group.
- The loading notice now says how many distant groups were found instead of "ignored".

## [1.9.3] - 2026-12-12

### Fixed
- Drawings with stray far-away objects (a real DWG measured 686 km across) no longer shrink to an invisible speck: the view is framed on the main body of the drawing (0.5-99.5 percentile box with a generous margin), stray segments and texts far outside it are left out, and a loading notice says how much was ignored.
- The unit guess for drawings without $INSUNITS uses the main body's size, not the stray ones.

## [1.9.2] - 2026-12-12

- **Storage panel shows what clearing removes.** Browser storage is split into the offline app cache (kept, needed for offline use) and your saved models and data (what "clear stored data" removes).

## [1.9.1] - 2026-12-12

### Fixed
- CAD drawings whose entities carry a true-colour value of 0 (the "not set" default, read as black) were drawn black on the dark viewport and looked empty. Zero is now ignored, and any black or very dark CAD colour is shown light grey so it stays visible.

### Changed
- A flat 2D drawing is framed from above (top view) when it is loaded, instead of the isometric view.
- An unusual drawing size (over 5 km or under 5 cm after unit conversion) is reported in the loading notice with the unit code, to help spot wrong units or stray far-away objects.

## [1.9.0] - 2026-12-12

### Fixed
- DWG/DXF drawings no longer show an empty viewport. A SOLID / 3DFACE corner without a Z value produced NaN coordinates, which made the model's bounding box invalid and the camera framed nothing (not even the grid). Missing Z now counts as 0, and any non-finite or absurd coordinate is dropped and reported ("invalid SOLID ×n") instead of breaking the view.

### Added
- CAD text: TEXT, MTEXT (paragraphs, formatting codes stripped, attachment point, rotation) and block attributes (ATTRIB) are drawn as true-size text in the drawing plane, per layer.
- POINT (small cross), HATCH (boundary outlines: lines, arcs, ellipses, polylines) and DIMENSION (drawn from its dimension block) are now shown.
- ATTDEF, ATTRIB and VIEWPORT no longer appear in the "not shown" warning.
- Self-generated annotated.dxf test fixture and an end-to-end test.

## [1.8.3] - 2026-12-11

- **Updates reach the first reload.** Page loads are fetched from the network before the precached copy, and an open tab that can no longer load a lazy chunk after an update saves the session and reloads once.

## [1.8.2] - 2026-12-11

- **Fresh builds on reload.** The service worker takes over at once, old caches are cleared, and page loads use the network first, so Ctrl+F5 and Ctrl+R show the newest version. The last copy is still kept for offline use.

## [1.8.1] - 2026-12-11

### Changed
- Closing a tab no longer loses its work: a closed tab's session (models, view) is kept for 30 days. A new, empty tab automatically takes over the most recently closed session; tabs that are open at the same time stay separate.
- Saved viewpoints are shared by all tabs and are never deleted together with a session.
- The Storage panel lists closed sessions (date, models, size) with Restore and Delete; "Delete stored data" still removes everything at once.

### Fixed
- A reloading tab waits up to 2 s for its own session lock instead of immediately starting an empty session.
- A duplicated tab starts with a copy of the original tab's models.

## [1.8.0] - 2026-12-11

### Added
- Every browser tab is now its own session: saved models and viewpoints are stored per tab (session id in sessionStorage, so it survives reload and Ctrl+F5, but a new tab starts fresh). Two tabs no longer overwrite each other. Settings such as language, edges and colours stay shared.
- The tab's view comes back after a reload: camera, Orbit/Walk mode and speed, section planes, hidden layers/storeys/models, colouring, selection, open tab and panels. It is saved debounced; no zoom-to-extents runs when a saved camera exists.
- Automatic cleanup of abandoned sessions: live tabs hold a Web Lock, and sessions without a lock (and not touched for a minute) are deleted at start and every two minutes.
- "Storage" section in the Models tab: browser storage used (navigator.storage.estimate), this tab's saved models, other/closed tabs, and a "Delete stored data" button.
- Data saved before this version is moved once into the session of the first tab that opens.
- Unit and end-to-end tests (two tabs, cleanup, legacy claim, view state, storage panel).

## [1.7.2] - 2026-12-11

- **Touch devices: no edges on huge single meshes.** On touch screens, meshes above 200k triangles are skipped for edges so the UI stays responsive. Desktop behaviour is unchanged.

## [1.7.1] - 2026-12-11

### Fixed
- Edges no longer switch themselves off (and stay off, persisted) when a large model set is loaded or restored after a reload. The old auto-disable for models above 2500 elements / 220k triangles is removed; the edge build is already time-sliced and capped.
- Added an end-to-end test that reloads with a large restored model and expects Edges to stay on.

## [1.7.0] - 2026-12-11

- **Measurement lines adapt to what is behind them.** The measurement overlay is drawn in its own pass that looks at the finished picture: where the inverse colour contrasts well it is used, over mid-grey (where the inverse would vanish) the line switches to black or white, and every line gets a thin outline in the opposite tone. Crosses use the same rule. The extra pass only runs while a measurement or a pending first point exists.
- **First measurement point.** After the first click the big yellow dot is replaced by the same small cross as a finished measurement, and the "0.000 m" label no longer shows while the cursor is still on that point.
- **Fix: glTF/OBJ meshes without normals rendered black.** Normals are now computed after the index is set, so such models show their material colour.

## [1.6.6] - 2026-12-11

- **Edges start on after a reload (tests).** Unit tests cover the Edges default, the new key, and that the migration no longer turns Edges off.
- **Edges start on after a reload.** The Edges setting is stored under a new key, and old saved values from the BIMScope era are removed instead of copied, so a previous "off" no longer hides edges.

## [1.6.5] - 2026-12-11

- **Measurement line colour.** The inverse measurement line is no longer dimmed by tone mapping, so it stays pure white-inverse on dark backgrounds.

## [1.6.4] - 2026-12-11

- **Measurement lines use inverse colour.** Each pixel of the measurement line and its end crosses shows the inverse of what is behind it, so the line stays visible over any model colour.

## [1.6.3] - 2026-12-11

- **Roadmap wording.** The public roadmap names the optional paid tier "Kubiro Cloud edition".

## [1.6.2] - 2026-12-11

- **Clash run stays responsive.** The clash job now yields by elapsed time (about every 25 ms) in the pair loop and the triangle checks, so Cancel and the progress percentage update right away even on large models.

## [1.6.1] - 2026-12-11

- **Clash detection is fast on big models.** The all-pairs loop is replaced by a sweep-and-prune broad phase, so only elements whose boxes actually overlap are looked at (50,000 elements finish in well under a second before the narrow phase instead of tens of seconds). Group rules run on numeric group indices and a precompiled matrix.
- **No more frozen UI while checking.** The run works in short time slices, shows its progress on the button and can be **cancelled**. Results are capped at 5,000 clashes; a notice appears when the cap is reached.

## [1.6.0] - 2026-12-11

- **Group-based clash detection.** The Clash tab has a new **Groups** mode next to the classic A vs B. Sort models or layers into named groups (e.g. "Building 1", "MEP", "Sprinkler"); nothing is tested inside a group, while layers in no group are tested freely against each other and every group. A matrix switches each pair of groups on or off. **Models 1-to-1** is a quick mode (one group per loaded model). The rules can be saved to and loaded from a JSON file and are remembered in the browser. Results show the group names in the list and in the CSV export (new columns Group A / Group B).

## [1.5.2] - 2026-12-11

- **Stronger end-to-end tests.** The Edges test now checks the on/off state, and the section test enables a plane, pushes it to its extreme and checks that the clipped model can no longer be picked. The Edges and Section buttons expose `aria-pressed`.

## [1.5.1] - 2026-12-11

- **Comment fix.** Corrected two code comments that named the old and new app names in the wrong order.

## [1.5.0] - 2026-12-11

- **Renamed: BIMScope Viewer → Kubiro.** New name in the UI (EN/HU), page title, PWA manifest, About/NOTICE, README, desktop installers (`Kubiro-*`) and the app id (`com.kubiro.viewer`). The old name "BIMScope" stays reserved in the NOTICE.
- **Your data moves with you.** Settings stored under the old name (`bimscope_*` in localStorage) and the saved models / viewpoints database are copied to the new names automatically on first start; nothing is lost.
- The web build's base path comes from the repository name, so it keeps working after the GitHub repository is renamed. After the rename the web app lives at the new Pages address; the installed PWA may need to be installed again.

## [1.4.3] - 2026-12-11

- **Sidebar resize: touch-safe and saved on release.** Dragging the sidebar edge works with touch and no longer gets stuck on pointer cancel; the width is saved once when you let go.
- **Accessibility.** The Properties panel close button has a label and tooltip (EN/HU); the dock toggle reports its expanded state.
- **Cleanup.** Removed an unused translation key and made the DXF layers e2e test wait for the layers to appear.

## [1.4.2] - 2026-12-11

- **Testable core logic.** Section clipping planes, the edge build budget (largest first, cap), the colour decision (neutral colours, manual colour, Override all) and the measurement label declutter moved into pure functions with unit tests. Behaviour is unchanged.

## [1.4.1] - 2026-12-11

- **Copyright line includes the GitHub profile.** Now reads "Copyright (C) 2026 Peter Kubis (github.com/niricaco)" in NOTICE, README, About panel and build metadata.

## [1.4.0] - 2026-12-11

- **Resizable sidebar.** Drag the right edge of the sidebar to widen it (double-click resets); the width is remembered.
- **Separate Properties panel.** The selected element's properties now appear in their own collapsible panel on the right of the 3D view instead of a sidebar tab, so the selection and the Layers tab (visibility, recolouring) are visible at the same time. The old "Element" tab is removed.

## [1.3.1] - 2026-12-11

- **Measurement lines are easier to see.** Measurement lines and endpoint crosses are drawn with a dark outline and a bright core, always on top, so they stand out on any background.

## [1.3.0] - 2026-12-11

- **Automated tests.** Vitest unit tests (`npm test`) cover colour/category logic, viewpoint JSON validation, unit formatting, i18n key parity, glTF material colours and version/licence consistency. Playwright end-to-end tests (`npm run test:e2e`) cover opening GLB and DXF files, the sample project, edges, measuring, sections and select + Esc. Fixtures are self-generated.
- **CI.** Unit tests run before every deploy; the e2e tests run in a separate workflow (headless Chromium).

## [1.2.0] - 2026-12-11

- **Measurement labels declutter (CAD-style).** Labels of measurements shorter than 30 px on screen are hidden, overlapping labels keep only the one nearer to the camera, and the ΔX/ΔY/ΔZ line shows only while hovering a measurement. The line and end crosses always stay.
- **"Show labels" switch** in the Measurements panel (remembered); hovering a measurement shows its label even when labels are off.

## [1.1.1] - 2026-12-11

- **Edges appear progressively.** On huge models the first edge blocks are shown as soon as they are built instead of only at the very end, so edges visibly start right after loading.
- **Edges: lower angle threshold (26° → 18°)** so more shallow edges are detected.
- **Measure hover marker is now small and fixed-size.** The big sphere is replaced by a ~22 px screen-space marker: a cyan square for point snaps and a white ring with a cross for surfaces.

## [1.1.0] - 2026-12-11

- **Build version on screen.** The header and the Help/About panel show the app version, short commit hash and build date (for example `v1.0.0 · 65ee6b1 · 2026-12-11 20:44`), so it is visible which build is running.
- **Measurement markers: smaller CAD-style crosses.** The endpoint spheres are replaced by thin yellow crosses with a fixed on-screen size, always drawn on top.
- **Edges on by default for everyone.** The saved Edges setting uses a new storage key, so an old "off" value from earlier versions no longer hides edges on startup.
- **Mesh texture colour: 16×16 sampling.** The average colour of a textured mesh is now computed from a 16×16 downscale instead of a single pixel, so large textures give a more accurate result.
- **Edges: progress indicator.** The Edges button shows a spinner and a percentage while edges are built on large models, so the build no longer looks like it did nothing.
- **License change: MIT → AGPL-3.0-or-later.** Copyright holder: Peter Kubis. Attribution and trademark terms are in [NOTICE](./NOTICE) (AGPL section 7); the "BIMScope" name and logo are not licensed. The Controls/Help panel now shows the author, licence and source link (EN/HU).

## v1.0.0 — First open-source release

- **Multi-file IFC2X3 / IFC4 support**: local WebAssembly (`web-ifc`) parsing with shared coordinate alignment.
- **WASD + Orbit navigation**: full 3D movement (`W A S D`, `Q/E`, `Shift` boost) in Orbit and interior Walk (`V`) modes.
- **3D measurement (`M`)**: vertex-snapped point-to-point measurement with `ΔX / ΔY / ΔZ` (`m / cm / mm`).
- **Layer & storey control**: toggle and isolate IFC categories and building storeys.
- **3D clash detection**: clash and clearance checks between models and layers with CSV export.
- **Multi-format 3D mesh support**: open `.gltf`/`.glb`, `.obj`, `.stl`, `.fbx`, `.3mf`, and `.dae` models alongside IFC with inspector, section, measurement, and clash detection support.
- **Proprietary format handling**: advisory notification for proprietary files (`.nwd`, `.nwc`, `.rvt`, `.dwg`) suggesting IFC export.
- **Internationalization (i18n)**: English and Hungarian UI dictionaries with top bar language switcher (`bimscope_lang`), locale auto-detection, and dynamic `<html lang>` setting.
- **Fix: language switch now updates all panels instantly; remaining UI texts translated.**
- **Fix: mesh formats (glTF/GLB, OBJ, STL, FBX, 3MF, DAE) now support selection, measurement, section planes, opacity, and removal via BatchedMesh conversion; added auto mm scaling and external glTF resolution warning.**
- **Fix: Zoom Extents (double middle-click, two-finger double-tap, Fit button, 'F' key) now preserves current view direction, orientation, projection, and navigation mode while tightly framing visible elements.**
- **Cross-platform distribution**: offline PWA + Windows (`.exe` Setup & Portable), macOS (`.dmg` arm64 & x64) and Linux (`.AppImage` & `.deb`) packages.
- **Fix: Zoom Extents is now a safe no-op when nothing is visible (all models/layers hidden) and never produces a non-finite camera position.**
- **Colour by IFC category**: toolbar toggle and Layers panel option giving each IFC class a distinct default colour (elements with their own file colour keep it unless "Override all" is on); per-layer colour picker, "Reset colours", remembered per model file name in `localStorage`. Works with BatchedMesh instance colours, transparency, X-Ray, isolation and clash highlighting.
- **Layers panel**: Ctrl/Cmd+click on the isolate button adds a layer to the visible set.
- **Fix: colour by category now overrides file colours by default ("Override all" on); mesh files without material colour count as uncoloured; Ctrl/Cmd+click on isolate acts as plain isolate when nothing is isolated; layer colour picker is throttled per frame and saved on commit; saved colours are stored per file for its own types and cleared when all models are removed.**
- **Fix: toggling per-model tint/opacity no longer re-applies the last camera command (camera jumped to fit-all). Colour by IFC category is now on by default with "Override all" off: elements with their own file colour keep it, uncoloured ones get distinct per-class colours. The per-model tint button is relabelled "Single colour" / "Egy szín".**
- **Fix: a manually chosen layer colour now always wins over the colours stored in the file; "Reset colours" restores them.**
- **Selection**: Esc or Shift+click (first Esc only cancels a pending measurement or FPS lock) on the selected element deselects it (clicking empty space already did). **Colour by category** treats neutral white/grey file colours as uncoloured, so only genuinely coloured elements keep their file colour.
- **IFC4X3**: verified loading of IFC4X3 files with the current `web-ifc` (schema detection and geometry streaming); added readable layer names for common infrastructure classes (road, bridge, railway, pavement, kerb, earthworks, piles…). Supported schemas: IFC2X3, IFC4, IFC4X3.
- **Saved viewpoints**: save camera position/target, section planes and layer/storey/model visibility under a name; restore, rename, delete; stored in IndexedDB with the workspace; JSON export/import.
- **Touch & tablet polish**: on-screen walk joystick with up/down buttons, floating measure toggle (tap to measure), larger toolbar hit targets on coarse pointers, no page scroll/double-tap zoom while navigating; header fits 768 px.
- **Fix: saved viewpoints — imported JSON is validated (invalid section data skipped), database upgrade no longer blocked by an older open tab, and viewpoints saved with models that are not loaded are dimmed.**
- **Edges**: CAD-style edge lines are built in time slices (no UI freeze, up to 2.5M triangles instead of 260k, so large models get edges everywhere), are rebuilt only when geometry/visibility changes, use a darker outline colour, and the on/off state is remembered (`bimscope_show_edges`, default on).
- **Fix: edges are now near-black (#1a1a1a) and fully opaque, and surfaces use polygon offset so edges no longer z-fight or get hidden on coloured faces.**
- **Edges**: rebuilt only when model visibility/layers change (not on opacity or tint), largest elements get edges first when the triangle cap is hit (lower cap on touch devices).
- **Edges**: much higher limits (12M triangles / 24M floats on desktop), cap based on output memory too; a small notice appears when edges are limited on very large models.
- **Edges**: merged in ~4M-float blocks (lower peak memory); the Edges button keeps a fixed width while building.
- **DWG / DXF import**: `.dwg` and `.dxf` drawings open locally (LibreDWG WebAssembly in a Web Worker, GPL-3.0-or-later, see NOTICE). Lines, polylines (with arcs), arcs, circles, ellipses, splines, 3D faces and nested blocks are shown per CAD layer in the Layers panel (colours from the drawing, units from the header); text, hatches, dimensions and ACIS solids are not rendered yet.
- **SketchUp import**: `.skp` files (classic and 2021+) open locally via OpenSKP (MIT): parsed in the browser, baked to GLB in memory and loaded through the mesh pipeline (selection, sections, measurement, clash detection). Neutral white/grey material colours now count as "uncoloured" for colour-by-category.
- **DWG/DXF review fixes**: GPL-3.0 text added under `LICENSES/`, LibreDWG wrapper pinned to 0.9.11 with source links in NOTICE, third-party licences shown in the Help panel, growable Float32 buffers (4M segment cap), 2-minute worker timeout, notice about skipped objects, CAD layers keyed per file and hidden with their storey; `bun.lock` replaced by `package-lock.json`.
- Mesh import now keeps texture-average and vertex colours (GLB/SKP); CI uses `npm ci`; openskp pinned.
