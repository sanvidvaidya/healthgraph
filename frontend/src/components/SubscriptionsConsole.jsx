import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { setRecordEdited } from '../editedRecord';
import { 
  BellRing, 
  Radio, 
  ShieldCheck, 
  AlertTriangle, 
  Play, 
  RefreshCw, 
  CheckCircle2, 
  Activity, 
  Clock, 
  Terminal, 
  ArrowUpRight,
  Send,
  Sliders,
  Check,
  Copy
} from 'lucide-react';
import { api } from '../api';

export default function SubscriptionsConsole({ selectedPatientId = 'PAT-VANCE-01', setCurrentTab }) {
  const [subscriptions, setSubscriptions] = useState([]);
  const [auditLog, setAuditLog] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState('renal_drop');
  const [targetPatient, setTargetPatient] = useState(selectedPatientId);
  const [isSimulating, setIsSimulating] = useState(false);
  const [lastSimulation, setLastSimulation] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');
  const [simError, setSimError] = useState('');

  const simulationEvents = [
    {
      id: 'renal_drop',
      name: 'Critical eGFR Decline (24 mL/min)',
      desc: 'Posts a new eGFR Observation of 24 mL/min/1.73m². The renal guard subscription should match and flag active Metformin.',
      defaultPatient: 'PAT-VANCE-01',
      severity: 'CRITICAL'
    },
    {
      id: 'glycemic_spike',
      name: 'HbA1c Spike (9.2%)',
      desc: 'Posts a new HbA1c Observation of 9.2%. The glycemic trajectory subscription should match.',
      defaultPatient: 'PAT-VANCE-01',
      severity: 'WARNING'
    },
    {
      id: 'metformin_order',
      name: 'New Metformin Order',
      desc: 'Posts a new active Metformin MedicationRequest. The pharmacotherapy safety gate re-checks it against the latest labs.',
      defaultPatient: 'PAT-VANCE-01',
      severity: 'WARNING'
    },
    {
      id: 'unresolved_provider_order',
      name: 'Order From an Unknown Prescriber',
      desc: 'Posts a MedicationRequest whose requester (Practitioner/PRAC-GHOST-99) does not exist in the record.',
      defaultPatient: 'PAT-ANOMALY-05',
      severity: 'AUDIT_RISK'
    }
  ];

  useEffect(() => {
    loadSubscriptionsAndAudit();
  }, []);

  const loadSubscriptionsAndAudit = async () => {
    try {
      const [subsBundle, audit] = await Promise.all([
        api.getSubscriptions(),
        api.getSubscriptionAuditLog(15)
      ]);
      const entries = subsBundle?.entry?.map(e => e.resource) || [];
      setSubscriptions(entries);
      setAuditLog(audit?.audit_entries || []);
    } catch (err) {
      console.error('Failed to load subscriptions/audit:', err);
      setSimError(err.message);
    }
  };

  const handleRunSimulation = async () => {
    setIsSimulating(true);
    setSimError('');
    try {
      const res = await api.simulateSubscriptionEvent(targetPatient, selectedEvent);
      setLastSimulation(res);
      // The event writes a resource into the shared records, so every screen must say so and offer the reset.
      setRecordEdited(true);
      // Reload audit log
      const audit = await api.getSubscriptionAuditLog(15);
      setAuditLog(audit?.audit_entries || []);
    } catch (err) {
      console.error('Simulation error:', err);
      setSimError(err.message);
      setLastSimulation(null);
    } finally {
      setIsSimulating(false);
    }
  };

  const copyToClipboard = (text, key) => {
    navigator.clipboard?.writeText(typeof text === 'object' ? JSON.stringify(text, null, 2) : text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  return (
    <div style={{ maxWidth: '1440px', margin: '0 auto', padding: '24px 28px', color: 'var(--ink-primary)' }}>
      {/* Protocol Header */}
      <div style={{ 
        display: 'flex', 
        alignItems: 'flex-start', 
        justifyContent: 'space-between', 
        marginBottom: '24px', 
        paddingBottom: '20px', 
        borderBottom: '1px solid var(--border-hairline)' 
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '2px 8px',
              borderRadius: '4px',
              background: 'var(--azure-light)',
              color: 'var(--azure)',
              fontFamily: 'var(--font-mono)',
              fontSize: '11px',
              fontWeight: 600
            }}>
              <Radio size={12} />
              HL7 FHIR R4 Subscription & REST Hooks
            </span>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '2px 8px',
              borderRadius: '4px',
              background: 'var(--mint-light)',
              color: 'var(--emerald)',
              fontFamily: 'var(--font-mono)',
              fontSize: '11px',
              fontWeight: 600
            }}>
              <ShieldCheck size={12} />
              HMAC-SHA256 Signature Guard
            </span>
          </div>
          <h1 style={{ 
            fontFamily: 'var(--font-sans)', 
            fontSize: '24px', 
            fontWeight: 700, 
            letterSpacing: '-0.03em', 
            margin: 0 
          }}>
            Real-Time FHIR Subscriptions & REST Hooks Console
          </h1>
          <p style={{ 
            margin: '6px 0 0', 
            fontSize: '13.5px', 
            color: 'var(--ink-secondary)', 
            maxWidth: '820px',
            lineHeight: 1.5 
          }}>
            Autonomous event surveillance engine evaluating point-of-care clinical mutations (biomarker shifts, orders, diagnoses). Automatically generates authenticated REST-hook webhooks and re-computes clinical contraindication graphs with zero polling latency.
          </p>
        </div>

        {/* Status Telemetry Badge */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          background: 'var(--surface-white)',
          padding: '8px 16px',
          borderRadius: '6px',
          border: '1px solid var(--border-hairline)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--emerald)' }} className="pulse" />
            <span style={{ fontSize: '12px', fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--emerald)' }}>
              Engine Live
            </span>
          </div>
          <span style={{ color: 'var(--border-hairline)' }}>|</span>
          <span style={{ fontSize: '11.5px', fontFamily: 'var(--font-sans)', color: 'var(--ink-secondary)' }}>
            {subscriptions.length} Subscriptions Active
          </span>
        </div>
      </div>

      {/* Main Grid: Subscriptions Registry & Point-of-Care Simulator */}
      <div style={{ display: 'grid', gridTemplateColumns: '400px 1fr', gap: '24px', marginBottom: '24px' }}>
        {/* Left Column: Registered Subscriptions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{
            background: 'var(--surface-white)',
            borderRadius: '8px',
            border: '1px solid var(--border-hairline)',
            padding: '16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <h3 style={{ 
                fontSize: '13px', 
                fontFamily: 'var(--font-mono)', 
                fontWeight: 600, 
                color: 'var(--ink-muted)', 
                margin: 0,
                textTransform: 'uppercase',
                letterSpacing: '0.04em'
              }}>
                Registered FHIR Subscriptions
              </h3>
              <button 
                onClick={loadSubscriptionsAndAudit}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                title="Refresh Subscriptions"
              >
                <RefreshCw size={13} color="var(--ink-muted)" />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {subscriptions.map((sub) => (
                <div
                  key={sub.id}
                  style={{
                    padding: '12px',
                    borderRadius: '6px',
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--canvas-bg)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ 
                      fontSize: '12px', 
                      fontFamily: 'var(--font-mono)', 
                      fontWeight: 600, 
                      color: 'var(--spruce)' 
                    }}>
                      {sub.id}
                    </span>
                    <span style={{
                      fontSize: '9.5px',
                      fontFamily: 'var(--font-mono)',
                      padding: '2px 6px',
                      borderRadius: '3px',
                      background: sub.status === 'active' ? 'var(--mint-light)' : 'var(--amber-light)',
                      color: sub.status === 'active' ? 'var(--emerald)' : 'var(--amber)',
                      fontWeight: 700,
                      textTransform: 'uppercase'
                    }}>
                      {sub.status}
                    </span>
                  </div>

                  <span style={{ fontSize: '11.5px', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                    {sub.reason}
                  </span>

                  <div style={{ 
                    marginTop: '4px',
                    padding: '4px 6px',
                    borderRadius: '3px',
                    background: 'rgba(0,0,0,0.03)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '10px',
                    color: 'var(--ink-muted)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}>
                    Criteria: {sub.criteria}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Clinical Simulation Trigger Card */}
          <div style={{
            background: 'var(--surface-white)',
            borderRadius: '8px',
            border: '1px solid var(--border-hairline)',
            padding: '16px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <h3 style={{ 
              fontSize: '13px', 
              fontFamily: 'var(--font-mono)', 
              fontWeight: 600, 
              color: 'var(--ink-muted)', 
              margin: '0 0 12px',
              textTransform: 'uppercase',
              letterSpacing: '0.04em'
            }}>
              Simulate Clinical Event Mutation
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '14px' }}>
              {simulationEvents.map((ev) => {
                const isSelected = selectedEvent === ev.id;
                return (
                  <button
                    key={ev.id}
                    onClick={() => {
                      setSelectedEvent(ev.id);
                      setTargetPatient(ev.defaultPatient);
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      padding: '9px 12px',
                      borderRadius: '6px',
                      border: `1.5px solid ${isSelected ? 'var(--azure)' : 'var(--border-hairline)'}`,
                      background: isSelected ? 'var(--azure-light)' : 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: '2px' }}>
                      <span style={{ fontSize: '12px', fontWeight: 600, color: isSelected ? 'var(--azure)' : 'var(--ink-primary)' }}>
                        {ev.name}
                      </span>
                      <span style={{
                        fontSize: '9px',
                        fontFamily: 'var(--font-mono)',
                        padding: '1px 5px',
                        borderRadius: '3px',
                        background: ev.severity === 'CRITICAL' ? 'var(--crimson-light)' : 'var(--amber-light)',
                        color: ev.severity === 'CRITICAL' ? 'var(--crimson)' : 'var(--amber)',
                        fontWeight: 700
                      }}>
                        {ev.severity}
                      </span>
                    </div>
                    <span style={{ fontSize: '11px', color: 'var(--ink-muted)', lineHeight: 1.3 }}>
                      {ev.desc}
                    </span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>Target Subject:</span>
              <span style={{ fontSize: '11.5px', fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--spruce)' }}>
                {targetPatient}
              </span>
            </div>

            <button
              onClick={handleRunSimulation}
              disabled={isSimulating}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                width: '100%',
                padding: '9px 14px',
                borderRadius: '6px',
                background: 'var(--spruce)',
                color: '#FFF',
                border: 'none',
                fontSize: '12.5px',
                fontFamily: 'var(--font-sans)',
                fontWeight: 600,
                cursor: isSimulating ? 'not-allowed' : 'pointer',
                opacity: isSimulating ? 0.7 : 1
              }}
            >
              {isSimulating ? <RefreshCw size={13} className="spin" /> : <Send size={13} />}
              <span>Dispatch Point-of-Care Event</span>
            </button>
          </div>
        </div>

        {/* Right Column: Live Webhook Dispatch Inspector */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
          {lastSimulation ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              style={{
                background: 'var(--surface-white)',
                borderRadius: '8px',
                border: '1px solid var(--border-hairline)',
                padding: '18px 20px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Activity size={16} color="var(--emerald)" />
                  <span style={{ fontSize: '13.5px', fontWeight: 700 }}>
                    {lastSimulation.matchedSubscriptions?.length
                      ? `Matched ${lastSimulation.matchedSubscriptions.length} subscription${lastSimulation.matchedSubscriptions.length === 1 ? '' : 's'}: ${lastSimulation.matchedSubscriptions.join(', ')}`
                      : 'No subscription matched this resource'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                    {lastSimulation.resourceId} · {lastSimulation.auditId}
                  </span>
                  <span style={{ 
                    fontSize: '10px', 
                    fontFamily: 'var(--font-mono)', 
                    padding: '2px 6px', 
                    borderRadius: '3px',
                    background: 'var(--mint-light)',
                    color: 'var(--emerald)',
                    fontWeight: 700 
                  }}>
                    HMAC-SHA256 signed
                  </span>
                </div>
              </div>

              <p style={{ margin: '0 0 12px', fontSize: '11.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
                The engine re-ran its clinical rules on the patient's record with the new resource added. Delivery is simulated: the
                payload is built and signed, but no network request leaves this page.
              </p>

              {/* Alerts the engine raised */}
              {(lastSimulation.alerts || []).map((alert) => {
                const crit = alert.severity === 'CRITICAL';
                const info = alert.severity === 'INFO';
                return (
                  <div key={alert.id} style={{
                    padding: '10px 12px',
                    borderRadius: '6px',
                    background: crit ? 'var(--crimson-light)' : info ? 'var(--canvas-bg)' : 'var(--amber-light)',
                    border: `1px solid ${crit ? 'rgba(225, 29, 72, 0.25)' : info ? 'var(--border-hairline)' : 'rgba(217, 119, 6, 0.25)'}`,
                    marginBottom: '8px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                      <AlertTriangle size={14} color={crit ? 'var(--crimson)' : info ? 'var(--ink-muted)' : 'var(--amber)'} style={{ marginTop: '2px', flexShrink: 0 }} />
                      <div>
                        <span style={{ fontSize: '10.5px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: crit ? 'var(--crimson)' : info ? 'var(--ink-muted)' : 'var(--amber)', display: 'block', marginBottom: '2px' }}>
                          {alert.severity} · {alert.title}
                        </span>
                        <span style={{ fontSize: '12.5px', color: 'var(--ink-primary)', lineHeight: 1.4, display: 'block' }}>
                          {alert.summary}
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--ink-muted)', display: 'block', marginTop: '3px' }}>
                          Source: {alert.guideline}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
              <div style={{ height: '6px' }} />

              {/* Rest Hook Headers & Signature */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '10px', marginBottom: '14px' }}>
                {(lastSimulation.dispatches || []).map((d) => (
                <div key={d.subscriptionId} style={{ background: 'var(--canvas-bg)', padding: '10px 12px', borderRadius: '4px', border: '1px solid var(--border-hairline)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                      {d.subscriptionId} → {d.endpoint} ({d.status.replace('_', ' ')}, not actually sent)
                    </span>
                    <button 
                      onClick={() => copyToClipboard(d.signature, 'hmac')}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0 }}
                    >
                      {copiedKey === 'hmac' ? <Check size={11} color="var(--emerald)" /> : <Copy size={11} color="var(--ink-muted)" />}
                    </button>
                  </div>
                  <code style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--spruce)' }}>
                    {d.signature}
                  </code>
                </div>
                ))}
              </div>

              {/* JSON Payload Viewer */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                    Raw engine response
                  </span>
                  <button
                    onClick={() => copyToClipboard(lastSimulation, 'payload')}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      fontSize: '11px',
                      color: 'var(--ink-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    {copiedKey === 'payload' ? <Check size={11} color="var(--emerald)" /> : <Copy size={11} />}
                    <span>{copiedKey === 'payload' ? 'Copied' : 'Copy Payload'}</span>
                  </button>
                </div>
                <pre style={{
                  margin: 0,
                  padding: '10px 12px',
                  borderRadius: '6px',
                  background: 'var(--surface-dark)',
                  color: 'var(--mint)',
                  fontSize: '11px',
                  fontFamily: 'var(--font-mono)',
                  maxHeight: '180px',
                  overflowY: 'auto'
                }}>
                  {JSON.stringify(lastSimulation, null, 2)}
                </pre>
              </div>
            </motion.div>
          ) : simError ? (
            <div role="alert" style={{ background: 'var(--crimson-light)', borderRadius: '8px', border: '1px solid rgba(225, 29, 72, 0.25)', padding: '16px 20px', fontSize: '12.5px', color: 'var(--ink-primary)' }}>
              <strong style={{ color: 'var(--crimson)' }}>The engine returned an error.</strong> {simError}
            </div>
          ) : (
            <div style={{
              background: 'var(--surface-white)',
              borderRadius: '8px',
              border: '1px dashed var(--border-medium)',
              padding: '36px 20px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px'
            }}>
              <BellRing size={28} color="var(--ink-faint)" />
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                No Point-of-Care Event Dispatched Yet
              </div>
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--ink-muted)', maxWidth: '380px' }}>
                Select an event scenario on the left and click "Dispatch Point-of-Care Event" to see which subscriptions match, what alerts the engine raises and the signed payload it would deliver.
              </p>
            </div>
          )}

          {/* Audit Log Table */}
          <div style={{
            background: 'var(--surface-white)',
            borderRadius: '8px',
            border: '1px solid var(--border-hairline)',
            padding: '16px 20px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Clock size={15} color="var(--ink-muted)" />
                <span style={{ fontSize: '13px', fontWeight: 600 }}>
                  Subscription Delivery & Audit Ledger
                </span>
              </div>
              <span style={{ fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                In-memory, resets on reload
              </span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-hairline)', color: 'var(--ink-muted)', fontFamily: 'var(--font-mono)', fontSize: '10.5px' }}>
                    <th style={{ padding: '6px 8px' }}>Timestamp</th>
                    <th style={{ padding: '6px 8px' }}>Resource</th>
                    <th style={{ padding: '6px 8px' }}>Subject</th>
                    <th style={{ padding: '6px 8px' }}>Matched</th>
                    <th style={{ padding: '6px 8px' }}>Alerts</th>
                    <th style={{ padding: '6px 8px' }}>Delivery</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLog.map((log, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid var(--border-hairline)', fontFamily: 'var(--font-mono)' }}>
                      <td style={{ padding: '8px', color: 'var(--ink-muted)', fontSize: '10.5px', whiteSpace: 'nowrap' }}>
                        {new Date(log.timestamp).toLocaleTimeString()}
                      </td>
                      <td style={{ padding: '8px', fontWeight: 600, color: 'var(--ink-primary)' }}>
                        {log.resourceType}
                      </td>
                      <td style={{ padding: '8px', color: 'var(--spruce)' }}>
                        {log.patientId}
                      </td>
                      <td style={{ padding: '8px', color: 'var(--ink-secondary)' }}>
                        {(log.matchedSubscriptions || []).join(', ') || 'none'}
                      </td>
                      <td style={{ padding: '8px' }}>
                        <span style={{ color: log.criticalAlerts ? 'var(--crimson)' : 'var(--ink-secondary)', fontWeight: 600 }}>
                          {log.criticalAlerts} critical
                        </span>{' '}
                        / {log.totalAlerts}
                      </td>
                      <td style={{ padding: '8px', fontFamily: 'var(--font-sans)', color: 'var(--ink-secondary)' }}>
                        {(log.dispatches || []).length ? `${log.dispatches.length} signed (simulated)` : 'not sent'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
