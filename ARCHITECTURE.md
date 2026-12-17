# Architecture notes

## Rule: every feature works for every format

Kubiro opens many formats (IFC, DWG/DXF, GLB/glTF, OBJ, STL, FBX, 3MF, DAE, SKP, and more to come). General behaviour is
**not** a per-format feature. Whatever the user can do with one format, they can do with all of them:

- click to select, highlight, and a properties panel for the selected object
- layer / category list with visibility toggles and isolate
- measuring with snapping to the geometry that is actually there (vertices of meshes, end/mid points of drawing lines)
- section planes, X-ray, saved viewpoints, per-tab session restore
- far-away object clusters ("sheets"), view-preserving navigation (a top view stays a top view), compass
- BCF/comments: objects of any format get stable generated ids

### How it is built

Each loader converts its format into the **shared model** (`LoadedIfcModel` / `IfcElementRecord` in `src/types/bim.ts`):
an element record (id, type/layer key, name, world box, property sets) plus, for rendering, either batched meshes or
drawing lines. The viewport, inspector, properties panel, layers, measure tool and storage only know this shared model.

- A new format adds a loader that fills the shared model. It must not add format-specific branches to the viewport.
- Where a format has finer pick units than its layers (drawing entities), the loader supplies them through the model
  (`LoadedIfcModel.pickEntity`, see `src/engine/cadEntities.ts`), and the viewport treats the returned record like any other.
- Format specific data goes into property sets, never into new panels.

### Checklist for a new or changed format

1. Loader fills the shared model (elements with property sets, layer/type keys, world box).
2. Picking returns an `IfcElementRecord` and the selection highlight works.
3. Add a fixture to `tests/fixtures` (self-generated or public sample, never client files) and a case to the
   "selection works for every format" e2e test in `tests/e2e/app.spec.ts`.

## Modules (run-time extensions)

Paid or third-party features (e.g. Kubiro Sprinkler) are **not** built into Kubiro. They are ES modules installed from
the Modules dialog and loaded at run time. Kubiro only offers generic hooks (`src/extensions/`): nothing module-specific
goes into this repository. Every module action is also a scriptable command (`window.kubiro.run`). See docs/modules.md.

## Command line tools and MCP server (src/cli)

`src/cli` runs the same loaders in Node (bundled by `scripts/build-cli.mjs` into `build/cli/kubiro.mjs`, WASM files next
to it). Loaders that run in a Web Worker in the browser export their conversion function (`convertCad`, `convertRvt`) so
the CLI can call it directly. Queries (`src/cli/queries.ts`) only use the shared model, so they work for every format;
the CLI commands and the MCP tools are thin wrappers around them. Smoke test: `npm run test:cli`.

