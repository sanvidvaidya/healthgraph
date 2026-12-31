import { engineFetch } from './engine/client.js';

/**
 * HealthGraph API client.
 *
 * Every call below is answered by the real Python package (healthgraph/),
 * running in the browser through Pyodide. The paths are the same ones
 * `python app.py` serves on localhost:8000, so the site and the local server
 * share one route table. There are no canned fallbacks: an error from Python
 * reaches the screen as an error.
 */

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request(method, url, body, headers) {
  const res = await engineFetch(method, url, body, headers);
  const type = res.headers?.['content-type'] || '';
  let data = res.body;
  if (type.includes('json') && data) {
    try {
      data = JSON.parse(data);
    } catch {
      /* leave as text */
    }
  }
  if (res.status >= 400) {
    const detail = typeof data === 'object' && data ? data.error || data.detail || data.message : data;
    throw new ApiError(`${method} ${url} returned ${res.status}${detail ? `: ${detail}` : ''}`, res.status, data);
  }
  return { status: res.status, headers: res.headers || {}, data, ms: res.ms };
}

const get = (url) => request('GET', url).then((r) => r.data);
const post = (url, body) => request('POST', url, body ?? {}).then((r) => r.data);
const enc = encodeURIComponent;

/** Raw access for the API explorer: returns status, headers, body and timing. */
export const rawRequest = request;

export const api = {
  getStats: () => get('/api/stats'),
  getPatients: () => get('/api/patients'),
  getPatientDossier: (id) => get(`/api/patient/${enc(id)}/dossier`),
  getCdsAlerts: (id) => get(`/api/patient/${enc(id)}/cds-alerts`),
  getPatientTransferReadiness: (id) => get(`/api/patient/${enc(id)}/transfer-readiness`),
  getPriorAuthReadiness: (id) => get(`/api/patient/${enc(id)}/prior-auth-readiness`),
  getHccGaps: (id) => get(`/api/patient/${enc(id)}/hcc-gaps`),
  getMedicationRec: (id) => get(`/api/patient/${enc(id)}/medication-rec`),

  getGraph: () => get('/api/graph'),
  getPatientGraph: (id) => get(`/api/graph/patient/${enc(id)}`),
  getPatientTimeline: (id) => get(`/api/timeline/patient/${enc(id)}`),
  getResources: (type = '', search = '') => {
    const params = new URLSearchParams();
    if (type) params.append('type', type);
    if (search) params.append('search', search);
    return get(`/api/resources?${params.toString()}`);
  },
  getResourceDetail: (type, id) => get(`/api/resource/${enc(type)}/${enc(id)}`),
  getQualityAudit: () => get('/api/quality/audit'),
  getInteropPipeline: () => get('/api/interop/pipeline'),
  getChaosScenarios: () => get('/api/chaos/scenarios'),
  checkChaos: (resource) => post('/api/chaos/check', resource),
  getTrialsScreen: () => get('/api/trials/screen'),
  getTerminology: () => get('/api/terminology'),
  search: (query) => get(`/api/search?q=${enc(query)}`),
  validateResource: (resource) => post('/api/validate', resource),
  getCapabilityStatement: () => get('/fhir/metadata'),
  getFhirResource: (type, id) => get(`/fhir/${enc(type)}/${enc(id)}`),
  getFhirList: (type) => get(`/fhir/${enc(type)}`),
  getBundleExport: () => get('/api/bundle/export'),
  importBundle: (bundle, mode = 'merge') => post(`/api/bundle/import?mode=${enc(mode)}`, bundle),
  resetBundle: () => post('/api/bundle/reset'),

  // Measuring the engine over a generated cohort, and editing one record to
  // watch every verdict recompute.
  runBenchmark: (size = 250, seed = 20261227) => post('/api/benchmark/run', { size, seed }),
  applyWhatIf: (body) => post('/api/whatif/apply', body),
  getCdsServices: () => get('/cds-services'),
  callCdsHook: (hook, patientId, data = {}) => post(`/cds-services/${enc(hook)}`, { context: { patientId, ...data } }),
  convertRosetta: (format, rawText) => post('/api/rosetta/convert', { format, rawText }),
  queryClinicalCopilot: (patientId, queryType = 'prior_auth', customText = '') =>
    post('/api/copilot/query', { patientId, queryType, customText }),
  deidentifyPatient: (patientId, shiftDays = -42) => post('/api/privacy/deidentify', { patientId, shiftDays }),
  generateSyntheticTwin: (patientId, epsilon = 1.0, persistToRepo = false) =>
    post('/api/privacy/synthetic-twin', { patientId, epsilon, persistToRepo }),
  simulateActuarial: (params = {}) => post('/api/actuarial/simulate', params),

  // SMART-on-FHIR
  getSmartPresets: () => get('/api/smart/presets'),
  discoverSmart: (iss) => get(`/api/smart/discover?iss=${enc(iss)}`),
  getPracticeServer: () => get('/.well-known/smart-configuration'),
  /** RFC 7636: a random secret, and its SHA-256 in base64url. */
  makePkce: async () => {
    const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const verifier = b64(crypto.getRandomValues(new Uint8Array(48)));
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return { verifier, challenge: b64(new Uint8Array(hash)) };
  },
  signInToPractice: async (patientId, { verifier, challenge }) => {
    const { code } = await get(`/oauth/authorize?launch=${enc(patientId)}&code_challenge=${enc(challenge)}`);
    return post('/oauth/token', { code, code_verifier: verifier });
  },
  countRecords: async (patientId, types) =>
    Object.fromEntries(await Promise.all(types.map(async (t) => [t, (await get(`/fhir/${t}?patient=${enc(patientId)}`)).total]))),

  // FHIR Subscriptions & REST Hooks
  getSubscriptions: (status = '') => get(`/fhir/Subscription${status ? `?status=${enc(status)}` : ''}`),
  getSubscriptionAuditLog: (limit = 20) => get(`/api/subscriptions/audit-log?limit=${enc(limit)}`),
  simulateSubscriptionEvent: (patientId, eventType, customData = {}) =>
    post('/api/subscriptions/simulate', { patient_id: patientId, event_type: eventType, custom_data: customData }),
  createSubscription: (sub) => post('/fhir/Subscription', sub),

  // Pharmacogenomics (CPIC)
  getPgxGuidelines: () => get('/api/pgx/guidelines'),
  getPatientPgxProfile: (patientId) => get(`/api/pgx/profile/${enc(patientId)}`),
  evaluatePgxSafety: (patientId, medications = []) => post('/api/pgx/evaluate', { patient_id: patientId, medications }),
  preOrderPgxCheck: (patientId, drugName, rxnormCode = '') =>
    post('/api/pgx/pre-order-check', { patient_id: patientId, drug_name: drugName, rxnorm_code: rxnormCode }),

  // Social determinants of health (Gravity Project)
  getPatientSdoh: (patientId) => get(`/api/sdoh/patient/${enc(patientId)}`),
  getSdohCatalogs: () => get('/api/sdoh/catalogs'),
  screenSdoh: (patientId, answers) => post('/api/sdoh/screen', { patient_id: patientId, answers }),

  // FHIR Bulk Data ($export)
  startBulkExport: async (typeFilter = '', since = '') => {
    const params = new URLSearchParams();
    if (typeFilter) params.set('_type', typeFilter);
    if (since) params.set('_since', since);
    const q = params.toString() ? `?${params.toString()}` : '';
    const res = await request('GET', `/fhir/Patient/$export${q}`, undefined, {
      accept: 'application/fhir+json',
      prefer: 'respond-async',
    });
    const loc = res.headers['content-location'] || null;
    if (!loc) throw new ApiError('Bulk export did not return a Content-Location header', res.status, res.data);
    return { status: res.status, contentLocation: loc, jobId: loc.split('/').pop() };
  },
  pollBulkExportStatus: (jobId) => get(`/fhir/bulk-status/${enc(jobId)}`),
  downloadBulkNdjson: (jobId, resourceFile) =>
    request('GET', `/fhir/bulk-download/${enc(jobId)}/${enc(resourceFile)}`).then((r) =>
      typeof r.data === 'string' ? r.data : JSON.stringify(r.data),
    ),
};
