import { useEffect, useState } from 'react';
import { FlaskConical, RotateCcw, Loader2, AlertTriangle } from 'lucide-react';
import { api } from '../api';
import { setRecordEdited, useRecordEdited } from '../editedRecord';
import { editableFacts } from '../editable';

/**
 * Lets a visitor change one fact in the patient's record and watch every
 * verdict follow. It is the only honest way to show that the answers are
 * computed rather than written in advance: a stranger changes the input.
 */

const SEVERITY_COLOURS = {
  CRITICAL: 'var(--crimson)',
  WARNING: 'var(--amber)',
  INFO: 'var(--spruce)',
};

export default function WhatIfPanel({ patientId, patientName, onChanged }) {
  const [facts, setFacts] = useState(null); // what this patient's record holds, so nothing else is offered
  const [egfr, setEgfr] = useState(null);
  const [hba1c, setHba1c] = useState(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  // Held outside this component: an edit changes the records every screen
  // reads, so the flag has to outlive this panel being unmounted.
  const dirty = useRecordEdited();

  useEffect(() => {
    let current = true;
    Promise.all([api.getPatientDossier(patientId), api.getPatientPgxProfile(patientId)]).then(([dossier, genes]) => {
      if (!current) return;
      const found = editableFacts(dossier, genes);
      setFacts(found);
      setEgfr(found.egfr);
      setHba1c(found.hba1c);
    }).catch(() => current && setError('This record could not be loaded, so it cannot be edited.'));
    return () => { current = false; };
  }, [patientId, version]);

  // An answer about the last patient must not stand under this one.
  useEffect(() => { setFacts(null); setEgfr(null); setHba1c(null); setResult(null); setError(null); }, [patientId]);

  const apply = async (body, label) => {
    setBusy(true);
    setError(null);
    try {
      const payload = await api.applyWhatIf({ patient_id: patientId, ...body });
      setResult({ ...payload, label });
      if (payload.changed) setRecordEdited(true);
      setVersion((n) => n + 1);
      if (onChanged) onChanged();
    } catch (err) {
      setError(err?.message || 'The change could not be applied.');
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.resetBundle();
      setResult(null);
      setRecordEdited(false);
      setVersion((n) => n + 1);
      if (onChanged) onChanged();
    } catch (err) {
      setError(err?.message || 'The records could not be restored.');
    } finally {
      setBusy(false);
    }
  };

  const button = (text, onClick, tone = 'neutral') => (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      style={{
        padding: '7px 12px',
        borderRadius: '6px',
        border: `1px solid ${tone === 'primary' ? 'var(--spruce)' : 'var(--border-hairline)'}`,
        background: tone === 'primary' ? 'var(--spruce-light)' : 'var(--surface-base)',
        color: tone === 'primary' ? 'var(--spruce)' : 'var(--ink-primary)',
        fontSize: '16px',
        fontWeight: 600,
        cursor: busy ? 'default' : 'pointer',
        opacity: busy ? 0.6 : 1,
      }}
    >
      {text}
    </button>
  );

  return (
    <div style={{
      background: 'var(--surface-raised)',
      border: `1px solid ${dirty ? 'var(--amber)' : 'var(--border-hairline)'}`,
      borderRadius: '10px',
      padding: '16px 18px',
      marginBottom: '18px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <FlaskConical size={16} style={{ color: 'var(--spruce)' }} aria-hidden />
        <span style={{ fontSize: '15px', fontWeight: 700, color: 'var(--ink-primary)' }}>
          Edit the record
        </span>
        {dirty && (
          <span style={{
            fontSize: '15px', fontFamily: 'var(--font-mono)', padding: '2px 8px',
            borderRadius: '9999px', background: 'var(--amber-light)', color: 'var(--amber)',
          }}>
            Record edited
          </span>
        )}
        <span style={{ flex: 1 }} />
        {dirty && (
          <button
            type="button"
            onClick={reset}
            disabled={busy}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 11px',
              borderRadius: '6px', border: '1px solid var(--border-hairline)',
              background: 'var(--surface-base)', color: 'var(--ink-primary)',
              fontSize: '15px', fontWeight: 600, cursor: busy ? 'default' : 'pointer',
            }}
          >
            <RotateCcw size={13} aria-hidden /> Put the record back
          </button>
        )}
      </div>

      <p style={{ fontSize: '16px', color: 'var(--ink-secondary)', lineHeight: 1.5, margin: '8px 0 14px 0' }}>
        Change a fact in {patientName || 'this patient'}&rsquo;s record and every screen recomputes from the changed
        record. Nothing here is pre-written, so you can check that for yourself.
      </p>

      {facts && !Object.values(facts).some((fact) => fact !== null && fact !== false) && (
        <p style={{ fontSize: '16px', color: 'var(--ink-primary)', margin: 0 }}>
          This record has no kidney, blood sugar or CYP2C19 result, and no diabetes or metformin, so there is nothing to
          change here. Choose Eleanor Vance at the top to try it.
        </p>
      )}

      <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
        {egfr !== null && <div style={{ flex: '1 1 240px' }}>
          <label htmlFor="whatif-egfr" style={{ fontSize: '15px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
            Kidney function (eGFR): {egfr}
          </label>
          <input
            id="whatif-egfr"
            type="range"
            className="whatif-range"
            min="8"
            max={Math.max(120, facts?.egfr ?? 0)}
            step="1"
            value={egfr}
            onChange={(e) => setEgfr(Number(e.target.value))}
            disabled={busy}
            style={{ width: '100%', marginTop: '6px' }}
          />
          <div style={{ marginTop: '6px' }}>
            {button(`Set the latest result to ${egfr}`, () => apply({ egfr }, `eGFR ${egfr}`), 'primary')}
          </div>
        </div>}

        {hba1c !== null && <div style={{ flex: '1 1 240px' }}>
          <label htmlFor="whatif-a1c" style={{ fontSize: '15px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
            Blood sugar (HbA1c): {hba1c.toFixed(1)}%
          </label>
          <input
            id="whatif-a1c"
            type="range"
            className="whatif-range"
            min="5"
            max="14"
            step="0.1"
            value={hba1c}
            onChange={(e) => setHba1c(Number(e.target.value))}
            disabled={busy}
            style={{ width: '100%', marginTop: '6px' }}
          />
          <div style={{ marginTop: '6px' }}>
            {button(`Set the latest result to ${hba1c.toFixed(1)}%`, () => apply({ hba1c }, `HbA1c ${hba1c}`), 'primary')}
          </div>
        </div>}
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '14px' }}>
        {facts?.cyp2c19 && button('Delete the CYP2C19 genetic result', () => apply({ remove_genes: ['CYP2C19'] }, 'CYP2C19 removed'))}
        {facts?.diabetes && button('Delete the diabetes diagnosis', () => apply({ remove_conditions: ['E11'] }, 'diabetes removed'))}
        {facts?.metformin && button('Delete the metformin prescription', () => apply({ remove_medications: ['metformin'] }, 'metformin removed'))}
      </div>

      {busy && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '7px', marginTop: '12px', fontSize: '16px', color: 'var(--ink-secondary)' }}>
          <Loader2 size={14} className="hg-spin" aria-hidden /> Recomputing every rule from the changed record…
        </div>
      )}

      {error && (
        <div role="alert" style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '7px', background: 'var(--crimson-light)', color: 'var(--crimson)', fontSize: '16px' }}>
          {error}
        </div>
      )}

      {result && !busy && (
        <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border-hairline)' }}>
          {result.changes.map((change) => (
            <div key={change} style={{ fontSize: '16px', color: 'var(--ink-primary)', marginBottom: '4px' }}>
              {change}
            </div>
          ))}
          <div style={{ fontSize: '15px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', margin: '10px 0 6px 0' }}>
            Rules now firing: {result.alertCount}
          </div>
          {result.alerts.length === 0 && (
            <div style={{ fontSize: '16px', color: 'var(--ink-secondary)' }}>
              No rule fires on this record any more.
            </div>
          )}
          {result.alerts.map((alert) => (
            <div key={alert.id} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', marginBottom: '7px' }}>
              <AlertTriangle size={13} style={{ color: SEVERITY_COLOURS[alert.severity] || 'var(--ink-muted)', flexShrink: 0, marginTop: '3px' }} aria-hidden />
              <div>
                <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--ink-primary)' }}>{alert.title}</div>
                <div style={{ fontSize: '15px', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>{alert.summary}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
