import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  ShieldCheck, 
  Lock, 
  UserX, 
  Sliders, 
  Download, 
  RefreshCw, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle, 
  FileJson, 
  Layers, 
  Fingerprint,
  Calendar,
  MapPin,
  EyeOff,
  UserPlus
} from 'lucide-react';
import PageTop, { Raw } from './PageTop';
import { api } from '../api';

export default function PrivacySandbox({ onSelectResource, onImportSuccess, selectedPatientId: patientId = 'PAT-VANCE-01' }) {
  const [activeTab, setActiveTab] = useState('safe_harbor'); // 'safe_harbor' | 'synthetic_twin'
  const [shiftDays, setShiftDays] = useState(-42);
  const [epsilon, setEpsilon] = useState(1.0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [deidResult, setDeidResult] = useState(null);
  const [twinResult, setTwinResult] = useState(null);
  const [instantiateSuccess, setInstantiateSuccess] = useState(false);

  const handleDeidentify = async () => {
    setIsProcessing(true);
    try {
      const res = await api.deidentifyPatient(patientId, shiftDays);
      setDeidResult(res);
    } catch (err) {
      console.error('Deidentification error:', err);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGenerateTwin = async (persist = false) => {
    setIsProcessing(true);
    setInstantiateSuccess(false);
    try {
      const res = await api.generateSyntheticTwin(patientId, epsilon, persist);
      setTwinResult(res);
      if (persist) {
        setInstantiateSuccess(true);
        if (onImportSuccess && res?.diffSummary?.twinId) {
          onImportSuccess(res.diffSummary.twinId);
        }
      }
    } catch (err) {
      console.error('Twin generation error:', err);
    } finally {
      setIsProcessing(false);
    }
  };

  // Run initial deid on mount
  React.useEffect(() => {
    handleDeidentify();
  }, [patientId]);

  return (
    <>
      <PageTop tab="privacy" lead="Removes the names, contact details and identifiers it can find in a record, and shifts its dates. This is a prototype, not a certified tool.">
        <div className="rec-orders" role="group" aria-label="What to make">
          <button aria-pressed={activeTab === 'safe_harbor'} onClick={() => { setActiveTab('safe_harbor'); handleDeidentify(); }}>Remove identifiers</button>
          <button aria-pressed={activeTab === 'synthetic_twin'} onClick={() => { setActiveTab('synthetic_twin'); handleGenerateTwin(false); }}>Make a similar patient</button>
        </div>
      </PageTop>
      <div className="rec-wrap page-body">
      {/* Tab 1: Safe Harbor Mode */}
      {activeTab === 'safe_harbor' && (
        <div>
          {/* Controls & Privacy Metrics */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr)', gap: '20px', alignItems: 'start', marginBottom: '28px' }}>
            {/* Date Shift Slider Card */}
            <div style={{
              background: '#FFF',
              borderRadius: '12px',
              border: '1px solid var(--border-medium)',
              padding: '20px',
              boxShadow: '0 4px 16px rgba(15,23,42,0.04)'
            }}>
              <h3 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 12px 0', color: 'var(--ink-primary)' }}>
                Move the dates
              </h3>
              <p style={{ fontSize: '14px', color: 'var(--ink-secondary)', margin: '0 0 16px 0' }}>
                Every date moves by the same number of days, so the gaps between visits stay the same.
              </p>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ fontSize: '14px', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>Move by</span>
                <span style={{ fontSize: '15px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#059669' }}>
                  {shiftDays > 0 ? `+${shiftDays}` : shiftDays} days
                </span>
              </div>

              <input
                type="range"
                min="-180"
                max="180"
                value={shiftDays}
                onChange={(e) => setShiftDays(Number(e.target.value))}
                onMouseUp={handleDeidentify}
                onTouchEnd={handleDeidentify}
                style={{ width: '100%', cursor: 'pointer' }}
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: 'var(--ink-muted)', marginTop: '4px' }}>
                <span>-180 days</span>
                <span>0 (original)</span>
                <span>+180 days</span>
              </div>
            </div>

            {/* Empirical Risk Assessment Metrics */}
            <div style={{
              background: '#FFF',
              borderRadius: '12px',
              border: '1px solid var(--border-medium)',
              padding: '20px',
              boxShadow: '0 4px 16px rgba(15,23,42,0.04)'
            }}>
              <h3 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 12px 0', color: 'var(--ink-primary)' }}>
                What was removed
              </h3>

              {/* The engine returns no k-anonymity or risk figure, so none is shown. */}
              <div style={{ padding: '12px', borderRadius: '8px', background: 'var(--canvas-bg)', border: '1px solid var(--border-hairline)', marginBottom: '16px' }}>
                <div style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>Chance of working out who it is</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink-primary)', fontFamily: 'var(--font-mono)' }}>
                  {deidResult?.metrics?.reidentificationRisk ?? 'Not calculated'}
                </div>
                {deidResult?.metrics?.limits && (
                  <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', marginTop: '6px', lineHeight: 1.4 }}>{deidResult.metrics.limits}</div>
                )}
              </div>

              {/* 18 Identifiers Checklist Preview */}
              <div style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--ink-muted)', marginBottom: '8px' }}>
                The 18 kinds of identifier in the US privacy rule
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '260px', overflowY: 'auto' }}>
                {deidResult?.metrics?.hipaaSafeHarborChecklist?.map((item, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', borderRadius: '4px', background: 'var(--canvas-bg)', fontSize: '13px' }}>
                    <span style={{ color: 'var(--ink-primary)' }}>{item.identifier}</span>
                    {item.status === 'HANDLED_BY_THIS_PROTOTYPE' ? (
                      <span title={item.note} style={{ color: '#059669', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={12} /> Handled
                      </span>
                    ) : (
                      <span title={item.note} style={{ color: 'var(--ink-muted)', fontWeight: 600 }}>Not checked</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {deidResult && <Raw title={`The whole record after removal (${deidResult.metrics?.pseudonymId})`} data={deidResult.deidentifiedBundle} />}
        </div>
      )}

      {/* Tab 2: a copy of the patient with random noise */}
      {activeTab === 'synthetic_twin' && (
        <div>
          {/* Controls & Noise Calibration */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr)', gap: '20px', alignItems: 'start', marginBottom: '28px' }}>
            <div style={{
              background: '#FFF',
              borderRadius: '12px',
              border: '1px solid var(--border-medium)',
              padding: '20px',
              boxShadow: '0 4px 16px rgba(15,23,42,0.04)'
            }}>
              <h3 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 12px 0', color: 'var(--ink-primary)' }}>
                How much noise to add (ε)
              </h3>
              <p style={{ fontSize: '14px', color: 'var(--ink-secondary)', margin: '0 0 16px 0' }}>
                Adds random noise to HbA1c, eGFR and creatinine. A lower setting adds more. This makes a sample patient; it does not guarantee privacy.
              </p>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ fontSize: '14px', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>Noise setting (ε):</span>
                <span style={{ fontSize: '15px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#0F766E' }}>
                  ε = {epsilon}
                </span>
              </div>

              <input
                type="range"
                min="0.1"
                max="2.0"
                step="0.1"
                value={epsilon}
                onChange={(e) => setEpsilon(Number(e.target.value))}
                onMouseUp={() => handleGenerateTwin(false)}
                onTouchEnd={() => handleGenerateTwin(false)}
                style={{ width: '100%', cursor: 'pointer' }}
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: 'var(--ink-muted)', marginTop: '4px' }}>
                <span>ε = 0.1 (most noise)</span>
                <span>ε = 1.0</span>
                <span>ε = 2.0 (least noise)</span>
              </div>
            </div>

            {/* Statistical Perturbations Card */}
            <div style={{
              background: '#FFF',
              borderRadius: '12px',
              border: '1px solid var(--border-medium)',
              padding: '20px',
              boxShadow: '0 4px 16px rgba(15,23,42,0.04)'
            }}>
              <h3 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 12px 0', color: 'var(--ink-primary)' }}>
                Noise added
              </h3>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                <div style={{ padding: '8px 12px', borderRadius: '6px', background: 'var(--canvas-bg)', display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>Blood sugar (HbA1c) change</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#0F766E' }}>
                    {twinResult?.diffSummary?.appliedPerturbations?.hba1cDelta}
                  </span>
                </div>
                <div style={{ padding: '8px 12px', borderRadius: '6px', background: 'var(--canvas-bg)', display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>Kidney function (eGFR) change</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#0F766E' }}>
                    {twinResult?.diffSummary?.appliedPerturbations?.egfrDelta}
                  </span>
                </div>
                <div style={{ padding: '8px 12px', borderRadius: '6px', background: 'var(--canvas-bg)', display: 'flex', justifyContent: 'space-between', fontSize: '14px' }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>Creatinine change</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#0F766E' }}>
                    {twinResult?.diffSummary?.appliedPerturbations?.creatinineDelta}
                  </span>
                </div>
              </div>

              {/* Action: Instantiate into Live Cohort */}
              <button
                onClick={() => handleGenerateTwin(true)}
                disabled={isProcessing}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '8px',
                  background: instantiateSuccess ? '#10B981' : '#0F766E',
                  color: '#FFF',
                  border: 'none',
                  fontSize: '15px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 14px rgba(13, 148, 136, 0.35)',
                  transition: 'all 0.15s ease'
                }}
              >
                <UserPlus size={16} />
                {instantiateSuccess ? 'Added to the patients' : 'Add this patient to HealthGraph'}
              </button>
            </div>
          </div>

          {twinResult && <Raw title={`The whole made-up record (${twinResult.diffSummary?.twinId})`} data={twinResult.syntheticTwinBundle} />}
        </div>
      )}
      </div>
    </>
  );
}
