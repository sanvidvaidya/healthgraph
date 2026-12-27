/// Gets answers from HealthGraph's Python engine. Two ways, same code:
///   * server mode: `python app.py` (or the Docker image) is serving this page,
///     so requests go over HTTP to that Starlette server.
///   * browser mode: the page is static hosting (Vercel), so the same Python
///     package runs in a Web Worker through Pyodide.
/// The rest of the site calls `engineFetch(method, path, body)` either way.

let worker = null;
let nextId = 1;
const pending = new Map();
const listeners = new Set();
let state = { status: 'idle', stage: '', info: null, error: null };

function setState(patch) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn(state));
}

export function getEngineState() {
  return state;
}

export function subscribeEngine(fn) {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

let modePromise = null;

/** Probe once: is a real HealthGraph server answering on this origin? */
function detectMode() {
  if (modePromise) return modePromise;
  modePromise = fetch('/api/stats', { headers: { Accept: 'application/json' } })
    .then((res) => {
      const type = res.headers.get('content-type') || '';
      return res.ok && type.includes('json') ? 'server' : 'browser';
    })
    .catch(() => 'browser')
    .then((mode) => {
      if (mode === 'server') {
        setState({
          status: 'ready',
          mode: 'server',
          stage: 'Server ready',
          info: { mode: 'server', origin: window.location.origin },
        });
      } else {
        ensureWorker();
      }
      return mode;
    });
  return modePromise;
}

async function serverFetch(method, path, body, headers) {
  const t0 = performance.now();
  const res = await fetch(path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(headers || {}) },
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
  const out = {};
  res.headers.forEach((v, k) => {
    out[k.toLowerCase()] = v;
  });
  return { status: res.status, headers: out, body: await res.text(), ms: Math.round(performance.now() - t0) };
}

function ensureWorker() {
  if (worker) return worker;
  setState({ status: 'loading', stage: 'Starting Python worker' });
  worker = new Worker(new URL('./engine.worker.js', import.meta.url), { type: 'module' });
  worker.postMessage({ kind: 'host', host: window.location.host });
  worker.onmessage = (e) => {
    const msg = e.data;
    if (msg.type === 'progress') setState({ stage: msg.stage });
    else if (msg.type === 'ready') setState({ status: 'ready', mode: 'browser', stage: 'Python ready', info: { mode: 'browser', ...msg.info } });
    else if (msg.type === 'boot-error') {
      setState({ status: 'error', error: msg.error });
      pending.forEach(({ reject }) => reject(new Error(`Python engine failed to start: ${msg.error}`)));
      pending.clear();
    } else if (msg.type === 'response') {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg);
      else p.reject(new Error(msg.error));
    }
  };
  worker.onerror = (e) => setState({ status: 'error', error: e.message || 'Worker crashed' });
  return worker;
}

export function startEngine() {
  setState({ status: 'loading', stage: 'Looking for a HealthGraph server' });
  detectMode();
}

/**
 * Send one request to the Python route table.
 * Resolves to { status, headers, body (string), ms }.
 */
export async function engineFetch(method, path, body, headers) {
  const payload = body === undefined || body === null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const mode = await detectMode();
  if (mode === 'server') return serverFetch(method, path, payload, headers);
  if (state.status === 'error') {
    throw new Error(`Python engine failed to start: ${state.error}`);
  }
  const w = ensureWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({
      id,
      method,
      path,
      body: payload,
      headers,
    });
  });
}
