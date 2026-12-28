import { build } from 'vite';
import { readFile, readdir, mkdir, cp, rm } from 'node:fs/promises';
import { resolve, extname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const client = resolve(root, '.site-build/client');
// Revisions identify the exact source baked into this Worker, not the UI label.
function sourceRevision() {
  const provided = process.env.HYPERFOOTBALL_REVISION || process.env.GITHUB_SHA;
  if (provided && /^[0-9a-f]{7,40}$/i.test(provided)) return provided.toLowerCase();
  try {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^[0-9a-f]{40}$/i.test(sha)) return sha.toLowerCase();
  } catch { /* A source archive may not contain Git history. */ }
  return 'unknown';
}
const buildRevision = sourceRevision();
await build({ root, configFile: false, build: { outDir: client, emptyOutDir: true,
  // Preserve the original 5v5 route; the opt-in E2 prototype is a separate page.
  rollupOptions: { input: { index: resolve(root, 'index.html'),
    eleven: resolve(root, 'full-match-lab.html'),
    madridCharacters: resolve(root, 'real-madrid-character-lab.html') } },
} });
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const assets = Object.create(null);
async function collect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) await collect(path);
    else {
      const type = types[extname(path)];
      if (!type) throw new Error(`Unrecognized deploy asset type: ${extname(path)}`);
      assets[`/${relative(client, path).replaceAll('\\', '/')}`] = { type, body: await readFile(path, 'utf8') };
    }
  }
}
await collect(client);
assert.ok(assets['/index.html'], 'The game HTML must be included');
assert.ok(assets['/full-match-lab.html'], 'E2 opt-in 11v11 lab must be a deploy asset');
assert.ok(assets['/real-madrid-character-lab.html'], 'Real Madrid character lab must be a deploy asset');
await rm(resolve(root, 'dist'), { recursive: true, force: true });
await build({
  root, configFile: false, publicDir: false,
  plugins: [{ name: 'hyperfootball-worker-assets', resolveId(id) { if (id === 'virtual:hyperfootball-assets') return '\0hyperfootball-assets'; }, load(id) { if (id === '\0hyperfootball-assets') return `export default ${JSON.stringify(assets)}; export const buildRevision = ${JSON.stringify(buildRevision)};`; } }],
  build: { outDir: 'dist/server', emptyOutDir: true, target: 'es2022', minify: false,
    lib: { entry: resolve(root, 'worker/index.js'), formats: ['es'], fileName: () => 'index.js' },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
await mkdir(resolve(root, 'dist/.openai'), { recursive: true });
await cp(resolve(root, '.openai/hosting.json'), resolve(root, 'dist/.openai/hosting.json'));
await cp(resolve(root, 'drizzle'), resolve(root, 'dist/drizzle'), { recursive: true });
const module = await import(`${pathToFileURL(resolve(root, 'dist/server/index.js'))}?validate=${Date.now()}`);
assert.equal(typeof module.default.fetch, 'function');
const page = await module.default.fetch(new Request('https://hyperfootball.test/'), {});
assert.equal(page.status, 200);
assert.match(await page.text(), /HYPERFOOTBALL/i);
assert.equal(page.headers.get('X-Hyperfootball-Revision'), buildRevision);
const version = await module.default.fetch(new Request('https://hyperfootball.test/api/version'), {});
assert.equal(version.status, 200);
assert.equal(version.headers.get('cache-control'), 'no-store');
assert.deepEqual(await version.json(), { revision: buildRevision });
const unavailable = await module.default.fetch(new Request('https://hyperfootball.test/api/squads'), {});
assert.equal((await unavailable.json()).status, 'unconfigured');
const rosterStatus = await module.default.fetch(new Request('https://hyperfootball.test/api/roster-status'), {});
assert.equal(rosterStatus.status, 200);
assert.equal(rosterStatus.headers.get('cache-control'), 'no-store');
assert.deepEqual((await rosterStatus.json()).status, 'unconfigured');
for (const [path, asset] of Object.entries(assets)) {
  const response = await module.default.fetch(new Request(`https://hyperfootball.test${path}`), {});
  assert.equal(response.status, 200);
  assert.equal(await response.text(), asset.body);
}
console.log(`Worker validated: ${Object.keys(assets).length} game assets and server-only squad endpoint.`);
