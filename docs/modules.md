# Kubiro modules and scripting

Kubiro can run **modules**: ES module files loaded at run time from the Modules dialog
(*Install module from file*). A module is not part of the Kubiro build; it talks to Kubiro only through the
generic, format-agnostic API in [`src/extensions/api.ts`](../src/extensions/api.ts). That one file is licensed
under the MIT license, so a module may be written under any license.

## Writing a module

```js
export const manifest = { id: 'hello', name: 'Hello', version: '0.1.0', apiVersion: 1 };

export function activate(host) {
  const T = host.three; // the three.js Kubiro renders with
  host.commands.register({
    name: 'hello.where',
    description: 'Model point under the middle of the viewport',
    run: () => {
      const r = host.viewport.canvas().getBoundingClientRect();
      return host.viewport.pick(r.left + r.width / 2, r.top + r.height / 2);
    },
  });
  host.ui.addPanel({ id: 'main', title: 'Hello', mount: (el) => { el.textContent = 'Hi'; } });
  return () => { /* optional extra cleanup; panels, objects, keys and commands are removed automatically */ };
}
```

What the host offers (see `api.ts` for the exact types):

| Area | Calls |
|---|---|
| `viewport` | `pick` (point, face normal, element, with snapping), `project`, `ray`, `addObject`, `requestRender`, `canvas`, `setPointerInterceptor` / `release`, `onFrame`, `camera`, `focus`, `setCamera` (camera at a position looking at a target) |
| `models` | `list`, `element(id)` (type, name, level, box, properties, and `guid`: the element's own id in its file, stable for the same file; across edits only for IFC and drawings), `elements`, `geometry(id)` (the element's triangles in viewer space, a copy; `roundSides` for a round IFC part, 1.97+), `selection()` and `onSelect(cb)` (the selected element; null when cleared; 1.99+), `onChange`, `list` entries carry `lengthUnit` (metres per unit of the file) when the format states one, and `storeys` (`name`, `elevation` in metres, `viewerHeight` 1.112+) |
| `clash` | `results()` (the viewer's last clash run, elements as `modelId:id`), `truncated()`, `onChange`, `snapshot(id, { width?, height? })` (a PNG of one clash: both elements highlighted, camera on the overlap, walls in front cut away; optional, check it exists), `lastRun()` (when and with which files and tolerances the last run was started; null before the first run; optional, 1.97+), `tested(idA, idB)` (were these two elements checked against each other in that run, after its targets, groups, hidden types and storeys and visible-only; false for unknown elements and ones opened after the run; optional, 1.97+) |
| `ui` | `addPanel`, `addKeyHandler` (runs before Kubiro's own shortcuts), `notify`, `saveFile` |
| `storage` | `get` / `set` / `del`, private to the module, kept in the browser |
| `commands` | `register`, `run`, `list` |

Coordinates are viewer coordinates: metres, Y up, `(x, y, z) = (file x, file z, -file y)`.

## Safe start

A module runs with the same access as the app. If one breaks Kubiro at start-up, open Kubiro with `?safe` added to
the address (for example `https://kubiro.app/?safe`): no installed module starts, and the module can
be switched off or removed in the Modules panel.

## Scripting and AI agents

Every action should be a **command**: JSON arguments in, JSON result out. Kubiro puts them on `window.kubiro`,
so a script, the browser console, Playwright or an AI agent that drives the browser can use the app without the UI:

```js
kubiro.commands();                         // [{ name, description, params }]
await kubiro.run('kubiro.models');         // open models
await kubiro.run('kubiro.element', { id: 'model-1:42' });
await kubiro.run('kubiro.camera');
await kubiro.run('kubiro.pick', { x: 640, y: 400 });
```

### A page that serves Kubiro itself (1.99+)

A site that hosts its own copy of Kubiro and shows it in an `<iframe>` on the same address can drive it directly, with no
module and no message passing:

```js
const k = iframe.contentWindow.kubiro;                    // same site, so the page may reach it
await k.run('kubiro.open', { urls: ['https://my.site/models/part.glb'] });   // https or the same site; no question is asked for the same site
await k.run('kubiro.setVisible', { modelId: 'model-1', visible: false });   // or { type: 'IFCWALL', visible: false }
await k.run('kubiro.setVisible', { names: ['Pump 1'], visible: false });     // by name, or by place: { path: 'Machine/Pump 1' } (1.101+)
iframe.contentWindow.addEventListener('kubiro:select', (e) => {
  console.log(e.detail);                                  // { elementId, modelId, modelName, type, name, guid? } or null when cleared
});
```

`kubiro.setVisible` answers `{ ok, matched }`; its conditions (`modelId`, `type` or `layer`, `names`, `path`) can be combined, see
[embedding.md](embedding.md). Elements carry their `path` in `kubiro.elements` and in `host.models.elements()`.

Elements that the file itself keeps hidden start hidden and are left out of the lists, the clash detection and the quantities until
they are switched on, in the tree or with `kubiro.setVisible`.

Both return every element that matches (1.103+). For a very big model, read it in parts with `{ limit, offset }`: a part with
fewer than `limit` elements is the last one. Versions before 1.103 stopped at 20 000 elements unless a higher `limit` was given
and ignore `offset`: they return the first part every time, so a loop that reads in parts would never end there. Check the
version of Kubiro first, or stop when a part starts with the same element as the one before. `{ limit: Infinity }` returns
everything in every version.

Types and materials (1.104+): `host.models.element(id)` gives `typeInfo` (`{ name, properties }` of the linked type object, IFC
`IfcRelDefinesByType`) and `materials` (at most 256 names, also from layer, profile and constituent sets; an element without its own has
those of its type). `elements({ include: ['typeInfo', 'materials'] })` adds them to the list; without `include` the list is as before.
A missing field means the element has none, and the model tells why: `typeStatus` and `materialStatus` in `models.list()` are
`'read'` (the file has such data), `'none'` (searched, the file has none) or `'unsupported'` (not searched: another format, or a
file that could not be read this way). Older versions have neither field.

Material sets (1.113+): `materialDetails` has the same assignments with all their names and categories, for checks such as IDS. Each is
`{ kind, name, parts }`: `kind` is `'material'` (one material by itself), `'list'`, `'layers'`, `'profiles'` or `'constituents'`, `name` that of
the set. A part is `{ name, category, material: { name, category } }`: first those of the layer, profile or constituent itself, then those of
its material. A text the file does not give (`$`) is left out, an empty one is `''` (left out too in 1.113.0); IFC2X3 knows only the names of
materials and layer sets. A tapering profile gives two assignments, the set of its start and that of its end (1.113.1+). At most 256 assignments per
element and 256 parts each; an element without its own has those of its type. `element(id)` and `objects()` give them,
`elements({ include: ['materialDetails'] })` adds them to the list. They are shared within one answer, so treat them as read-only.
`materialDetailStatus` in `models.list()` works like `typeStatus`.

Raw property values and predefined types of IFC files (1.110+), for checks such as IDS: `value` of a property is text for display,
rounded and in the language of the user. Its `data` has what the file says: `{ kind, dataType, value, unit }`. `kind` is `'single'`,
`'list'`, `'enumerated'`, `'bounded'` (then `value` is `{ lower, upper, setPoint }`) or `'quantity'`; `dataType` is the IFC type in
capitals (`IFCLABEL`, `IFCLENGTHMEASURE`; a quantity has that of its kind); `value` is not rounded and not converted. `unit` is
the property's own unit or else that of the project: `{ type, name, factor, offset }`, SI value = `value * factor + (offset ?? 0)`.
Without `unit` the file states none, without `factor` it does not say how to convert it. `predefinedType` and `objectType` are the
element's own; those of its type object are `typeInfo.predefinedType` and `typeInfo.elementType`. Kubiro does not merge the two.
`element(id)` gives all this; `elements({ include: ['properties', 'predefinedType'] })` adds it to the list (read a big model in
parts, and treat the objects as read-only: elements share them). In `models.list()`, `propertyDataStatus` and
`predefinedTypeStatus` work like `typeStatus`, `ifcSchema` is the version the file states and `units` are the units of the project.

Attributes, classifications and part relations of IFC files (1.110+): `attributes` has the plain attributes that are filled in
(`GlobalId`, `Name`, `Description`, `ObjectType`, `LongName`, `Tag`), `classifications` the references as
`{ system, code, name, parentCodes }` (those of the type object are in `typeInfo.classifications`), and `partOf` what the element is
a direct part of: `{ relation, id, type, name }`, `relation` being `'aggregates'`, `'nests'`, `'group'`, `'container'` (in a storey or space),
`'voids'` (an opening in its wall) or `'fills'` (a door in its opening). At most 256 of each. `element(id)` gives them,
`elements({ include: ['attributes', 'classifications', 'partOf'] })` adds them to the list. `host.models.object(id)` gives any object of
the file, also one without a shape such as a storey, space, group or assembly: follow `partOf` with it to go further up, and stop at an
id you have met before, a file may lead in a circle. `host.models.objects({ types: ['IFCSPACE'], hasShape: false })` lists them, with
`include: ['properties']` also their properties. The objects of one answer share their types and properties (1.112.1+), so treat them as
read-only; a second call gives new ones. Paging with `limit` and `offset` is quick at any offset since 1.112.2, and `omit: ['typeInfo']` leaves
the type objects out. `attributeStatus`, `classificationStatus` and `partOfStatus` in `models.list()` work like
`typeStatus`.

The `elevation` of a storey is in metres since 1.111.1; before, it came in the IFC file's own length unit (3000 in a millimetre file), so
a module that also supports older versions multiplies it there by `lengthUnit ?? 1`. It is the height the file states
(`IfcBuildingStorey.Elevation`), counted from the building's own zero level. It is not a viewer height: `originOffset` is not in it, and
neither is the height at which the file places the building. It is 0 when the file states none. To compare a storey with geometry, use
`viewerHeight` (1.112+): the height (viewer Y, metres) at which the file places the storey. It is left out when the file gives no
placement for the storey, or places several storeys of the same name at different heights.

Spaces (1.111+): `await host.models.spaces()` gives the rooms of the visible models, one entry per model: `{ modelId, status, spaces,
truncated }`. `status` is `'read'`, `'none'` (the file has no spaces) or `'unsupported'` (a format without spaces, or a file that could
not be read this way); only IFC has them so far. A space is `{ id, name, number, storey, geometry, closed, missing }`: `name` is the IFC
LongName or else Name, `number` the Name, `geometry` its boundary like `models.geometry(id)` (viewer metres, Y up, with an `index`), and
`closed` tells whether that is a closed surface. Kubiro does not draw spaces and does not count them as elements. The boundaries
are read from the file again for every call, in the background for files from 2 MB, and are not kept: ask once and keep the answer. Files are
read one after the other, and calls for the same model at the same time share one read.
`spaces({ shapes: false })` gives the list at once. Limits: 20 000 spaces per model (`truncated` is then true), 50 000 triangles per
space and 3 million per model; files over 64 MB are not kept by Kubiro, so their spaces come without a boundary. `missing` says why
`geometry` is null: `'none'`, `'tooBig'` or `'fileNotKept'`. Some files give rooms no body, only a plan outline or a box around them. Then
(and also beside a body, when the file has them) a space has (1.112+) `footprint: { outlines, from }` and `height` (metres, of the box).
`outlines` are lists of corners in viewer space at the bottom of the room, each closed without repeating its first corner, the largest first;
smaller ones inside it are holes. `from` is `'curve'` for an outline the file draws, or `'box'` when there is only the box: the room itself may be smaller
then. Outlines with arcs are not read (the box is given instead). Since 1.112 a boundary whose faces look partly in and partly out counts as `closed`
when it is watertight, and its faces are handed over looking outwards (up to 20 000 triangles). Properties and part relations: `host.models.object(space.id)`.

`?open=<address>` in the address of Kubiro does the same at start. Build the app under a sub-path with
`VITE_BASE_PATH=/some/path/ npm run build`.

Module commands are named `<module id>.<verb>`. Module authors: whatever a panel button does, register it as a
command too, and keep the panel a thin layer over the commands.

## Who is signed in: `host.auth`

Kubiro has an optional "Sign in with Google" button in the header (shown only when the build has a Google client ID). It
asks for the scopes `openid email profile` only, keeps the token and profile in memory (nothing in localStorage; a reload
signs out) and gives modules the result:

```js
const u = host.auth.user();            // { sub, email, emailVerified, name, picture? } or null
const off = host.auth.onChange(() => { /* signed in or out */ });
```

Use `sub` (the stable Google account id) as the key for a person, not the e-mail. The access token is never handed to
modules. `host.auth` exists from Kubiro 1.63; check that it is there when you target older versions.

## Workspaces: `host.ui.addWorkspace`

A workspace turns the whole window into a mode of your module (like a CAD drawing workspace). All parts are optional and
exist from Kubiro 1.66 (check `host.ui.addWorkspace` before use).

```js
const ws = host.ui.addWorkspace({
  id: 'my-module.draw', title: 'Draw',
  hide: ['files', 'tree', 'dock', 'properties', 'grid'],      // parts of Kubiro to hide
  regions: { left: (el) => {/* build */}, right: (el) => {}, status: (el) => {} },  // may return a cleanup function
  view: { projection: 'ortho', direction: 'top', cutAbove: 3.2 },
});
ws.enter(); ws.leave(); ws.remove();
host.ui.onWorkspaceChange((id) => {});   // id or null (plain viewer)
host.viewport.setView({ projection: 'perspective', direction: 'top', cutAbove: null }); // only while active
```

Kubiro's header shows a switch "Viewer | your title". Hiding `files` or `tree` hides the whole left sidebar. The viewer's
own panel, projection and section state is only overridden while the workspace is active and returns on leave (nothing
saved is overwritten). While a workspace is active Kubiro's own single-letter shortcuts are off, so your module owns the
letters (use `host.ui.addKeyHandler`). The last active workspace id is remembered and entered again when its module
registers it after a reload; a stopped or removed module leaves automatically. Scripting: `kubiro.workspace {id|null}`,
`kubiro.workspaces`.

## Moving the camera

```js
// frame a point or a box (viewer metres, Y up) with the usual smooth move; every split view follows
host.viewport.focus?.({ point: [x, y, z] }, { keepDirection: true });   // stay in top view, just move over
host.viewport.focus?.({ box: { min: [x0, y0, z0], max: [x1, y1, z1] } });
```

Optional (Kubiro 1.80+): check that `focus` exists. A target that is not finite numbers throws. Scripting:
`kubiro.focus { point | min + max, keepDirection }`.

## Split views

With split screen on, `host.viewport.setClickInterceptor` also receives clicks made in the extra Top / Front / Side views, and `host.viewport.onPointerMove(cb)` (Kubiro 1.73+, optional) receives pointer moves over the main view and the extra views. During these callbacks `ray`, `project`, `pick`, `camera` and `canvas` answer for the view the pointer is over (`project` gives pixels relative to that view's canvas), so a drawing tool that intersects `ray` with its own plane works in every view. Outside such a callback they refer to the main 3D view. Compare `canvas().dataset.splitView` (in an extra view `canvas()` is that view's element, not a canvas of its own) (`top`, `front`, `side`; absent in the main view) to tell the views apart.
