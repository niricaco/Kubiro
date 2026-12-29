# Show Kubiro in your own web page

You can put a 3D model on a page of your site and let visitors turn, measure and cut it in Kubiro, the way a map or a
video is embedded. Nothing is installed on the visitor's side, and the page keeps control of what is shown.

## The short way

```html
<iframe
  src="https://kubiro.app/?embed=1&parent=https%3A%2F%2Fexample.com&open=https%3A%2F%2Fexample.com%2Fmodels%2Fpart.glb"
  style="width:100%;height:600px;border:0"
  allow="fullscreen"
  title="3D model"></iframe>
```

- `embed=1` switches Kubiro to **embedded mode** (see below).
- `open=` is the address of the file, URL-encoded. Any format Kubiro opens works (IFC, GLB, STEP, STL, DXF, PDF,
  point clouds ...). Up to 8 `open=` parameters open several files.
- `parent=` is the origin of your page (`https://example.com`, no path), URL-encoded. It is needed to open your own files
  with `open=`; without it only share links open.

**Which addresses open.** Only `https://`, and only
- files on the **same origin as your page**. Kubiro is another site, so your server must allow the download (CORS:
  `Access-Control-Allow-Origin`), and the address must not redirect;
- public **share links** of Google Drive, Dropbox and OneDrive;
- files served next to Kubiro itself.

Any other address is refused, so that a page cannot use a visitor's browser to read files it has no access to. To show a file
from somewhere else, fetch it in your page and hand it over with `kubiro.openFile` (below).

## Embedded mode

A Kubiro in your page belongs to your page, not to the visitor. In embedded mode it
- reads and keeps **nothing** in the visitor's browser: no stored models, no earlier session, no settings, no markup;
  everything lasts for this visit only;
- has **no sign-in and no Google Drive**, and starts **no installed module**;
- answers only the page that embeds it, and only the commands listed below.

The page can read everything that is open in the viewer, **including a file the visitor drops into it or opens there**. Tell
your visitors if you use that.

Embedded mode applies only inside a frame: the same address opened in a tab of its own is the normal Kubiro.

## Controlling it from your page

Kubiro and your page talk with `postMessage`. Your page sends requests to the iframe, Kubiro answers and tells your page
about events. Kubiro replies only to the origin your own messages come from; add `&parent=https%3A%2F%2Fyour.site` to the
address if the page should also hear events (such as "ready") before it has sent anything.

```js
const frame = document.querySelector('iframe');
const KUBIRO = 'https://kubiro.app';
let nextId = 1;
const pending = new Map();

window.addEventListener('message', (e) => {
  if (e.origin !== KUBIRO || e.source !== frame.contentWindow || e.data?.kubiro !== 1) return;
  if (e.data.id !== undefined) {                       // an answer
    pending.get(e.data.id)?.(e.data);
    pending.delete(e.data.id);
  } else if (e.data.event === 'select') {              // an event
    console.log('selected:', e.data.selection);        // { elementId, modelId, modelName, type, name, guid? } or null
  }
});

const ask = (command, args) =>
  new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    frame.contentWindow.postMessage({ kubiro: 1, id, command, args }, KUBIRO);
  });

frame.contentWindow.postMessage({ kubiro: 1, hello: true }, KUBIRO);        // Kubiro answers { event: 'ready', commands: [...] }
await ask('kubiro.open', { urls: ['https://example.com/models/part.glb'] });
await ask('kubiro.setVisible', { modelId: 'model-1', visible: false });
const { result: models } = await ask('kubiro.models');
```

A reply is `{ kubiro: 1, id, ok: true, result }` or `{ kubiro: 1, id, ok: false, error }`.

| Command | What it does |
|---|---|
| `kubiro.open` `{ urls }` | Opens files by address (at most 8): `https://` addresses on your page's own origin, or public Google Drive, Dropbox and OneDrive share links. If any address is not allowed, nothing is opened and the answer is `ok: false` with the reason; use `kubiro.openFile` for such files. |
| `kubiro.openFile` `{ name, data }` | Opens a file whose bytes your page already has (`data` is an `ArrayBuffer` or `Uint8Array`, `name` ends in the file type). Use it for files behind your own sign-in: your page fetches them and hands them over. |
| `kubiro.setVisible` `{ modelId, type \| layer, names, path, visible }` | Shows or hides what matches; give at least one condition, those given together must all hold (see below). The result is `{ ok, matched }`: how many elements matched. |
| `kubiro.models` | The open models (id, file name, visibility, box ...). |
| `kubiro.elements`, `kubiro.element` `{ id }` | The elements of the models with type, name and `path`, and one element with its properties. |
| `kubiro.selection` | The selected element, or `null`. |
| `kubiro.camera`, `kubiro.setCamera` `{ position, target }`, `kubiro.focus` | Reads or moves the camera. |

Showing and hiding parts:

```js
await ask('kubiro.setVisible', { modelId, visible: false });                          // a whole model
await ask('kubiro.setVisible', { modelId, layer: 'Pipes', visible: false });          // one layer or type of one model
await ask('kubiro.setVisible', { names: ['Pump 1', 'Valve'], visible: false });       // by name: these parts, and all below nodes of this name
await ask('kubiro.setVisible', { path: 'Machine/Pump 1/Wheel', visible: true });      // one place in the tree, and all below it
```

Names and paths are matched exactly, as the file has them. `path` is the file's own tree of named nodes or assemblies (glTF,
STEP, FBX ...); for files without one it is level, type and name (`Ground floor/IFCWALL/Wall 12`). `kubiro.elements` lists the
paths. A model that is switched off as a whole stays hidden until it is shown by `modelId` alone.

Events Kubiro sends to your page: `ready` (after `hello`), `select` (`selection` is `null` when cleared), `models`
(the list of models changed).

Everything else (clash detection, workspaces, modules, stored data) is not reachable from a page.

## Hosting your own copy

Kubiro is open source and builds to static files. To serve it from your own site, under a folder:

```
VITE_BASE_PATH=/viewer/ npm run build        # the files are in dist/
```

A page on the **same site** can use Kubiro's commands directly, without messages: `iframe.contentWindow.kubiro.run(...)`,
and hear the `kubiro:select` window event (see [modules.md](modules.md)). Files inside the folder Kubiro is served from are
opened without a question; other addresses ask the visitor first. To limit who may show your copy, send
`Content-Security-Policy: frame-ancestors https://your.site` with it. `VITE_BUILTIN_MODULES='["modules/mine.js"]'` starts
modules of your own site with the app.

---

# Kubiro beágyazása a saját weboldaladba

A modellt a saját oldaladon is megmutathatod: a látogató a Kubiróban forgathatja, mérheti és vághatja, ahogy egy beágyazott
térképet vagy videót. A látogatónál semmit nem kell telepíteni, és az oldal dönti el, mi látszik.

## A rövid út

Tegyél az oldalra egy `iframe`-et, amelynek címe
`https://kubiro.app/?embed=1&parent=<az oldalad származása>&open=<a fájl címe>`, mindkettő URL-kódolva (a fenti példa szerint).
Az `open=` bármely, a Kubiro által megnyitott formátumot elfogad, legfeljebb 8-at. A `parent=` az oldalad származása
(`https://pelda.hu`, útvonal nélkül); a saját fájljaid megnyitásához kell, nélküle csak megosztási link nyílik meg.

**Milyen címek nyílnak meg.** Csak `https://`, és csak
- az **oldaladdal azonos származású** (origin) fájlok. A Kubiro másik webhely, ezért a kiszolgálódnak engednie kell a letöltést
  (CORS), és a cím nem irányíthat át máshová;
- a Google Drive, a Dropbox és a OneDrive nyilvános **megosztási linkjei**;
- a Kubiro mellett, a saját helyén kiszolgált fájlok.

Minden más címet elutasít, hogy egy oldal ne olvashasson a látogató böngészőjén át olyan fájlt, amelyhez nincs hozzáférése.
Máshol lévő fájlt az oldalad töltsön le, és a `kubiro.openFile` paranccsal adja át.

## Beágyazott mód

A beágyazott Kubiro az oldaladé, nem a látogatóé: **nem olvas és nem ment semmit** a látogató böngészőjében (nincs mentett
modell, korábbi munkamenet, beállítás, jelölés), nincs benne **belépés és Google Drive**, nem indít **telepített modult**,
és csak a beágyazó oldalnak válaszol, csak a fenti parancsokra.

Az oldal mindent olvashat, ami a nézegetőben nyitva van, **azt a fájlt is, amelyet a látogató húz bele vagy nyit meg benne**. Ha
ezt használod, szólj róla a látogatóidnak.

A beágyazott mód csak keretben (iframe) érvényes: ugyanaz a cím külön lapon a szokásos Kubiro.

## Vezérlés az oldalból

Az oldal és a Kubiro `postMessage`-szel beszél (a fenti kód mutatja). A parancsok: `kubiro.open`
(az oldaladdal azonos származású `https://` cím vagy nyilvános megosztási link; ha bármelyik cím nem megengedett, semmi nem nyílik
meg, és a válasz `ok: false` az okkal), `kubiro.openFile`
(a saját belépés mögötti fájlt az oldalad tölti le és adja át), `kubiro.setVisible`, `kubiro.models`, `kubiro.elements`,
`kubiro.element`, `kubiro.selection`, `kubiro.camera`, `kubiro.setCamera`, `kubiro.focus`. Események: `ready`, `select`
(törléskor `null`), `models`. A `kubiro.setVisible` modellt (`modelId`), réteget vagy típust (`layer`, `type`), nevet (`names`,
a megadott nevű részek és minden, ami ilyen nevű csomópont alatt van) vagy a fájl fájában egy helyet (`path`, például
`Machine/Pump 1/Wheel`) mutat vagy rejt el; több feltétel együtt szűkít, a válasz `matched` mezője az érintett elemek száma. Az
elemek útvonalát a `kubiro.elements` adja meg. A Kubiro csak ahhoz a származáshoz (origin) válaszol, ahonnan az oldal üzenetei jöttek;
`&parent=<az oldalad címe>` megadásával az események az első üzenet előtt is odaérnek.

## Saját példány

`VITE_BASE_PATH=/viewer/ npm run build` statikus fájlokat készít a `dist/` mappába. Ugyanazon az oldalon az iframe
`contentWindow.kubiro` objektuma üzenetek nélkül is használható, és a `kubiro:select` esemény is hallható. A Kubiro mappáján
belüli fájlokat kérdés nélkül nyitja, más címeknél előbb rákérdez. A beágyazás korlátozásához küldd a példánnyal a
`Content-Security-Policy: frame-ancestors https://az.oldalad` fejlécet. A `VITE_BUILTIN_MODULES` a saját oldalad moduljait
indítja az alkalmazással.
