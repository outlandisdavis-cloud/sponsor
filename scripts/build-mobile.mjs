/**
 * Zero-dependency mobile build.
 *
 *   1. tsc emits browser-ready ESM (relative .ts imports rewritten to .js;
 *      cross-package imports stay bare and resolve via the import map).
 *   2. Assemble apps/mobile/www: emitted packages + app + static shell.
 *      Server code pulled in transitively for typechecking is NOT shipped.
 *   3. Generate sw.js with a content-hashed precache list of every shipped
 *      file, so the whole app works offline after the first visit.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const appDir = join(root, 'apps', 'mobile');
const outDir = join(root, 'build', 'mobile');
const www = join(appDir, 'www');

// 1. Compile.
const tsc = spawnSync(join(root, 'node_modules', '.bin', 'tsc'), ['-p', 'tsconfig.build.json'], {
  cwd: root,
  stdio: 'inherit',
});
if (tsc.status !== 0) process.exit(tsc.status ?? 1);

// 2. Assemble.
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
cpSync(join(outDir, 'packages'), join(www, 'packages'), { recursive: true });
cpSync(join(outDir, 'apps', 'mobile', 'src'), join(www, 'apps', 'mobile', 'src'), { recursive: true });
for (const asset of ['index.html', 'styles.css', 'manifest.webmanifest', 'manifest-discreet.webmanifest']) {
  cpSync(join(appDir, asset), join(www, asset));
}
cpSync(join(appDir, 'icons'), join(www, 'icons'), { recursive: true });

// 3. Service worker with the full precache manifest.
function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

const shipped = walk(www).filter((file) => !file.endsWith(`${sep}sw.js`));
const urls = shipped.map((file) => `/${relative(www, file).split(sep).join('/')}`).sort();
const hash = createHash('sha256');
for (const file of shipped) hash.update(readFileSync(file));
const version = hash.digest('hex').slice(0, 12);

const sw = readFileSync(join(appDir, 'sw.js'), 'utf8')
  .replace('__VERSION__', version)
  .replace('__PRECACHE__', JSON.stringify(['/', ...urls]));
writeFileSync(join(www, 'sw.js'), sw);

console.log(`Mobile build ready: apps/mobile/www (${urls.length} files, cache ${version})`);
console.log('Serve it with: npm run dev:api  →  http://127.0.0.1:8787/');
