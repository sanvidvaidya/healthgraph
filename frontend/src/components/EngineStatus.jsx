import React, { useEffect, useState } from 'react';
import { Cpu, Loader2, AlertTriangle, ShieldCheck, X, ExternalLink } from 'lucide-react';
import { subscribeEngine, startEngine } from '../engine/client.js';

const REPO = 'https://github.com/sanvidvaidya/healthgraph';

/**
 * Thin strip under the header that says where every number on the page
 * comes from: the repository's Python package, running in this tab.
 */
export default function EngineStatus() {
  const [engine, setEngine] = useState({ status: 'idle' });
  const [proofOpen, setProofOpen] = useState(false);

  useEffect(() => {
    const off = subscribeEngine(setEngine);
    startEngine();
    return off;
  }, []);

  const bar = {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
    padding: '8px 24px',
    fontFamily: 'var(--font-mono)',
    fontSize: 12,
    lineHeight: 1.5,
    borderBottom: '1px solid var(--border-hairline)',
  };

  if (engine.status === 'error') {
    return (
      <div role="alert" style={{ ...bar, background: 'var(--crimson-light)', color: 'var(--crimson)' }}>
        <AlertTriangle size={14} aria-hidden />
        <span style={{ flex: '1 1 260px', minWidth: 0 }}>
          The Python engine could not start in this browser, so nothing on this page can be computed: {engine.error}
        </span>
        <button type="button" onClick={() => window.location.reload()} style={linkBtn('var(--crimson)')}>
          Reload
        </button>
      </div>
    );
  }

  if (engine.status !== 'ready') {
    return (
      <div role="status" aria-live="polite" style={{ ...bar, background: 'var(--amber-light)', color: 'var(--ink-primary)' }}>
        <Loader2 size={14} className="hg-spin" aria-hidden />
        <span style={{ flex: '1 1 260px', minWidth: 0 }}>
          Starting the HealthGraph Python engine in your browser{engine.stage ? ` · ${engine.stage}` : ''}. The first
          visit downloads about 10 MB; after that your browser caches it.
        </span>
      </div>
    );
  }

  const { info } = engine;
  if (info?.mode === 'server') {
    return (
      <div role="status" style={{ ...bar, background: 'var(--spruce-light)', color: 'var(--ink-primary)' }}>
        <Cpu size={14} aria-hidden style={{ color: 'var(--spruce)', flexShrink: 0 }} />
        <span style={{ flex: '1 1 260px', minWidth: 0 }}>
          Connected to the HealthGraph Python server at <code>{info.origin}</code>. Every number on this page comes from
          its API. Data is a synthetic cohort.
        </span>
      </div>
    );
  }
  const digest = info.manifest?.sourceDigest?.slice(0, 12);
  return (
    <>
      <div role="status" style={{ ...bar, background: 'var(--spruce-light)', color: 'var(--ink-primary)' }}>
        <Cpu size={14} aria-hidden style={{ color: 'var(--spruce)', flexShrink: 0 }} />
        <span style={{ flex: '1 1 260px', minWidth: 0 }}>
          Python {info.pythonVersion} is running this repository's <code>healthgraph</code> code in your browser tab.
          No server. Every figure is computed from the loaded records. Started in {(info.bootMs / 1000).toFixed(1)} s · synthetic data,{' '}
          {info.manifest?.cohort?.patients} patients.
        </span>
        <button type="button" onClick={() => setProofOpen(true)} style={linkBtn('var(--spruce)')}>
          <ShieldCheck size={13} aria-hidden /> Verify source {digest}
        </button>
      </div>
      {proofOpen && <ProofDialog info={info} onClose={() => setProofOpen(false)} />}
    </>
  );
}

function ProofDialog({ info, onClose }) {
  const files = Object.entries(info.manifest?.files || {});
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Engine source verification"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.45)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--surface-white)',
          borderRadius: 12,
          maxWidth: 760,
          width: '100%',
          maxHeight: '85vh',
          overflow: 'auto',
          padding: 24,
          boxShadow: 'var(--shadow-floating)',
          color: 'var(--ink-primary)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: 22, margin: 0 }}>What is running on this page</h2>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 0, cursor: 'pointer' }}>
            <X size={18} />
          </button>
        </div>
        <p style={{ color: 'var(--ink-secondary)', fontSize: 14, lineHeight: 1.6 }}>
          Every request this site makes goes to <code>healthgraph.web_bridge.handle_request</code>, which hands it to the
          same Starlette route table that <code>python app.py</code> serves locally. The pytest file{' '}
          <code>tests/test_web_bridge.py</code> checks that both paths return identical JSON, and{' '}
          <code>tests/test_web_engine_bundle.py</code> checks that the hashes below match the repository.
        </p>
        <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px', fontSize: 13, fontFamily: 'var(--font-mono)' }}>
          <dt>Python</dt><dd style={{ margin: 0 }}>{info.pythonVersion} (Pyodide {info.pyodideVersion})</dd>
          <dt>Libraries</dt>
          <dd style={{ margin: 0 }}>
            pydantic {info.libraries?.pydantic}, starlette {info.libraries?.starlette}, networkx {info.libraries?.networkx}
          </dd>
          <dt>Cohort</dt>
          <dd style={{ margin: 0 }}>
            {info.manifest?.cohort?.uniqueResources} FHIR resources, {info.manifest?.cohort?.patients} synthetic patients
          </dd>
          <dt>Source digest</dt><dd style={{ margin: 0, wordBreak: 'break-all' }}>{info.manifest?.sourceDigest}</dd>
        </dl>
        <details style={{ marginTop: 16 }}>
          <summary style={{ cursor: 'pointer', fontSize: 14 }}>SHA-256 of all {files.length} files in the engine bundle</summary>
          <table style={{ width: '100%', fontSize: 12, fontFamily: 'var(--font-mono)', borderCollapse: 'collapse', marginTop: 8 }}>
            <tbody>
              {files.map(([name, hash]) => (
                <tr key={name} style={{ borderTop: '1px solid var(--border-hairline)' }}>
                  <td style={{ padding: '4px 8px 4px 0' }}>
                    <a href={`${REPO}/blob/main/${name}`} target="_blank" rel="noreferrer" style={{ color: 'var(--spruce)' }}>
                      {name}
                    </a>
                  </td>
                  <td style={{ padding: '4px 0', color: 'var(--ink-muted)', wordBreak: 'break-all' }}>{hash.slice(0, 16)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
        <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginTop: 16, lineHeight: 1.6 }}>
          Limits: the data is synthetic, changes you make live only in this tab and reset on reload, and features that
          would call an outside server from Python (connecting to a real SMART sandbox) cannot run inside a browser.{' '}
          <a href={REPO} target="_blank" rel="noreferrer" style={{ color: 'var(--spruce)' }}>
            Source on GitHub <ExternalLink size={11} aria-hidden />
          </a>
        </p>
      </div>
    </div>
  );
}

function linkBtn(color) {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    background: 'none',
    border: `1px solid ${color}`,
    color,
    borderRadius: 999,
    padding: '2px 10px',
    fontFamily: 'var(--font-mono)',
    fontSize: 12,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    flexShrink: 0,
  };
}
