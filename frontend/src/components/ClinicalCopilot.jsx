import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Sparkles, 
  Send, 
  Share2, 
  ShieldCheck, 
  CheckCircle2, 
  Activity, 
  Layers, 
  ArrowRight, 
  ExternalLink,
  Bot,
  HelpCircle,
  FileCheck,
  Search,
  Database
} from 'lucide-react';
import PageTop, { More, words } from './PageTop';
import { api } from '../api';

const PRESET_QUERIES = [
  {
    id: "prior_auth",
    label: "Would her records meet the insurance rules for Jardiance?",
    type: "prior_auth",
    patient: "PAT-VANCE-01"
  },
  {
    id: "ckd_med_safety",
    label: "How does kidney function limit the medicines?",
    type: "ckd_med_safety",
    patient: "PAT-VANCE-01"
  },
  {
    id: "stemi_cabg",
    label: "What does it show about a heart attack and bypass?",
    type: "cabg",
    patient: "PAT-THORNE-02"
  },
  {
    id: "general_provenance",
    label: "What is in this record, and does every link work?",
    type: "general",
    patient: "PAT-VANCE-01"
  }
];

export default function ClinicalCopilot({ onSelectResource, selectedPatientId: patientId = 'PAT-VANCE-01', setSelectedPatientId }) {
  const [query, setQuery] = useState(PRESET_QUERIES[0]);
  const [customQueryText, setCustomQueryText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  // One effect asks, whoever or whatever changed. Asking from the button as well sent two
  // questions at once, and the older answer could land last.
  useEffect(() => {
    let current = true;
    setIsLoading(true);
    setFailed(false);
    setResult(null); // the last answer must not stand under a new question or patient
    setSelectedNode(null);
    api.queryClinicalCopilot(patientId, query.type, query.text || '')
      .then((res) => { if (current) setResult(res); })
      .catch((err) => { console.error("Copilot query failed:", err); if (current) setFailed(true); })
      .finally(() => { if (current) setIsLoading(false); });
    return () => { current = false; };
  }, [patientId, query]);

  const handleSelectPreset = (preset) => {
    setQuery(preset);
    setSelectedPatientId?.(preset.patient);
  };

  const handleCustomSubmit = (e) => {
    e.preventDefault();
    if (!customQueryText.trim()) return;
    setQuery({ id: "custom", type: "custom", text: customQueryText });
  };

  return (
    <>
      <PageTop tab="copilot" lead="Pick a question. The answer is built only from this patient's records, and shows every record it used. It makes no medical judgement.">
        <div className="rec-orders" role="group" aria-label="Question">
          {PRESET_QUERIES.map((q) => <button key={q.id} aria-pressed={query.id === q.id} onClick={() => handleSelectPreset(q)}>{q.label}</button>)}
        </div>
      </PageTop>
      <div className="rec-wrap page-body">
      {/* Main Workspace: 2-Column (Graph Visualization on Left, Clinical Reasoning on Right) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(380px, 1.2fr) minmax(360px, 1fr)', gap: '20px' }}>
        {/* Left Column: Visual Causal Knowledge Subgraph */}
        <div style={{
          background: '#0B2A30',
          borderRadius: '12px',
          border: '1px solid rgba(255,255,255,0.1)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 8px 30px rgba(0,0,0,0.3)',
          overflow: 'hidden'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Database size={16} color="#5EEAD4" />
              <span style={{ fontSize: '14px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#5EEAD4' }}>
                The records it followed
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{
                fontSize: '13px',
                fontFamily: 'var(--font-mono)',
                padding: '2px 8px',
                borderRadius: '4px',
                background: 'rgba(52, 211, 153, 0.15)',
                color: '#34D399',
                border: '1px solid rgba(52, 211, 153, 0.3)'
              }}>
                {result?.groundingCheck
                  ? `${result.groundingCheck.citationsResolved}/${result.groundingCheck.citationsChecked} records found`
                  : 'Not checked yet'}
              </span>
            </div>
          </div>

          {/* Interactive SVG Node-Link Knowledge Graph Canvas */}
          <div style={{
            flex: 1,
            minHeight: 0,
            position: 'relative',
            background: 'radial-gradient(circle at 50% 50%, rgba(13, 148, 136, 0.08) 0%, transparent 70%)',
            borderRadius: '8px',
            border: '1px solid rgba(255,255,255,0.06)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: 'center',
            padding: '20px'
          }}>
            {isLoading ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', color: '#94A3B8' }}>
                <Sparkles size={32} className="animate-spin" color="#0F766E" />
                <span style={{ fontSize: '14px', fontFamily: 'var(--font-mono)' }}>Following the records.</span>
              </div>
            ) : result?.nodes ? (
              <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {result.nodes.map((node, index) => {
                  const isSelected = selectedNode?.id === node.id;
                  const edge = result.edges?.[index];

                  return (
                    <div key={node.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                      <motion.div
                        whileHover={{ scale: 1.02 }}
                        onClick={() => {
                          setSelectedNode(node);
                          if (onSelectResource && node.id.includes('/')) {
                            const [type, id] = node.id.split('/');
                            onSelectResource(type, id);
                          }
                        }}
                        style={{
                          width: '100%',
                          maxWidth: '440px',
                          padding: '12px 16px',
                          borderRadius: '8px',
                          background: isSelected ? 'rgba(13, 148, 136, 0.25)' : 'rgba(255,255,255,0.04)',
                          border: isSelected ? '1px solid #5EEAD4' : '1px solid rgba(255,255,255,0.12)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                          boxShadow: isSelected ? '0 0 20px rgba(13, 148, 136, 0.3)' : 'none',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{
                            width: '24px',
                            height: '24px',
                            borderRadius: '4px',
                            background: node.type === 'Patient' ? '#0D9488' : node.type === 'Condition' ? '#EF4444' : node.type === 'Observation' ? '#0F766E' : '#5EEAD4',
                            color: '#FFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '13px',
                            fontWeight: 700
                          }}>
                            {node.type[0]}
                          </div>
                          <div>
                            <div style={{ fontSize: '15px', fontWeight: 600, color: '#F8FAFC' }}>{node.label}</div>
                            <div style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: '#94A3B8' }}>{node.id}</div>
                          </div>
                        </div>

                        <span style={{ fontSize: '13px', color: '#5EEAD4', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          Inspect <ExternalLink size={12} />
                        </span>
                      </motion.div>

                      {/* Directional Edge Indicator */}
                      {edge && index < result.nodes.length - 1 && (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '6px 0',
                          color: '#5EEAD4',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '13px'
                        }}>
                          <span style={{ height: '14px', width: '1px', background: '#0F766E', display: 'inline-block' }} />
                          <span>↳ {edge.predicate.replace(/_/g, ' ')}</span>
                          <span style={{ height: '14px', width: '1px', background: '#0F766E', display: 'inline-block' }} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

        {/* Right Column: Reasoning Synthesis & Citations */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Main Reasoning Card */}
          <div style={{
            background: '#FFF',
            borderRadius: '12px',
            border: '1px solid var(--border-medium)',
            padding: '24px',
            boxShadow: '0 8px 24px rgba(15,23,42,0.06)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={18} color="#059669" />
                <span style={{ fontSize: '14px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#059669' }}>
                  {words(result?.verdict) || (failed ? 'The answer could not be loaded. Pick a question to try again.' : "No answer yet")}
                </span>
              </div>
              {result?.groundingCheck && <span style={{
                fontSize: '13px',
                fontFamily: 'var(--font-mono)',
                background: 'rgba(16, 185, 129, 0.1)',
                color: '#059669',
                padding: '2px 8px',
                borderRadius: '4px',
                fontWeight: 600
              }}>
                {result.groundingCheck.citationsMissing?.length
                  ? `${result.groundingCheck.citationsMissing.length} record(s) missing`
                  : 'Every record it names was found'}
              </span>}
            </div>

            <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink-primary)', margin: '0 0 10px 0', lineHeight: '1.4' }}>
              {result?.thesis}
            </h3>

            {/* Step-by-Step Evidence Traversal */}
            <div style={{ marginTop: '16px' }}>
              <div style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--ink-muted)', marginBottom: '8px' }}>
                How it got there
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {result?.clinicalEvidenceChain?.map((step, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '6px',
                      background: 'var(--canvas-bg)',
                      border: '1px solid var(--border-hairline)',
                      fontSize: '14px',
                      color: 'var(--ink-primary)',
                      lineHeight: '1.5'
                    }}
                  >
                    {step}
                  </div>
                ))}
              </div>
            </div>

            {result?.unmetCriteria?.length > 0 && (
              <div style={{ marginTop: '16px', padding: '12px 14px', borderRadius: '6px', background: 'var(--amber-light)', border: '1px solid var(--amber)' }}>
                <div style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--amber)', marginBottom: '6px' }}>
                  Not shown in these records
                </div>
                {result.unmetCriteria.map((u, idx) => (
                  <div key={idx} style={{ fontSize: '14px', color: 'var(--ink-primary)', lineHeight: 1.5 }}>- {u}</div>
                ))}
              </div>
            )}

            {/* Clickable Citations */}
            {result?.citations && result.citations.length > 0 && (
              <div style={{ marginTop: '20px' }}>
                <More title={`Open the ${result.citations.length} records it used`}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {result.citations.map((c, idx) => (
                    <button
                      key={idx}
                      onClick={() => onSelectResource && onSelectResource(c.resourceType, c.resourceId)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '6px 12px',
                        borderRadius: '6px',
                        background: '#E6FFFA',
                        border: '1px solid #5EEAD4',
                        color: '#0F766E',
                        fontSize: '13px',
                        fontFamily: 'var(--font-mono)',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      <span>{c.resourceType}/{c.resourceId}</span>
                      <ExternalLink size={10} />
                    </button>
                  ))}
                </div>
                </More>
              </div>
            )}
          </div>

          {/* Custom Clinical Inquiry Input */}
          <form onSubmit={handleCustomSubmit} style={{ display: 'flex', gap: '10px' }}>
            <input
              type="text"
              value={customQueryText}
              onChange={(e) => setCustomQueryText(e.target.value)}
              placeholder="Ask your own question about this record"
              style={{
                flex: 1,
                padding: '12px 16px',
                borderRadius: '8px',
                border: '1px solid var(--border-medium)',
                fontSize: '15px',
                color: 'var(--ink-primary)',
                outline: 'none'
              }}
            />
            <button
              type="submit"
              disabled={isLoading || !customQueryText.trim()}
              style={{
                padding: '0 20px',
                borderRadius: '8px',
                background: '#0F766E',
                color: '#FFF',
                border: 'none',
                fontWeight: 600,
                cursor: !customQueryText.trim() ? 'not-allowed' : 'pointer',
                opacity: !customQueryText.trim() ? 0.6 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: '8px'
              }}
            >
              <Send size={14} />
              <span>Ask</span>
            </button>
          </form>
        </div>
      </div>
      </div>
    </>
  );
}
