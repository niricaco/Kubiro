// The lockfile is written on Linux and lists only the Linux builds of some native packages
// (npm optional-dependency bug, https://github.com/npm/cli/issues/4828). On Windows and macOS
// CI runners this prints the matching packages for that platform, pinned to the locked versions,
// so the workflow can `npm install --no-save` them before building.
import fs from 'node:fs';

const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const { platform, arch } = process;
const target = {
  'win32-x64': { gnu: 'win32-x64-msvc', plain: 'win32-x64' },
  'darwin-arm64': { gnu: 'darwin-arm64', plain: 'darwin-arm64' },
  'darwin-x64': { gnu: 'darwin-x64', plain: 'darwin-x64' },
  'linux-x64': null,
}[`${platform}-${arch}`];

const out = [];
if (target) {
  for (const [key, meta] of Object.entries(lock.packages)) {
    const name = key.replace(/^.*node_modules\//, '');
    let other = null;
    if (/-linux-x64-gnu$/.test(name)) other = name.replace(/linux-x64-gnu$/, target.gnu);
    else if (name === '@esbuild/linux-x64') other = `@esbuild/${target.plain}`;
    if (other && !lock.packages[`node_modules/${other}`]) out.push(`${other}@${meta.version}`);
  }
}
process.stdout.write([...new Set(out)].join(' '));
