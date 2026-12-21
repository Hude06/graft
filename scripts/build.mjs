// Build GRAFT for a web server:  node scripts/build.mjs [outDir]   (default: dist/)
//   <out>/site  static files: the page, assets, fonts, and just the three.js files the game imports
//   <out>/app   the co-op relay: server.js + package.json + a lockfile holding only `ws`
//               (node_modules is NOT copied: the deploy side fetches ws and checks its sha512)
// Also prints the import map's CSP hash; the web server's Content-Security-Policy must allow it.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'dist'));
const SITE = path.join(OUT, 'site'), APP = path.join(OUT, 'app');
const T = path.join(ROOT, 'node_modules/three');
const die = (m) => { console.error('!! ' + m); process.exit(1); };

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(SITE, { recursive: true }); fs.mkdirSync(APP, { recursive: true });

// site: everything in public/ except junk
fs.cpSync(path.join(ROOT, 'public'), SITE, { recursive: true, filter: (f) => !/(^|\/)\.[^/]+$/.test(f) });
const vendor = [
  ['build/three.module.min.js', 'vendor/three.module.js'],
  ['examples/jsm/loaders/GLTFLoader.js', 'vendor/addons/loaders/GLTFLoader.js'],
  ['examples/jsm/utils/SkeletonUtils.js', 'vendor/addons/utils/SkeletonUtils.js'],
  ['examples/jsm/utils/BufferGeometryUtils.js', 'vendor/addons/utils/BufferGeometryUtils.js'],
];
for (const [from, to] of vendor) { fs.mkdirSync(path.dirname(path.join(SITE, to)), { recursive: true }); fs.copyFileSync(path.join(T, from), path.join(SITE, to)); }
fs.copyFileSync(path.join(T, 'LICENSE'), path.join(SITE, 'vendor/LICENSE.txt'));
// every addon import must be one we copied
for (const f of fs.readdirSync(path.join(SITE, 'js'))) {
  for (const m of fs.readFileSync(path.join(SITE, 'js', f), 'utf8').matchAll(/from 'three\/addons\/([^']+)'/g))
    if (!fs.existsSync(path.join(SITE, 'vendor/addons', m[1]))) die(`js/${f} imports three/addons/${m[1]}, which the build does not copy`);
}
const html = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
if (/(src|href)="\//.test(html)) die('index.html has a root-relative link; use relative paths so the game works in a subfolder');
const im = html.match(/<script type="importmap">([\s\S]*?)<\/script>/); if (!im) die('no import map in index.html');
const hash = `sha256-${createHash('sha256').update(im[1]).digest('base64')}`;

// app: relay only
fs.copyFileSync(path.join(ROOT, 'server/server.js'), path.join(APP, 'server.js'));
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
const ws = lock.packages['node_modules/ws']; if (!ws || !ws.integrity) die('ws missing from package-lock.json');
const deps = { ws: ws.version };
fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({ name: 'graft-relay', private: true, type: 'module', dependencies: deps }, null, 2) + '\n');
fs.writeFileSync(path.join(APP, 'package-lock.json'), JSON.stringify({ name: 'graft-relay', lockfileVersion: 3, requires: true, packages: { '': { name: 'graft-relay', dependencies: deps }, 'node_modules/ws': ws } }, null, 2) + '\n');

const count = (d) => fs.readdirSync(d, { recursive: true }).filter(f => fs.statSync(path.join(d, f)).isFile()).length;
console.log(`site: ${SITE} (${count(SITE)} files)`);
console.log(`app:  ${APP} (${count(APP)} files, ws ${ws.version})`);
console.log(`import map CSP hash: '${hash}'`);
