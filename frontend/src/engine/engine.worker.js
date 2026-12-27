/// Runs the repository's Python package (healthgraph/) inside Pyodide, which
/// is CPython compiled to WebAssembly. Every request the website makes is
/// answered by healthgraph.web_bridge.handle_request, which passes it to the
/// same Starlette route table that `python app.py` serves and pytest checks.
/// There is no canned fallback: if Python cannot answer, the page says so.

const ROOT = '/home/pyodide/hg';
// Libraries shipped in the Pyodide distribution, served from this site.
const PACKAGES = ['pydantic', 'starlette', 'anyio', 'sniffio', 'idna', 'pyodide-http'];
// networkx is pure Python; its lockfile entry pulls in numpy and matplotlib,
// which HealthGraph never imports, so it is unpacked directly instead.
const NETWORKX_WHEEL = 'networkx-3.6.1-py3-none-any.whl';

let pyodide = null;
let bridge = null;
let queue = [];
let pageHost = 'healthgraph.browser';

const post = (msg) => self.postMessage(msg);

async function boot() {
  const t0 = performance.now();
  const base = new URL('/', self.location.href).href;

  post({ type: 'progress', stage: 'Downloading Python runtime' });
  const mod = await import(/* @vite-ignore */ `${base}pyodide/pyodide.mjs`);
  pyodide = await mod.loadPyodide({ indexURL: `${base}pyodide/` });

  post({ type: 'progress', stage: 'Loading pydantic, starlette, networkx' });
  await pyodide.loadPackage(PACKAGES, { messageCallback: () => {}, errorCallback: () => {} });
  const nx = await fetch(`${base}pyodide/${NETWORKX_WHEEL}`);
  if (!nx.ok) throw new Error('networkx wheel missing from this deployment');
  pyodide.unpackArchive(new Uint8Array(await nx.arrayBuffer()), 'wheel');

  post({ type: 'progress', stage: 'Loading HealthGraph engine' });
  const [zipRes, manifestRes] = await Promise.all([
    fetch(`${base}engine/engine.zip`),
    fetch(`${base}engine/manifest.json`),
  ]);
  if (!zipRes.ok || !manifestRes.ok) throw new Error('Engine bundle not found on this deployment');
  pyodide.unpackArchive(new Uint8Array(await zipRes.arrayBuffer()), 'zip', { extractDir: ROOT });
  const manifest = await manifestRes.json();

  post({ type: 'progress', stage: 'Importing healthgraph and loading the synthetic cohort' });
  pyodide.runPython(`
import sys
sys.path.insert(0, "${ROOT}")
# urllib has no sockets in a browser. pyodide-http routes it through the
# browser's own XMLHttpRequest, so SMART discovery can reach real public
# FHIR servers that allow cross-origin requests.
import pyodide_http
pyodide_http.patch_all()
import healthgraph.web_bridge as _hg_bridge
`);
  bridge = pyodide.globals.get('_hg_bridge');

  const pythonVersion = pyodide.runPython('import sys; sys.version.split()[0]');
  const versions = JSON.parse(pyodide.runPython(`
import json, pydantic, starlette, networkx
json.dumps({"pydantic": pydantic.VERSION, "starlette": starlette.__version__, "networkx": networkx.__version__})
`));
  post({
    type: 'ready',
    info: {
      pyodideVersion: pyodide.version,
      pythonVersion,
      libraries: versions,
      bootMs: Math.round(performance.now() - t0),
      manifest,
    },
  });
  const pending = queue;
  queue = [];
  pending.forEach(handle);
}

async function handle(req) {
  if (req.kind === 'host') {
    pageHost = req.host || pageHost;
    return;
  }
  if (!bridge) {
    queue.push(req);
    return;
  }
  const t0 = performance.now();
  try {
    const headers = { host: pageHost, accept: 'application/json', ...(req.headers || {}) };
    const raw = await bridge.handle_request(req.method, req.path, req.body ?? '', JSON.stringify(headers));
    const parsed = JSON.parse(raw);
    post({
      type: 'response',
      id: req.id,
      ok: true,
      status: parsed.status,
      headers: parsed.headers,
      body: parsed.body,
      ms: Math.round(performance.now() - t0),
    });
  } catch (err) {
    post({ type: 'response', id: req.id, ok: false, error: String(err?.message ?? err) });
  }
}

self.onmessage = (e) => handle(e.data);

boot().catch((err) => post({ type: 'boot-error', error: String(err?.message ?? err) }));
