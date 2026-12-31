import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  KeyRound, 
  ShieldCheck, 
  Cpu, 
  ExternalLink, 
  CheckCircle2, 
  AlertCircle, 
  Copy, 
  Check, 
  Play, 
  RefreshCw, 
  Terminal, 
  Layers, 
  Download, 
  ArrowRight,
  Sparkles
} from 'lucide-react';
import PageTop, { Raw } from './PageTop';
import { api } from '../api';

export default function SmartOnFhir({ onSelectResource, setCurrentTab, selectedPatientId = 'PAT-VANCE-01' }) {
  const [presets, setPresets] = useState([]);
  const [selectedPresetId, setSelectedPresetId] = useState('smart-health-it-r4');
  const [customIss, setCustomIss] = useState('');
  const [discoveryConfig, setDiscoveryConfig] = useState(null);
  const [pkceData, setPkceData] = useState(null);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [authStep, setAuthStep] = useState(1); // 1: Discover, 2: Authorize (PKCE), 3: Token Exchange, 4: Hydrated Bundle
  const [tokenResult, setTokenResult] = useState(null);
  const [ingestResult, setIngestResult] = useState(null);
  const [isIngesting, setIsIngesting] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');
  const [smartError, setSmartError] = useState('');

  useEffect(() => {
    async function loadPresets() {
      try {
        const data = await api.getSmartPresets();
        setPresets(data || []);
        if (data && data.length > 0) {
          setSelectedPresetId(data[0].id);
          handleRunDiscovery(data[0].iss);
        }
      } catch (err) {
        console.error('Failed to load presets:', err);
      }
    }
    loadPresets();
  }, []);

  const handlePresetChange = (presetId) => {
    setSelectedPresetId(presetId);
    const found = presets.find(p => p.id === presetId);
    if (found) {
      setCustomIss('');
      handleRunDiscovery(found.iss);
    }
  };

  const handleRunDiscovery = async (issTarget) => {
    const iss = issTarget || customIss;
    if (!iss) return;
    setIsDiscovering(true);
    setAuthStep(1);
    setTokenResult(null);
    setIngestResult(null);
    setSmartError('');
    setDiscoveryConfig(null);
    try {
      const res = await api.discoverSmart(iss);
      setDiscoveryConfig(res.smart_configuration || null);
      setPkceData(res.pkce || null);
      setAuthStep(2);
    } catch (err) {
      console.error('SMART discovery failed:', err);
      setSmartError(err.message);
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleSimulateTokenExchange = async () => {
    if (!discoveryConfig) return;
    setIsDiscovering(true);
    try {
      const exchange = await api.exchangeSmartToken({
        code: 'auth_code_smart_' + Math.random().toString(36).substring(2, 8),
        code_verifier: pkceData?.code_verifier,
        patient: selectedPatientId,
        client_id: 'healthgraph_smart_client'
      });
      setTokenResult(exchange);
      setAuthStep(3);
    } catch (err) {
      console.error('Token exchange error:', err);
      setSmartError(err.message);
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleIngestPatientBundle = async () => {
    if (!tokenResult) return;
    setIsIngesting(true);
    try {
      const res = await api.ingestSmartPatient({
        patient: tokenResult.patient || selectedPatientId,
        access_token: tokenResult.access_token,
        iss: discoveryConfig?.issuer || customIss
      });
      setIngestResult(res);
      setAuthStep(4);
    } catch (err) {
      console.error('Ingest error:', err);
      setSmartError(err.message);
    } finally {
      setIsIngesting(false);
    }
  };

  const copyToClipboard = (text, key) => {
    navigator.clipboard?.writeText(typeof text === 'object' ? JSON.stringify(text, null, 2) : text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const selectedPreset = presets.find(p => p.id === selectedPresetId);

  return (
    <>
      <PageTop tab="smart" lead="The steps an app takes to connect to a hospital's records, tried against public test servers. The sign-in is simulated, and no real hospital is connected.">
        <ol className="rec-chain ord-chain page-steps" data-count="4">
          {['Find the server', 'Make a secret', 'Swap it for a pass', 'Fetch the records'].map((label, i) => (
            <li key={label} data-shown={authStep > i} aria-current={authStep === i + 1 ? 'step' : undefined}><span>Step {i + 1}</span><strong>{label}</strong></li>
          ))}
        </ol>
      </PageTop>
      <div className="rec-wrap page-body">
        {smartError && (
          <div role="alert" style={{ marginBottom: '20px', padding: '12px 16px', borderRadius: '8px', background: 'var(--crimson-light)', fontSize: '15px' }}>
            <strong style={{ color: 'var(--crimson)' }}>Request failed.</strong> {smartError}
          </div>
        )}
      {/* Grid Layout: Controls & Discovery Inspector */}
      <div style={{ display: 'grid', gridTemplateColumns: '360px 1fr', gap: '24px' }}>
        {/* Left Column: Preset Selector & Launch Parameters */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* EHR Preset Card */}
          <div style={{
            background: 'var(--surface-white)',
            borderRadius: '8px',
            border: '1px solid var(--border-hairline)',
            padding: '16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <h3 style={{ 
              fontSize: '15px', 
              fontFamily: 'var(--font-mono)', 
              fontWeight: 600, 
              color: 'var(--ink-muted)', 
              margin: '0 0 12px'
            }}>
              Pick a test server
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
              {presets.map((preset) => {
                const isSelected = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    onClick={() => handlePresetChange(preset.id)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      padding: '10px 12px',
                      borderRadius: '6px',
                      border: `1.5px solid ${isSelected ? 'var(--spruce)' : 'var(--border-hairline)'}`,
                      background: isSelected ? 'var(--spruce-light)' : 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: '4px' }}>
                      <span style={{ 
                        fontSize: '14px', 
                        fontFamily: 'var(--font-sans)', 
                        fontWeight: 600, 
                        color: isSelected ? 'var(--spruce-hover)' : 'var(--ink-primary)' 
                      }}>
                        {preset.name}
                      </span>
                      <span style={{ 
                        fontSize: '13px', 
                        fontFamily: 'var(--font-mono)', 
                        padding: '2px 5px', 
                        borderRadius: '3px',
                        background: 'rgba(0,0,0,0.04)',
                        color: 'var(--ink-muted)'
                      }}>
                        {preset.auth_type}
                      </span>
                    </div>
                    <span style={{ fontSize: '13px', color: 'var(--ink-muted)', lineHeight: 1.35 }}>
                      {preset.description}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Custom Endpoint Input */}
            <div style={{ marginTop: '8px' }}>
              <label style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block', marginBottom: '4px' }}>
                Or enter another server's address
              </label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  type="text"
                  placeholder="https://fhir.hospital.org/r4"
                  value={customIss}
                  onChange={(e) => {
                    setCustomIss(e.target.value);
                    setSelectedPresetId('');
                  }}
                  style={{
                    flex: 1,
                    fontSize: '14px',
                    fontFamily: 'var(--font-mono)',
                    padding: '6px 10px',
                    borderRadius: '4px',
                    border: '1px solid var(--border-medium)',
                    outline: 'none',
                    background: 'var(--canvas-bg)'
                  }}
                />
                <button
                  onClick={() => handleRunDiscovery(customIss)}
                  disabled={!customIss || isDiscovering}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '4px',
                    background: 'var(--spruce)',
                    color: '#FFF',
                    border: 'none',
                    fontSize: '14px',
                    fontWeight: 600,
                    cursor: customIss ? 'pointer' : 'not-allowed',
                    opacity: customIss ? 1 : 0.6
                  }}
                >
                  {isDiscovering ? <RefreshCw size={12} className="spin" /> : 'Try it'}
                </button>
              </div>
            </div>
          </div>

          {/* Action Trigger Box */}
          <div style={{
            background: 'var(--surface-white)',
            borderRadius: '8px',
            border: '1px solid var(--border-hairline)',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}>
            <h3 style={{ 
              fontSize: '15px', 
              fontFamily: 'var(--font-mono)', 
              fontWeight: 600, 
              color: 'var(--ink-muted)', 
              margin: 0
            }}>
              Then connect
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                onClick={handleSimulateTokenExchange}
                disabled={isDiscovering || authStep < 2}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '9px 14px',
                  borderRadius: '6px',
                  background: authStep >= 2 ? 'var(--spruce)' : 'var(--surface-subtle)',
                  color: authStep >= 2 ? '#FFF' : 'var(--ink-muted)',
                  border: 'none',
                  fontSize: '14px',
                  fontFamily: 'var(--font-sans)',
                  fontWeight: 600,
                  cursor: authStep >= 2 ? 'pointer' : 'not-allowed',
                  transition: 'all 0.15s ease'
                }}
              >
                <KeyRound size={14} />
                <span>Get a pass</span>
              </button>

              <button
                onClick={handleIngestPatientBundle}
                disabled={isIngesting || authStep < 3}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  padding: '9px 14px',
                  borderRadius: '6px',
                  background: authStep >= 3 ? 'var(--mint)' : 'var(--surface-subtle)',
                  color: authStep >= 3 ? '#FFF' : 'var(--ink-muted)',
                  border: 'none',
                  fontSize: '14px',
                  fontFamily: 'var(--font-sans)',
                  fontWeight: 600,
                  cursor: authStep >= 3 ? 'pointer' : 'not-allowed',
                  transition: 'all 0.15s ease'
                }}
              >
                {isIngesting ? <RefreshCw size={14} className="spin" /> : <Download size={14} />}
                <span>Fetch the records</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right Column: Discovery Metadata & Handshake Inspector */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Step 2: PKCE Challenge Card */}
          {pkceData && (
            <div style={{
              background: 'var(--surface-white)',
              borderRadius: '8px',
              border: '1px solid var(--border-hairline)',
              padding: '16px 20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Cpu size={16} color="var(--spruce)" />
                  <span style={{ fontSize: '15px', fontWeight: 600, fontFamily: 'var(--font-sans)' }}>
                    The secret that protects the sign-in (PKCE)
                  </span>
                </div>
                <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--emerald)', fontWeight: 600 }}>
                  SHA-256
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div style={{ background: 'var(--canvas-bg)', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--border-hairline)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                      The secret itself (code_verifier)
                    </span>
                    <button 
                      onClick={() => copyToClipboard(pkceData.code_verifier, 'verifier')}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                    >
                      {copiedKey === 'verifier' ? <Check size={11} color="var(--emerald)" /> : <Copy size={11} color="var(--ink-muted)" />}
                    </button>
                  </div>
                  <code style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', wordBreak: 'break-all', color: 'var(--ink-primary)' }}>
                    {pkceData.code_verifier}
                  </code>
                </div>

                <div style={{ background: 'var(--canvas-bg)', padding: '10px 12px', borderRadius: '6px', border: '1px solid var(--border-hairline)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                      The scrambled copy it sends first (code_challenge)
                    </span>
                    <button 
                      onClick={() => copyToClipboard(pkceData.code_challenge, 'challenge')}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                    >
                      {copiedKey === 'challenge' ? <Check size={11} color="var(--emerald)" /> : <Copy size={11} color="var(--ink-muted)" />}
                    </button>
                  </div>
                  <code style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', wordBreak: 'break-all', color: 'var(--spruce)' }}>
                    {pkceData.code_challenge}
                  </code>
                </div>
              </div>
            </div>
          )}

          {/* Token Grant & Ingestion Result Panel */}
          {tokenResult && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              style={{
                background: 'var(--surface-white)',
                borderRadius: '8px',
                border: '1px solid var(--border-hairline)',
                padding: '16px 20px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <ShieldCheck size={16} color="var(--emerald)" />
                  <span style={{ fontSize: '15px', fontWeight: 600, fontFamily: 'var(--font-sans)' }}>
                    A pass from the simulated sign-in
                  </span>
                </div>
                <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--spruce)', fontWeight: 600 }}>
                  Expires in {tokenResult.expires_in}s
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', marginBottom: '14px' }}>
                <div style={{ background: 'var(--canvas-bg)', padding: '8px 12px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>Patient</span>
                  <span style={{ fontSize: '14px', fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--ink-primary)' }}>{tokenResult.patient}</span>
                </div>
                <div style={{ background: 'var(--canvas-bg)', padding: '8px 12px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>Type</span>
                  <span style={{ fontSize: '14px', fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--ink-primary)' }}>{tokenResult.token_type}</span>
                </div>
                <div style={{ background: 'var(--canvas-bg)', padding: '8px 12px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>Allows</span>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--emerald)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
                    {tokenResult.scope}
                  </span>
                </div>
              </div>

              <div style={{ background: 'var(--surface-dark)', padding: '10px 14px', borderRadius: '6px', color: '#FFF' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-inverse-muted)' }}>Sent with each request</span>
                  <button 
                    onClick={() => copyToClipboard(`Bearer ${tokenResult.access_token}`, 'token')}
                    style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--ink-inverse-muted)' }}
                  >
                    {copiedKey === 'token' ? <Check size={11} color="var(--mint)" /> : <Copy size={11} />}
                  </button>
                </div>
                <code style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', wordBreak: 'break-all', color: 'var(--mint)' }}>
                  Authorization: Bearer {tokenResult.access_token}
                </code>
              </div>
            </motion.div>
          )}

          {/* Hydrated Bundle Result */}
          {ingestResult && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              style={{
                background: 'var(--mint-light)',
                borderRadius: '8px',
                border: '1px solid rgba(16, 185, 129, 0.25)',
                padding: '16px 20px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <CheckCircle2 size={18} color="var(--emerald)" />
                  <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--ink-primary)' }}>
                    {ingestResult.message}
                  </span>
                </div>
                <button
                  onClick={() => setCurrentTab('dossier')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 8px',
                    borderRadius: '4px',
                    background: 'var(--emerald)',
                    color: '#FFF',
                    border: 'none',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  <span>Open the record</span>
                  <ArrowRight size={12} />
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginTop: '12px' }}>
                <div style={{ background: 'rgba(255,255,255,0.7)', padding: '8px 12px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>Fetched</span>
                  <span style={{ fontSize: '16px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--emerald)' }}>
                    {ingestResult.resourcesIngested} records
                  </span>
                </div>
                <div style={{ background: 'rgba(255,255,255,0.7)', padding: '8px 12px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>Insurance paperwork</span>
                  <span style={{ fontSize: '16px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--spruce)' }}>
                    {ingestResult.engineReEvaluation?.priorAuthReadinessScore}% ready
                  </span>
                </div>
                <div style={{ background: 'rgba(255,255,255,0.7)', padding: '8px 12px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>Map size</span>
                  <span style={{ fontSize: '16px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--azure)' }}>
                    {ingestResult.engineReEvaluation?.graphTopologyNodes} records
                  </span>
                </div>
                <div style={{ background: 'rgba(255,255,255,0.7)', padding: '8px 12px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>Safety alerts</span>
                  <span style={{ fontSize: '16px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--amber)' }}>
                    {ingestResult.engineReEvaluation?.cdsAlertsTriggered} raised
                  </span>
                </div>
              </div>
            </motion.div>
          )}

          {discoveryConfig
              ? <Raw title="What the server said about itself" data={discoveryConfig} />
              : <p style={{ fontSize: '15px', color: 'var(--ink-secondary)' }}>{isDiscovering ? 'Asking the server.' : 'Pick a test server to start.'}</p>}
        </div>
      </div>
      </div>
    </>
  );
}
