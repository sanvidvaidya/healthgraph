// Puts everything the in-browser Python engine needs into public/pyodide so
// the site serves it from its own domain:
//   1. the Pyodide runtime (CPython compiled to WebAssembly) from node_modules
//   2. the wheels HealthGraph imports (pydantic, starlette, networkx, ...),
//      downloaded once from the Pyodide release that matches the runtime and
//      checked against the SHA-256 recorded in pyodide-lock.json.
// Visitors never depend on a third-party CDN to run the engine.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const src = dirname(require.resolve('pyodide/package.json'));
const dest = join(here, '..', 'public', 'pyodide');
const runtime = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
const wheels = [
  'pydantic',
  'pydantic-core',
  'annotated-types',
  'typing-extensions',
  'typing-inspection',
  'starlette',
  'anyio',
  'sniffio',
  'idna',
  'networkx',
  'pyodide-http',
];

mkdirSync(dest, { recursive: true });
for (const f of runtime) {
  if (!existsSync(join(src, f))) throw new Error(`pyodide file missing: ${f}`);
  cpSync(join(src, f), join(dest, f));
}

const version = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8')).version;
const lock = JSON.parse(readFileSync(join(src, 'pyodide-lock.json'), 'utf8'));
const cdn = `https://cdn.jsdelivr.net/pyodide/v${version}/full/`;
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

for (const name of wheels) {
  const entry = lock.packages[name];
  if (!entry) throw new Error(`package ${name} not in pyodide-lock.json`);
  const out = join(dest, entry.file_name);
  if (existsSync(out) && sha(readFileSync(out)) === entry.sha256) continue;
  const res = await fetch(cdn + entry.file_name);
  if (!res.ok) throw new Error(`download failed for ${entry.file_name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha(buf) !== entry.sha256) throw new Error(`checksum mismatch for ${entry.file_name}`);
  writeFileSync(out, buf);
}
console.log(`[pyodide] runtime ${version}: ${runtime.length} files + ${wheels.length} verified wheels in public/pyodide`);
