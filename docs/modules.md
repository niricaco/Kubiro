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
| `viewport` | `pick` (point, face normal, element, with snapping), `project`, `ray`, `addObject`, `requestRender`, `canvas`, `setPointerInterceptor` / `release`, `onFrame`, `camera` |
| `models` | `list`, `element(id)` (type, name, level, box, properties), `onChange` |
| `ui` | `addPanel`, `addKeyHandler` (runs before Kubiro's own shortcuts), `notify`, `saveFile` |
| `storage` | `get` / `set` / `del`, private to the module, kept in the browser |
| `commands` | `register`, `run`, `list` |

Coordinates are viewer coordinates: metres, Y up, `(x, y, z) = (file x, file z, -file y)`.

## Safe start

A module runs with the same access as the app. If one breaks Kubiro at start-up, open Kubiro with `?safe` added to
the address (for example `https://niricaco.github.io/Kubiro/?safe`): no installed module starts, and the module can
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

Module commands are named `<module id>.<verb>`. Module authors: whatever a panel button does, register it as a
command too, and keep the panel a thin layer over the commands.
