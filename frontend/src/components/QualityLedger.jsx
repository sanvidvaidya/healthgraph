import React, { useState, useEffect } from 'react';
import { 
  ShieldAlert, 
  CheckCircle2, 
  AlertTriangle, 
  AlertCircle, 
  ArrowRight, 
  RefreshCw,
  ZapOff,
  Crosshair,
  ExternalLink,
  Search,
  Award,
  Printer,
  X,
  FileCheck
} from 'lucide-react';
import PageTop, { More, words } from './PageTop';
import { api } from '../api';

export default function QualityLedger({ onSelectResource }) {
  const [audit, setAudit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [dimensionFilter, setDimensionFilter] = useState('ALL');
  const [isReportOpen, setIsReportOpen] = useState(false);
  // The record behind the first dangling reference; the hero panel used to type its drug name in.
  const [danglingSource, setDanglingSource] = useState(null);

  useEffect(() => {
    async function load() {
      try {
        const data = await api.getQualityAudit();
        setAudit(data);
        const first = (data.findings || []).find(
          (f) => f.dimension === 'Referential Integrity' && f.rawEvidence?.targetKey
        );
        if (first) {
          try {
            setDanglingSource(await api.getFhirResource(first.resourceType, first.resourceId));
          } catch (err) {
            console.error('Failed to load the dangling-reference source record:', err);
          }
        }
      } catch (err) {
        console.error('Failed to load quality audit:', err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading || !audit) return <PageTop tab="quality" lead="Checking the sample records." />;

  const metrics = audit.dimensions || {};
  const badgeFor = (status) => (status === 'PASSED' ? 'badge-ok' : status === 'ERROR' ? 'badge-error' : 'badge-warn');
  const findings = audit.findings || [];
  const readiness = audit.heuristicReadinessIndicator || {};
  const dangling = findings.find(
    (f) => f.dimension === 'Referential Integrity' && f.rawEvidence?.targetKey
  );
  const danglingLabel =
    danglingSource?.medicationCodeableConcept?.text ||
    danglingSource?.medicationCodeableConcept?.coding?.[0]?.display ||
    danglingSource?.code?.text ||
    null;
  // The audit already validated every record; this is its verdict, not a label.
  const danglingHasStructuralError = dangling && findings.some(
    (f) => f.resourceKey === dangling.resourceKey && f.severity === 'ERROR' && f.dimension !== 'Referential Integrity'
  );

  const filteredFindings = findings.filter((f) => {
    if (severityFilter !== 'ALL' && f.severity !== severityFilter) return false;
    if (dimensionFilter !== 'ALL' && f.dimension !== dimensionFilter) return false;
    return true;
  });

  return (
    <>
      <PageTop tab="quality" lead="An automatic check of the sample records for broken links, missing details, impossible dates and duplicates. Some faults were planted on purpose.">
        <p className="page-note"><strong>Overall score: {readiness.score ?? 'Not returned'}{readiness.score != null && '%'}.</strong> How it is weighted: {readiness.weights}.</p>
        <div className="rec-orders"><button onClick={() => setIsReportOpen(true)}>Open the printable report</button></div>
      </PageTop>
      <div className="rec-wrap page-body">
      {/* 2. Visual Failure Fracture Diagram (Hero Forensic Inspection) */}
      {!dangling && (
        <div style={{ marginBottom: '40px', padding: '18px 22px', border: '1px solid var(--border-hairline)', borderRadius: '8px', fontSize: '15px', color: 'var(--ink-secondary)' }}>
          The audit reports no dangling references in this repository.
        </div>
      )}
      {dangling && (
      <div style={{
        marginBottom: '40px',
        padding: '24px 28px',
        background: 'linear-gradient(180deg, rgba(254, 242, 242, 0.6) 0%, rgba(255, 255, 255, 0.95) 100%)',
        border: '1px solid rgba(220, 38, 38, 0.25)',
        borderRadius: '8px',
        position: 'relative',
        overflow: 'hidden'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ 
              width: '8px', 
              height: '8px', 
              borderRadius: '50%', 
              background: 'var(--crimson)', 
              boxShadow: '0 0 8px rgba(220, 38, 38, 0.6)' 
            }} />
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 700, color: 'var(--crimson)' }}>
              The most serious fault: a link that leads nowhere
            </span>
          </div>
          <span className="badge badge-error" style={{ fontSize: '13px', fontFamily: 'var(--font-mono)' }}>
            Error
          </span>
        </div>

        {/* Spatial Fracture Machine Diagram */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(280px, 1.2fr) minmax(200px, 1fr) minmax(280px, 1.2fr)',
          alignItems: 'center',
          gap: '16px',
          padding: '20px 16px',
          background: 'rgba(255, 255, 255, 0.85)',
          borderRadius: '6px',
          border: '1px solid rgba(220, 38, 38, 0.15)'
        }}>
          {/* Source Valid Resource */}
          <div 
            style={{ 
              padding: '16px', 
              background: '#FFFFFF', 
              borderRadius: '6px', 
              border: '1px solid var(--border-medium)',
              boxShadow: 'var(--shadow-subtle)',
              cursor: 'pointer',
              transition: 'border-color 0.15s ease'
            }}
            onClick={() => onSelectResource(dangling.resourceType, dangling.resourceId)}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span className="badge badge-neutral" style={{ fontSize: '13px', fontWeight: 600 }}>
                {dangling.resourceType}
              </span>
              <span style={{ fontSize: '13px', color: danglingHasStructuralError ? 'var(--crimson)' : 'var(--emerald)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                {danglingHasStructuralError ? 'Has a structural error' : 'Looks fine on its own'}
              </span>
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '14px', fontWeight: 700, color: 'var(--ink-primary)' }}>
              {dangling.resourceId}
            </div>
            <div style={{ fontSize: '14px', color: 'var(--ink-secondary)', marginTop: '4px' }}>
              {danglingLabel || 'No display text on this record'}
            </div>
            <div style={{
              marginTop: '10px',
              padding: '6px 8px',
              background: 'var(--surface-recessed)',
              borderRadius: '4px',
              fontFamily: 'var(--font-mono)',
              fontSize: '13px',
              color: 'var(--crimson)',
              borderLeft: '3px solid var(--crimson)'
            }}>
              {dangling.rawEvidence.path}.reference: "{dangling.rawEvidence.targetKey}"
            </div>
          </div>

          {/* Fracture Conduit Connector */}
          <div style={{ textAlign: 'center', position: 'relative', padding: '0 8px' }}>
            <div style={{
              height: '2px',
              width: '100%',
              background: 'repeating-linear-gradient(90deg, #DC2626 0, #DC2626 6px, transparent 6px, transparent 12px)',
              position: 'relative',
              margin: '14px 0'
            }}>
              <div style={{
                position: 'absolute',
                top: '-12px',
                left: '50%',
                transform: 'translateX(-50%)',
                background: '#FEF2F2',
                border: '1px solid #DC2626',
                borderRadius: '50%',
                width: '24px',
                height: '24px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#DC2626'
              }}>
                <ZapOff size={13} />
              </div>
            </div>
            <div style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '13px',
              fontWeight: 700,
              color: 'var(--crimson)'
            }}>
              Link broken
            </div>
            <div style={{ fontSize: '13px', color: 'var(--ink-muted)', marginTop: '2px' }}>
              No record with this ID
            </div>
          </div>

          {/* Unresolved Ghost Target Node */}
          <div style={{
            padding: '16px',
            background: 'rgba(254, 242, 242, 0.7)',
            borderRadius: '6px',
            border: '1px dashed #DC2626',
            position: 'relative'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span className="badge badge-error" style={{ fontSize: '13px', fontWeight: 700 }}>
                Missing
              </span>
              <span style={{ fontSize: '13px', color: 'var(--crimson)', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                Not found
              </span>
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '14px', fontWeight: 700, color: 'var(--crimson)' }}>
              {dangling.rawEvidence.targetKey}
            </div>
            <div style={{ fontSize: '14px', color: 'var(--ink-secondary)', marginTop: '4px' }}>
              {dangling.rawEvidence.targetKey.split('/')[0]} record is not in the sample data
            </div>
            <div style={{
              marginTop: '10px',
              fontSize: '13px',
              color: 'var(--ink-muted)',
              lineHeight: 1.3
            }}>
              {dangling.rawEvidence.path === 'requester'
                ? 'The prescription has no doctor anyone can check.'
                : `The ${dangling.rawEvidence.path} pointer leads nowhere.`}
            </div>
          </div>
        </div>

        {/* Diagnostic Rationale Callout */}
        <div style={{
          marginTop: '16px',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '12px',
          fontSize: '14px',
          color: 'var(--ink-secondary)',
          lineHeight: 1.45
        }}>
          <AlertCircle size={16} style={{ color: 'var(--crimson)', flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong style={{ color: 'var(--ink-primary)' }}>Why this is easy to miss:</strong> A check of the record on its own 
            passes because <code style={{ fontFamily: 'var(--font-mono)', fontSize: '13px' }}>{dangling.rawEvidence.path}.reference</code> is a well-formed piece of text. Only looking up the ID shows that nothing is there.
          </div>
        </div>
      </div>
      )}

      {/* 3. Hairline Instrument Gauge Strip (Replaces bulky card grid) */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(4, 1fr)',
        gap: '0',
        marginBottom: '36px',
        background: 'var(--surface-white)',
        border: '1px solid var(--border-hairline)',
        borderRadius: '6px',
        overflow: 'hidden'
      }}>
        {/* Gauge 1: Referential Integrity */}
        <div style={{ padding: '18px 20px', borderRight: '1px solid var(--border-hairline)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)' }}>
              Referential Integrity
            </span>
            <span className={`badge ${metrics.referentialIntegrity?.percentage >= 98 ? 'badge-ok' : 'badge-warn'}`} style={{ fontSize: '13px' }}>
              {metrics.referentialIntegrity?.percentage}%
            </span>
          </div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '26px', fontWeight: 700, color: 'var(--ink-primary)' }}>
            {metrics.referentialIntegrity?.resolvedReferences} / {metrics.referentialIntegrity?.totalReferences}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--amber)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {metrics.referentialIntegrity?.danglingReferences ?? '--'} broken reference(s), planted in the sample on purpose
          </div>
        </div>

        {/* Gauge 2: Structural Validity */}
        <div style={{ padding: '18px 20px', borderRight: '1px solid var(--border-hairline)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)' }}>
              Structural Validity
            </span>
            <span className={`badge ${badgeFor(metrics.structuralValidity?.status)}`} style={{ fontSize: '13px' }}>
              {metrics.structuralValidity?.percentage ?? '--'}%
            </span>
          </div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '26px', fontWeight: 700, color: metrics.structuralValidity?.invalidResources ? 'var(--ink-primary)' : 'var(--emerald)' }}>
            {metrics.structuralValidity?.validResources ?? '--'} / {metrics.structuralValidity?.totalResources ?? '--'}
          </div>
          {/* Green only when there are no errors. */}
          <div style={{ fontSize: '13px', color: metrics.structuralValidity?.invalidResources ? 'var(--crimson)' : 'var(--emerald)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {metrics.structuralValidity?.invalidResources ?? '--'} record(s) with a structural error
          </div>
        </div>

        {/* Gauge 3: Temporal Consistency */}
        <div style={{ padding: '18px 20px', borderRight: '1px solid var(--border-hairline)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)' }}>
              Temporal Consistency
            </span>
            <span className={`badge ${badgeFor(metrics.temporalConsistency?.status)}`} style={{ fontSize: '13px' }}>
              {metrics.temporalConsistency?.clashes ?? '--'} clash(es)
            </span>
          </div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '26px', fontWeight: 700, color: 'var(--ink-primary)' }}>
            {metrics.temporalConsistency?.percentage ?? '--'}%
          </div>
          <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            Observations within encounter bounds
          </div>
        </div>

        {/* Gauge 4: Terminology Adoption */}
        <div style={{ padding: '18px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)' }}>
              Terminology Standards
            </span>
            <span className={`badge ${badgeFor(metrics.terminologyQuality?.status)}`} style={{ fontSize: '13px' }}>
              {metrics.terminologyQuality?.percentage ?? '--'}%
            </span>
          </div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '26px', fontWeight: 700, color: 'var(--spruce)' }}>
            {metrics.terminologyQuality?.standardCodedElements ?? '--'} / {metrics.terminologyQuality?.totalCodedElements ?? '--'}
          </div>
          <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            Canonical LOINC / SNOMED CT / RxNorm
          </div>
        </div>
      </div>

      <More title={`Everything it found (${findings.length})`}>
      {/* 4. Open Findings Ledger (Canvas Table) */}
      <div style={{ marginTop: '24px' }}>
        <div style={{ 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center', 
          marginBottom: '16px',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '22px', fontWeight: 400, margin: 0, color: 'var(--ink-primary)' }}>
                Everything it found
              </h2>
              <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)', fontSize: '13px' }}>
                {filteredFindings.length} {filteredFindings.length === 1 ? 'finding' : 'findings'}
              </span>
            </div>
            <div style={{ fontSize: '14px', color: 'var(--ink-muted)', marginTop: '2px' }}>
              Pick a row to open the record.
            </div>
          </div>

          {/* Severity & Dimension Filters */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', marginRight: '4px' }}>
              Show
            </span>
            {['ALL', 'ERROR', 'WARNING', 'INFORMATION'].map((sev) => {
              const count = sev === 'ALL' ? findings.length : findings.filter(f => f.severity === sev).length;
              return (
                <button
                  key={sev}
                  onClick={() => setSeverityFilter(sev)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '4px',
                    fontSize: '13px',
                    fontFamily: 'var(--font-mono)',
                    background: severityFilter === sev ? 'var(--surface-recessed)' : 'transparent',
                    border: severityFilter === sev ? '1px solid var(--ink-secondary)' : '1px solid var(--border-hairline)',
                    color: severityFilter === sev ? 'var(--ink-primary)' : 'var(--ink-muted)',
                    cursor: 'pointer',
                    fontWeight: severityFilter === sev ? 600 : 400
                  }}
                >
                  {words(sev)} <span style={{ opacity: 0.6 }}>({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Table Rendering */}
        <table className="open-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th style={{ width: '110px' }}>Severity</th>
              <th style={{ width: '150px' }}>Check</th>
              <th style={{ width: '220px' }}>Record</th>
              <th>What was found</th>
              <th style={{ width: '90px', textAlign: 'right' }}>Open</th>
            </tr>
          </thead>
          <tbody>
            {filteredFindings.length === 0 ? (
              <tr>
                <td colSpan="5" style={{ padding: '40px', textAlign: 'center', color: 'var(--ink-muted)', fontFamily: 'var(--font-mono)', fontSize: '14px' }}>
                  No audit findings match the active severity filter.
                </td>
              </tr>
            ) : (
              filteredFindings.map((f, i) => (
                <tr 
                  key={i}
                  onClick={() => onSelectResource(f.resourceType, f.resourceId)}
                  style={{ cursor: 'pointer' }}
                >
                  <td style={{ verticalAlign: 'top', paddingTop: '14px' }}>
                    <span className={`badge ${f.severity === 'ERROR' ? 'badge-error' : f.severity === 'WARNING' ? 'badge-warn' : 'badge-info'}`}>
                      {words(f.severity)}
                    </span>
                  </td>
                  <td style={{ verticalAlign: 'top', paddingTop: '14px', fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-secondary)' }}>
                    {f.dimension}
                  </td>
                  <td style={{ verticalAlign: 'top', paddingTop: '14px' }}>
                    <code style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 600, color: 'var(--spruce)' }}>
                      {f.resourceKey}
                    </code>
                  </td>
                  <td style={{ verticalAlign: 'top', paddingTop: '12px', paddingBottom: '14px' }}>
                    <div style={{ fontWeight: 600, fontSize: '15px', color: 'var(--ink-primary)', marginBottom: '3px' }}>
                      {f.summary}
                    </div>
                    <div style={{ fontSize: '14px', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                      <strong style={{ color: 'var(--ink-primary)' }}>Why it matters:</strong> {f.clinicalImpact}
                    </div>
                    {f.remediation && (
                      <div style={{ fontSize: '13px', color: 'var(--spruce)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
                        Fix: {f.remediation}
                      </div>
                    )}
                  </td>
                  <td style={{ verticalAlign: 'top', paddingTop: '14px', textAlign: 'right' }}>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectResource(f.resourceType, f.resourceId);
                      }}
                      className="badge badge-neutral"
                      style={{ padding: '4px 8px', fontSize: '13px', cursor: 'pointer' }}
                    >
                      Inspect <ArrowRight size={10} style={{ marginLeft: '2px' }} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      </More>

      {/* Printable summary of the audit above */}
      {isReportOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(5px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          zIndex: 9999
        }}>
          <div style={{
            background: '#FFFFFF',
            border: '2px solid #1B454C',
            borderRadius: '10px',
            maxWidth: '760px',
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '36px',
            position: 'relative',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)'
          }}>
            <button
              onClick={() => setIsReportOpen(false)}
              style={{
                position: 'absolute',
                top: '18px',
                right: '18px',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--ink-secondary)'
              }}
            >
              <X size={20} />
            </button>

            {/* Report header */}
            <div style={{ textAlign: 'center', borderBottom: '2px solid var(--border-medium)', paddingBottom: '20px', marginBottom: '24px' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--spruce)', fontFamily: 'var(--font-mono)', fontSize: '13px', marginBottom: '6px' }}>
                <Award size={18} />
                <span>Data quality report</span>
              </div>
              <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '28px', color: 'var(--ink-primary)', margin: '4px 0 8px 0' }}>
                What the audit found in the loaded records
              </h2>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)' }}>
                Generated {new Date().toLocaleDateString()} • synthetic data • not a certification
              </div>
            </div>

            {/* Executive Certification Summary */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '16px 20px',
              background: 'rgba(45, 212, 191, 0.08)',
              border: '1px solid rgba(45, 212, 191, 0.25)',
              borderRadius: '8px',
              marginBottom: '24px'
            }}>
              <div>
                <div style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--spruce)', fontWeight: 600 }}>Weighted score</div>
                <div style={{ fontSize: '22px', fontWeight: 700, color: 'var(--ink-primary)' }}>{readiness.score ?? '--'}%</div>
                <div style={{ fontSize: '14px', color: 'var(--ink-secondary)', marginTop: '2px' }}>{`${metrics.structuralValidity?.validResources ?? '--'} of ${metrics.structuralValidity?.totalResources ?? '--'} resources pass the structural check`}</div>
              </div>
              <div style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)' }}>
                <div>Checked against a subset of HL7 FHIR R4</div>
              </div>
            </div>

            {/* One row per audit dimension, straight from the engine */}
            <div style={{ marginBottom: '24px' }}>
              <h4 style={{ fontSize: '15px', fontFamily: 'var(--font-mono)', color: 'var(--ink-secondary)', marginBottom: '12px' }}>
                Result of each check
              </h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '8px' }}>
                {Object.values(metrics).map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: 'var(--surface-recessed)',
                      borderRadius: '4px',
                      fontSize: '14px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {item.status === 'PASSED'
                        ? <CheckCircle2 size={13} color="var(--emerald)" />
                        : <AlertTriangle size={13} color="var(--amber)" />}
                      <span style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>{item.dimension}</span>
                    </div>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: item.status === 'PASSED' ? 'var(--spruce)' : 'var(--amber)', fontWeight: 600 }}>
                      {words(item.status)}{item.percentage != null ? ` (${item.percentage}%)` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* The engine's own caveat */}
            <div style={{
              padding: '14px',
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: '6px',
              fontFamily: 'var(--font-mono)',
              fontSize: '13px',
              color: '#64748B',
              lineHeight: 1.5,
              marginBottom: '24px'
            }}>
              <div>{readiness.disclaimer}</div>
            </div>

            {/* Action Bar */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button
                onClick={() => window.print()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '10px 18px',
                  background: 'var(--spruce)',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  fontFamily: 'var(--font-sans)',
                  fontSize: '15px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                <Printer size={15} />
                <span>Print / save as PDF</span>
              </button>
              <button
                onClick={() => setIsReportOpen(false)}
                style={{
                  padding: '10px 18px',
                  background: 'var(--surface-white)',
                  color: 'var(--ink-secondary)',
                  border: '1px solid var(--border-medium)',
                  borderRadius: '6px',
                  fontFamily: 'var(--font-sans)',
                  fontSize: '15px',
                  cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      </div>
    </>
  );
}

