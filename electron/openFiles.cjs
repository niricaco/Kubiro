// Files the operating system hands to the app ("Open with Kubiro", a double-click on a model, drag onto the icon).
const fs = require('fs');
const path = require('path');

// Model formats the viewer opens (kept equal to SUPPORTED_NAME_RE in src/utils/cloudLink.ts by a unit test).
// PDF is left out on purpose: Kubiro should not become the default PDF reader.
const OPEN_EXTENSIONS = [
  'ifc', 'gltf', 'glb', 'obj', 'stl', 'fbx', '3mf', 'dae', 'ply', '3ds', 'wrl', 'vrml', 'svg',
  'las', 'laz', 'xyz', 'pts', 'pcd', 'e57', 'skp', 'stp', 'step', 'igs', 'iges', 'brep', 'brp', 'fcstd', 'dwg', 'dxf', 'rvt',
];

/** Paths of existing, supported files among the command-line arguments (options and the app path are skipped). */
function filesFromArgv(argv, exists = (p) => fs.existsSync(p) && fs.statSync(p).isFile()) {
  const out = [];
  for (const a of argv) {
    if (!a || a.startsWith('-')) continue;
    const ext = path.extname(a).slice(1).toLowerCase();
    if (!OPEN_EXTENSIONS.includes(ext)) continue;
    if (exists(a) && !out.includes(a)) out.push(a);
  }
  return out;
}

module.exports = { OPEN_EXTENSIONS, filesFromArgv };
