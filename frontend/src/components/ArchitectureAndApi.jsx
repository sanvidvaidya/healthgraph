import React, { useState, useSyncExternalStore } from 'react';
import PageTop from './PageTop';
import { engineFetch, getEngineState, subscribeEngine } from '../engine/client.js';
import { 
  Terminal, 
  Play, 
  Copy, 
  Check, 
  Layers, 
  Server, 
  Database, 
  ShieldCheck, 
  GitBranch, 
  ExternalLink,
  Code2,
  Clock,
  Send,
  RefreshCw,
  Cpu,
  ArrowRight,
  Activity
} from 'lucide-react';

export default function ArchitectureAndApi() {
  const [selectedEndpoint, setSelectedEndpoint] = useState('/fhir/metadata');
  const [customEndpoint, setCustomEndpoint] = useState('/fhir/metadata');
  const [responseJson, setResponseJson] = useState(null);
  const [responseTime, setResponseTime] = useState(null);
  const [httpStatus, setHttpStatus] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeArchNode, setActiveArchNode] = useState('validator');

  const presetEndpoints = [
    { label: 'What the server can do', url: '/fhir/metadata', desc: 'FHIR R4 Conformance' },
    { label: 'Eleanor Vance (Patient)', url: '/fhir/Patient/PAT-VANCE-01', desc: 'Authoritative Patient Record' },
    { label: 'All results', url: '/fhir/Observation', desc: 'All Ingested Observations' },
    { label: 'Record counts', url: '/api/stats', desc: 'Resource Counts & Ingestion Metrics' },
    { label: 'Data quality findings', url: '/api/quality/audit', desc: 'Integrity Ledger' },
    { label: 'The nine arrival checks', url: '/api/interop/pipeline', desc: 'Ingestion Pipeline Data' },
    { label: 'The code list', url: '/api/terminology', desc: 'LOINC, SNOMED, RxNorm' },
    { label: 'All sample records as one file', url: '/api/bundle/export', desc: 'All sample records' },
  ];

  const archNodes = {
    generator: {
      id: 'generator',
      name: 'Synthetic Generator',
      stage: 'Step 1',
      module: 'healthgraph.data.generator',
      role: 'Makes the sample records for five made-up patients, including one with faults planted on purpose.',
      invariants: 'Deterministic seed generation; produces realistic temporal timelines from 2023 through 2025.'
    },
    gateway: {
      id: 'gateway',
      name: 'FHIR Transport Gateway',
      stage: 'Step 2',
      module: 'healthgraph.api.routes',
      role: 'Ingestion gateway parsing raw JSON bundles into domain models and validating application/fhir+json headers.',
      invariants: 'Adheres to HL7 FHIR R4 RESTful API specification and HTTP semantic error conventions.'
    },
    validator: {
      id: 'validator',
      name: '3-Layer Validator',
      stage: 'Step 3',
      module: 'healthgraph.core.validator',
      role: 'Executes Layer 1 (Structural Schema), Layer 2 (Resource Constraints), and Layer 3 (Cross-System Interoperability) validation.',
      invariants: 'Emits structured findings (ERROR, WARNING, INFO); isolates non-fatal schema warnings without breaking transaction integrity.'
    },
    resolver: {
      id: 'resolver',
      name: 'Reference Resolver',
      stage: 'Step 4',
      module: 'healthgraph.core.resolver',
      role: 'Maintains bidirectional graph indexing of forward pointers (subject -> Patient/1) and reverse references.',
      invariants: 'Detects and flags unresolved foreign keys (e.g. Practitioner/PRAC-99999) into verifiable audit findings.'
    },
    graph: {
      id: 'graph',
      name: 'MultiDiGraph Engine',
      stage: 'Step 5',
      module: 'healthgraph.core.graph',
      role: 'Joins the records into a NetworkX map, with a named link for each reference between them.',
      invariants: 'Calculates in/out degrees, topological centrality, and isolates disconnected components.'
    },
    sqlite: {
      id: 'sqlite',
      name: 'Relational Index Cache',
      stage: 'Step 6',
      module: 'healthgraph.core.db',
      role: 'Embedded SQLite cache indexing resourceType, patientId, encounterId, and ISO-8601 timestamps.',
      invariants: 'Finds records by patient, visit, type or date without reading them all.'
    },
    asgi: {
      id: 'asgi',
      name: 'Starlette ASGI Service',
      stage: 'Step 7',
      module: 'healthgraph.app',
      role: 'Asynchronous Python ASGI service serving live FHIR endpoints, SPA static assets, and OpenAPI schemas.',
      invariants: 'Non-blocking I/O with standard middleware; serves both API consumers and UI explorer directly.'
    }
  };

  const handleExecuteQuery = async (targetUrl) => {
    const url = targetUrl || customEndpoint;
    setIsLoading(true);
    const start = performance.now();
    try {
      // Answered by the Python route table running in this browser tab.
      const res = await engineFetch('GET', url, undefined, { accept: 'application/json' });
      const elapsed = Math.round(performance.now() - start);
      setResponseTime(elapsed);
      setHttpStatus(res.status);
      let data = res.body;
      try { data = JSON.parse(res.body); } catch { /* non-JSON body, show as text */ }
      setResponseJson(data);
    } catch (err) {
      setHttpStatus(0);
      setResponseJson({ error: err.message });
    } finally {
      setIsLoading(false);
    }
  };

  // Requests go to whichever engine answered: a server on this origin, or Python in a Web Worker.
  const engineMode = useSyncExternalStore(subscribeEngine, () => getEngineState().mode);
  const origin = engineMode === 'server' ? window.location.origin : 'http://127.0.0.1:8000';
  const curlCommand = `curl -X GET "${origin}${customEndpoint}" -H "Accept: application/fhir+json"`;

  const handleCopyCurl = () => {
    navigator.clipboard.writeText(curlCommand);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <PageTop tab="api" lead="The seven parts behind HealthGraph. Pick one to see what it does, or send it a request and read the real answer.">
        <p className="page-note">Answers come from {engineMode === 'server' ? `the server at ${window.location.host}` : engineMode === 'browser' ? 'Python running in this browser' : 'the engine, which is starting'}.</p>
      </PageTop>
      <div className="rec-wrap page-body">
      {/* 2. Spatial Conduit Architecture Machine (Open System Diagram) */}
      <div style={{ marginBottom: '44px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Cpu size={16} color="var(--spruce)" />
            <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '20px', fontWeight: 500, margin: 0, color: 'var(--ink-primary)' }}>
              The parts, in order
            </h2>
          </div>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)' }}>
            Pick a part
          </span>
        </div>

        {/* Continuous Horizontal Subsystem Strip */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 1fr)',
          gap: '8px',
          padding: '16px',
          background: 'var(--surface-white)',
          border: '1px solid var(--border-medium)',
          borderRadius: '8px',
          boxShadow: 'var(--shadow-subtle)'
        }}>
          {Object.entries(archNodes).map(([key, node]) => {
            const isActive = activeArchNode === key;
            return (
              <button
                key={key}
                onClick={() => setActiveArchNode(key)}
                style={{
                  padding: '12px 10px',
                  borderRadius: '6px',
                  background: isActive ? 'var(--spruce-light)' : 'var(--surface-recessed)',
                  border: isActive ? '1px solid var(--spruce)' : '1px solid var(--border-hairline)',
                  color: isActive ? 'var(--spruce)' : 'var(--ink-primary)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  position: 'relative'
                }}
              >
                <div style={{ 
                  fontFamily: 'var(--font-mono)', 
                  fontSize: '13px', 
                  color: isActive ? 'var(--spruce)' : 'var(--ink-muted)',
                  marginBottom: '4px'
                }}>
                  {node.stage}
                </div>
                <div style={{ 
                  fontWeight: 600, 
                  fontSize: '13px', 
                  lineHeight: 1.3,
                  color: isActive ? 'var(--spruce)' : 'var(--ink-primary)'
                }}>
                  {node.name}
                </div>
                {isActive && (
                  <div style={{
                    position: 'absolute',
                    bottom: '-8px',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: '0',
                    height: '0',
                    borderLeft: '5px solid transparent',
                    borderRight: '5px solid transparent',
                    borderTop: '5px solid var(--spruce)'
                  }} />
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Subsystem Detail Card */}
        {archNodes[activeArchNode] && (
          <div style={{
            marginTop: '12px',
            padding: '18px 24px',
            background: 'var(--surface-recessed)',
            border: '1px solid var(--border-hairline)',
            borderRadius: '6px',
            display: 'grid',
            gridTemplateColumns: '1.4fr 1fr',
            gap: '24px',
            fontSize: '14px',
            alignItems: 'center'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                <span className="badge badge-spruce" style={{ fontSize: '13px', fontWeight: 600 }}>
                  {archNodes[activeArchNode].name}
                </span>
                <code style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)' }}>
                  {archNodes[activeArchNode].module}
                </code>
              </div>
              <div style={{ color: 'var(--ink-primary)', fontSize: '15px', lineHeight: 1.5, marginTop: '6px' }}>
                {archNodes[activeArchNode].role}
              </div>
            </div>

            <div style={{ borderLeft: '1px solid var(--border-medium)', paddingLeft: '24px' }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)', marginBottom: '4px' }}>
                What it always does
              </div>
              <div style={{ color: 'var(--ink-secondary)', fontStyle: 'italic', lineHeight: 1.45 }}>
                {archNodes[activeArchNode].invariants}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Live API Workbench (Open Interactive Console) */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Terminal size={16} color="var(--spruce)" />
              <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '20px', fontWeight: 500, margin: 0, color: 'var(--ink-primary)' }}>
                Ask it something
              </h2>
            </div>
            <div style={{ fontSize: '14px', color: 'var(--ink-muted)', marginTop: '2px' }}>
              {engineMode === 'server'
                ? 'Sends real HTTP requests to the server on this origin.'
                : 'Runs each request through the same route table, in Python in this browser. The curl line targets a local `python app.py`.'}
            </div>
          </div>

          {/* Quick Preset Buttons */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {presetEndpoints.map((ep, i) => (
              <button
                key={i}
                onClick={() => {
                  setCustomEndpoint(ep.url);
                  handleExecuteQuery(ep.url);
                }}
                style={{
                  padding: '4px 8px',
                  borderRadius: '4px',
                  background: customEndpoint === ep.url ? 'var(--spruce-light)' : 'var(--surface-recessed)',
                  color: customEndpoint === ep.url ? 'var(--spruce)' : 'var(--ink-secondary)',
                  border: customEndpoint === ep.url ? '1px solid var(--spruce)' : '1px solid var(--border-hairline)',
                  fontSize: '13px',
                  fontFamily: 'var(--font-mono)',
                  cursor: 'pointer'
                }}
              >
                {ep.label}
              </button>
            ))}
          </div>
        </div>

        {/* URL Input Bar & Execute Button */}
        <div style={{
          display: 'flex',
          gap: '8px',
          marginBottom: '12px',
          alignItems: 'center'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            flex: 1,
            background: 'var(--surface-dark)',
            borderRadius: '6px',
            padding: '8px 14px',
            border: '1px solid var(--border-dark)'
          }}>
            <span style={{ color: 'var(--mint)', fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 700, marginRight: '12px' }}>
              GET
            </span>
            <input
              type="text"
              value={customEndpoint}
              onChange={(e) => setCustomEndpoint(e.target.value)}
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: '#F3F4F6',
                fontFamily: 'var(--font-mono)',
                fontSize: '14px'
              }}
            />
          </div>

          <button
            onClick={() => handleExecuteQuery()}
            disabled={isLoading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '10px 18px',
              borderRadius: '6px',
              background: 'var(--spruce)',
              color: '#FFFFFF',
              fontFamily: 'var(--font-mono)',
              fontSize: '14px',
              fontWeight: 600,
              border: 'none',
              cursor: isLoading ? 'not-allowed' : 'pointer'
            }}
          >
            {isLoading ? <RefreshCw size={13} className="spin" /> : <Play size={13} />}
            <span>Send</span>
          </button>
        </div>

        {/* cURL Display & Copy */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 14px',
          background: 'var(--surface-recessed)',
          borderRadius: '6px',
          border: '1px solid var(--border-hairline)',
          fontSize: '13px',
          fontFamily: 'var(--font-mono)',
          marginBottom: '12px'
        }}>
          <code style={{ color: 'var(--ink-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '85%' }}>
            {curlCommand}
          </code>
          <button
            onClick={handleCopyCurl}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              color: 'var(--spruce)',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              fontFamily: 'var(--font-mono)',
              fontSize: '13px'
            }}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>{copied ? 'Copied' : 'Copy command'}</span>
          </button>
        </div>

        {/* Response Metadata Strip */}
        {httpStatus !== null && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            fontSize: '13px',
            fontFamily: 'var(--font-mono)',
            padding: '6px 2px',
            marginBottom: '8px'
          }}>
            <span>Status: <strong style={{ color: httpStatus === 200 ? 'var(--emerald)' : 'var(--crimson)' }}>{httpStatus || 'No answer'}</strong></span>
            <span>Time: <strong>{responseTime} ms</strong></span>
          </div>
        )}

        {/* Response JSON Terminal Viewport */}
        <div style={{
          background: 'var(--surface-dark)',
          padding: '18px 20px',
          borderRadius: '6px',
          color: '#E5E7EB',
          fontFamily: 'var(--font-mono)',
          fontSize: '13px',
          lineHeight: 1.5,
          maxHeight: '440px',
          overflowY: 'auto',
          border: '1px solid var(--border-dark)'
        }}>
          {responseJson ? (
            <pre style={{ margin: 0 }}>{JSON.stringify(responseJson, null, 2)}</pre>
          ) : (
            <div style={{ color: '#9CA3AF' }}>
              Pick a request above, or type a path and press "Send".
            </div>
          )}
        </div>
      </div>

      </div>
    </>
  );
}

