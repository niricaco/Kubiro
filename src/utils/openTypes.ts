/** The model formats the app opens (a unit test keeps this equal to the desktop association list and the link check). */
export const MODEL_EXTENSIONS = [
  'ifc', 'gltf', 'glb', 'obj', 'stl', 'fbx', '3mf', 'dae', 'ply', '3ds', 'wrl', 'vrml', 'svg',
  'las', 'laz', 'xyz', 'pts', 'pcd', 'e57', 'skp', 'stp', 'step', 'igs', 'iges', 'brep', 'brp', 'fcstd', 'dwg', 'dxf', 'rvt',
] as const;

/** Everything a file dialog offers: the models, PDF (a drawing or a document), BCF issue files (they go to the Issues tab)
 * and the two formats that only get an explanation. */
export const PICKER_EXTENSIONS = [...MODEL_EXTENSIONS.map((e) => `.${e}`), '.pdf', '.bcfzip', '.bcf', '.nwd', '.nwc'];

/** Names the app opens (models and PDF). */
export const OPENABLE_NAME_RE = new RegExp(`\\.(${[...MODEL_EXTENSIONS, 'pdf'].join('|')})$`, 'i');
