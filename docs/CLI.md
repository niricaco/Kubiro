# Kubiro command line tools and MCP server

The same loaders and checks as the Kubiro app, without a browser: clash detection, quantity take-off, BCF, element
queries and format conversion from the command line, for batch runs over a folder, CI pipelines and scripts.
The built-in **MCP server** lets an AI assistant (Claude Desktop, Claude Code or any other MCP client) open your models
and answer questions about them. Everything runs locally: the files never leave your computer.

Licence: AGPL-3.0-or-later, like the app (see LICENSE and NOTICE).

## Install

You need [Node.js](https://nodejs.org) 22 or newer.

- **From a release:** download `kubiro-cli-<version>.zip` from the
  [latest release](https://github.com/niricaco/Kubiro/releases/latest), unzip it anywhere, and run
  `node kubiro-cli-<version>/kubiro.mjs help`. Keep the `.wasm` files next to `kubiro.mjs`.
- **From source:** `npm ci && npm run build:cli`, then `node build/cli/kubiro.mjs help`.

Tip: make a short command, e.g. on Windows a `kubiro.cmd` in a folder on your PATH containing
`@node "C:\Tools\kubiro-cli\kubiro.mjs" %*`, or on macOS / Linux `alias kubiro="node ~/tools/kubiro-cli/kubiro.mjs"`.

## Formats

IFC (2x3, 4, 4x3), Revit RVT (beta), DWG, DXF, STEP / STP, IGES, BREP, SketchUp SKP, glTF / GLB, OBJ, STL, FBX, 3MF,
DAE, PLY, 3DS, WRL / VRML, SVG, and point clouds (LAS, LAZ, E57, XYZ, PTS, PCD, PLY). PDF drawings need the app (they are
drawn on a browser canvas). `kubiro formats` prints the list.

Every command works the same for every format: an element of a DWG is a layer / entity, of a mesh file an object,
of an IFC file a building element. Files given together share one origin, exactly as when they are opened together in
the app, so models from different disciplines line up.

## Commands

```
kubiro info     <models...>                 summary: format, elements, levels, categories, size
kubiro list     <models...> [filters]       list elements (ref, category, name, level, GlobalId)
kubiro count    <models...> --by <key>      count by category | level | file | category+level
kubiro props    <models...> --ref <ref>     all properties of one element
kubiro qto      <models...> [-o q.csv]      quantity take-off CSV
kubiro clash    <models...> [options]       clash detection (CSV, JSON, BCF)
kubiro bcf      <file.bcfzip> [models...]   read a BCF file; with models, references are resolved
kubiro convert  <models...> -o out.glb      convert to glb, gltf, obj, stl or ply
kubiro report   <models...> -o <folder>     batch: report.md, summary.json, quantities.csv, clashes.csv/json/bcfzip
kubiro mcp      [models...]                 MCP server on stdio
```

A folder stands for every supported file in it (`-r` includes sub-folders). In a batch, a file that cannot be read is
skipped with a message and the exit code is 3; the rest is still processed.

**Element reference:** `file#id` (as printed by `list`), or an IFC GlobalId.

**Filters** (list, count, qto): `-c/--category` (IFC type or layer, substring: `-c door`), `--level`, `--file`,
`-q/--query` (the app's property search: `-q 'FireRating=REI60 "load bearing"'`).

**Clash options:** `--tolerance <mm>` ignores smaller penetrations, `--clearance <mm>` also reports elements closer than
that, `--rules rules.json` uses clash groups / disciplines exported from the app's Clash tab, `--within` also tests
elements of the same model against each other (default with a single model). By default every model is tested against
every other model. `-o clashes.csv` (or `.json`), `--bcf clashes.bcfzip` (`--bcf-version 3.0`, `--author`).

**Output:** human-readable tables by default, `--json` for scripts. `-l hu` gives Hungarian CSV headers with `;`
separators and decimal commas (opens directly in Hungarian Excel). Progress goes to stderr, results to stdout or `-o`.

### Examples

```
kubiro info model.ifc
kubiro count architecture.ifc --by category+level
kubiro list architecture.ifc -c door --level "Level 2"
kubiro clash structure.ifc mep.ifc sprinkler.ifc --tolerance 10 -o clashes.csv --bcf clashes.bcfzip
kubiro qto ./models -r -l hu -o quantities.csv
kubiro convert plan.dwg -o plan.glb
kubiro report ./incoming -o ./reports/today
```

Nightly batch (Windows Task Scheduler or cron): `kubiro report D:\Incoming -o D:\Reports\%DATE%`.

## MCP server (AI assistants)

`kubiro mcp` speaks the [Model Context Protocol](https://modelcontextprotocol.io) over stdio. Tools:

| Tool | What it does |
| --- | --- |
| `open_models` | open files or folders (shared origin) and return their summary |
| `list_models` | summary of the open models |
| `count_elements` | counts by category, level, file or category per level, with filters |
| `list_elements` | elements matching category / level / file / property search |
| `get_element` | all properties and the bounding box of one element |
| `quantities` | quantity rows and totals per category or level; optional CSV |
| `find_clashes` | clash detection with tolerance, clearance, rules; optional CSV and BCF |
| `read_bcf` | topics, comments and referenced elements of a BCF file |
| `convert_models` | write the open models as glb / gltf / obj / stl / ply |

Example questions: *"How many sprinkler heads are on level 2?"*, *"What clashes with the ductwork?"*,
*"List the fire-rated walls"*, *"Total concrete volume per storey"*.

**Claude Desktop:** Settings > Developer > Edit Config, then add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "kubiro": {
      "command": "node",
      "args": ["C:\\Tools\\kubiro-cli\\kubiro.mjs", "mcp"]
    }
  }
}
```

**Claude Code:** `claude mcp add kubiro -- node /path/to/kubiro-cli/kubiro.mjs mcp`

Model paths can also be given at start-up (`... mcp D:\Projects\Tower`), then the models are open before the first
question. Otherwise the assistant calls `open_models` with the paths you mention.

## Free and Cloud

The command line tools and the MCP server are part of free, open-source Kubiro and cover what the free app does
(clash detection incl. groups, basic CSV quantities, BCF import / export, conversion). Grouped quantity reports,
PDF clash reports, model comparison (IFC diff) and team BCF workflows belong to Kubiro Cloud.
