import { useState } from 'react';
import { BarChart3, Loader2, Play, AlertTriangle, CheckCircle2, HelpCircle, Info } from 'lucide-react';
import { api } from '../api';

const SIZES = [100, 250, 500, 1000];

const STATUS_LABELS = {
  CONTRAINDICATED: { label: 'Blocked', colour: 'var(--crimson)', note: 'A genetic result rules this drug out.' },
  WARNING: { label: 'Warned', colour: 'var(--amber)', note: 'Allowed, with a dose or monitoring change.' },
  PASSED: { label: 'Passed', colour: 'var(--emerald)', note: 'Checked against a real result and cleared.' },
  NO_RULE: { label: 'No rule', colour: 'var(--ink-muted)', note: 'No CPIC rule covers this drug.' },
  NOT_ASSESSED: { label: 'Not assessed', colour: 'var(--indigo)', note: 'The genetic result the rule needs is missing.' },
};

function Stat({ label, value, sub }) {
  return (
    <div style={{ flex: '1 1 150px', minWidth: 0 }}>
      <div style={{ fontSize: '10.5px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>{label}</div>
      <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--ink-primary)', marginTop: '2px' }}>{value}</div>
      {sub && <div style={{ fontSize: '11px', color: 'var(--ink-secondary)', marginTop: '2px' }}>{sub}</div>}
    </div>
  );
}

function Bar({ label, count, total, colour, note }) {
  const pct = total ? (count / total) * 100 : 0;
  return (
    <div style={{ marginBottom: '10px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '3px' }}>
        <span style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>{label}</span>
        <span style={{ color: 'var(--ink-secondary)', fontFamily: 'var(--font-mono)' }}>
          {count.toLocaleString()} · {pct.toFixed(1)}%
        </span>
      </div>
      <div style={{ height: '8px', background: 'var(--surface-sunken)', borderRadius: '4px', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: colour, borderRadius: '4px' }} />
      </div>
      {note && <div style={{ fontSize: '11px', color: 'var(--ink-muted)', marginTop: '3px' }}>{note}</div>}
    </div>
  );
}

function Card({ title, subtitle, children }) {
  return (
    <div style={{
      background: 'var(--surface-raised)',
      border: '1px solid var(--border-hairline)',
      borderRadius: '10px',
      padding: '18px 20px',
      marginBottom: '16px',
    }}>
      <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ink-primary)' }}>{title}</div>
      {subtitle && (
        <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', margin: '4px 0 14px 0', lineHeight: 1.45 }}>
          {subtitle}
        </div>
      )}
      {children}
    </div>
  );
}

export default function BenchmarkLab() {
  const [size, setSize] = useState(250);
  const [seed, setSeed] = useState(20261227);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      setResult(await api.runBenchmark(size, seed));
    } catch (err) {
      setError(err?.message || 'The benchmark did not finish.');
    } finally {
      setRunning(false);
    }
  };

  const orderTotal = result ? result.orderChecks.totalChecks : 0;
  const unexplainedSilent = result
    ? result.cds.rulesNeverFired.filter((entry) => !entry.expected)
    : [];

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', padding: '26px 20px', fontFamily: 'var(--font-sans)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
        <BarChart3 size={20} style={{ color: 'var(--spruce)' }} aria-hidden />
        <h1 style={{ fontSize: '26px', fontWeight: 700, margin: 0, color: 'var(--ink-primary)' }}>
          How the engine behaves on a whole population
        </h1>
      </div>
      <p style={{ fontSize: '13.5px', color: 'var(--ink-secondary)', lineHeight: 1.55, maxWidth: '760px' }}>
        Five hand-picked patients can show a rule firing. They cannot say which rules fire often, which never fire
        at all, or how often an order cannot be judged because the evidence is missing. This generates a cohort from
        a seed, runs every rule over every patient in your browser, and counts the results. The same seed always
        gives the same cohort, so any figure here can be reproduced.
      </p>

      <div style={{
        display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap',
        padding: '14px 16px', background: 'var(--surface-raised)',
        border: '1px solid var(--border-hairline)', borderRadius: '10px', margin: '18px 0',
      }}>
        <div>
          <label htmlFor="bench-size" style={{ fontSize: '10.5px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>
            PATIENTS
          </label>
          <select
            id="bench-size"
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
            disabled={running}
            style={{ marginTop: '4px', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border-hairline)', background: 'var(--surface-base)', color: 'var(--ink-primary)', fontSize: '13px' }}
          >
            {SIZES.map((n) => <option key={n} value={n}>{n.toLocaleString()}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="bench-seed" style={{ fontSize: '10.5px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)', display: 'block' }}>
            SEED
          </label>
          <input
            id="bench-seed"
            type="number"
            value={seed}
            onChange={(e) => setSeed(Number(e.target.value))}
            disabled={running}
            style={{ marginTop: '4px', padding: '6px 10px', width: '130px', borderRadius: '6px', border: '1px solid var(--border-hairline)', background: 'var(--surface-base)', color: 'var(--ink-primary)', fontSize: '13px', fontFamily: 'var(--font-mono)' }}
          />
        </div>
        <button
          type="button"
          onClick={run}
          disabled={running}
          style={{
            marginTop: '14px', padding: '9px 18px', borderRadius: '7px', border: 'none',
            background: running ? 'var(--surface-sunken)' : 'var(--spruce)',
            color: running ? 'var(--ink-muted)' : '#042F2E',
            fontSize: '13.5px', fontWeight: 700, cursor: running ? 'default' : 'pointer',
            display: 'inline-flex', alignItems: 'center', gap: '7px',
          }}
        >
          {running ? <Loader2 size={15} className="hg-spin" aria-hidden /> : <Play size={15} aria-hidden />}
          {running ? 'Running every rule…' : 'Run the benchmark'}
        </button>
        {running && (
          <span style={{ fontSize: '12px', color: 'var(--ink-secondary)', marginTop: '14px' }}>
            {size.toLocaleString()} patients, five drug orders each. This runs in your browser, so it takes a moment.
          </span>
        )}
      </div>

      {error && (
        <div role="alert" style={{ padding: '12px 14px', borderRadius: '8px', background: 'var(--crimson-light)', color: 'var(--crimson)', fontSize: '13px', marginBottom: '16px' }}>
          {error}
        </div>
      )}

      {!result && !running && (
        <div style={{ fontSize: '13px', color: 'var(--ink-muted)', padding: '28px 0' }}>
          Nothing has been measured yet. Press the button.
        </div>
      )}

      {result && (
        <>
          <Card
            title="The run"
            subtitle={`${result.patients.toLocaleString()} generated patients, ${result.resources.toLocaleString()} FHIR resources, seed ${result.cohort?.seed}. Reproduce it with: ${result.reproduce}`}
          >
            <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
              <Stat label="TOTAL TIME" value={`${(result.timing.totalMs / 1000).toFixed(2)} s`} sub="in this browser tab" />
              <Stat label="PER PATIENT" value={`${result.timing.msPerPatient} ms`} sub="every rule, every order" />
              <Stat label="ORDERS CHECKED" value={orderTotal.toLocaleString()} sub={`${result.orderChecks.drugsTried.length} drugs × every patient`} />
              <Stat label="ALERTS RAISED" value={result.cds.totalAlerts.toLocaleString()} sub={`mean ${result.cds.alertsPerPatient.mean} per patient`} />
            </div>
          </Card>

          <Card
            title="What happened to each order"
            subtitle="Every drug on the genetics screen was tried against every patient. The large share that cannot be assessed is the real finding: most patients have never had the genetic test the rule depends on, and the engine says so instead of reporting them as safe."
          >
            {Object.entries(result.orderChecks.byStatus)
              .sort((a, b) => b[1] - a[1])
              .map(([status, count]) => {
                const meta = STATUS_LABELS[status] || { label: status, colour: 'var(--ink-muted)' };
                return <Bar key={status} label={meta.label} count={count} total={orderTotal} colour={meta.colour} note={meta.note} />;
              })}
          </Card>

          <Card
            title="Which rules actually fire"
            subtitle="A rule that never fires is either unreachable or simply has no matching patient here. Both are worth knowing; neither is visible on five patients."
          >
            {Object.entries(result.cds.byRule)
              .filter(([, count]) => count > 0)
              .map(([rule, count]) => (
                <Bar key={rule} label={rule} count={count} total={result.cds.totalAlerts} colour="var(--spruce)" />
              ))}

            {result.cds.rulesNeverFired.length > 0 && (
              <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border-hairline)' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ink-primary)', marginBottom: '6px' }}>
                  Never fired on this cohort
                </div>
                {result.cds.rulesNeverFired.map((entry) => (
                  <div key={entry.rule} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', marginBottom: '6px' }}>
                    {entry.expected
                      ? <CheckCircle2 size={14} style={{ color: 'var(--emerald)', flexShrink: 0, marginTop: '2px' }} aria-hidden />
                      : <AlertTriangle size={14} style={{ color: 'var(--amber)', flexShrink: 0, marginTop: '2px' }} aria-hidden />}
                    <div style={{ fontSize: '12px' }}>
                      <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-primary)' }}>{entry.rule}</span>
                      <span style={{ color: 'var(--ink-secondary)' }}> — {entry.note}</span>
                    </div>
                  </div>
                ))}
                {unexplainedSilent.length === 0 && (
                  <div style={{ fontSize: '12px', color: 'var(--emerald)', marginTop: '4px' }}>
                    Every rule that can fire on patient data did fire at least once.
                  </div>
                )}
              </div>
            )}
          </Card>

          <Card title="Who is in the cohort" subtitle="Drawn from a seed, weighted towards older patients with chronic disease, and stratified by kidney function so every renal band is exercised.">
            <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', marginBottom: '14px' }}>
              <Stat label="WITH DIABETES" value={result.composition.counts.diabetes} />
              <Stat label="WITH KIDNEY DISEASE" value={result.composition.counts.kidneyDisease} />
              <Stat label="AFTER A HEART ATTACK" value={result.composition.counts.heartAttack} />
              <Stat
                label="WITH ANY GENETIC RESULT"
                value={result.composition.counts.withGenomicResults}
                sub={`of ${result.patients}`}
              />
            </div>
            <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
              Latest kidney function:{' '}
              {Object.entries(result.composition.latestEgfrBands)
                .map(([band, count]) => `${band.replace('under30', 'under 30').replace('to', '–').replace('plus', '+')} ${count}`)
                .join(' · ')}{' '}
              mL/min/1.73m²
            </div>
          </Card>

          <Card title="Paperwork and trials">
            <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 260px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '8px', color: 'var(--ink-primary)' }}>
                  Prior-authorisation readiness
                </div>
                {Object.entries(result.priorAuth.byStatus).map(([status, count]) => (
                  <div key={status} style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', marginBottom: '3px' }}>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{count}</span> {status.replace(/_/g, ' ').toLowerCase()}
                  </div>
                ))}
              </div>
              <div style={{ flex: '1 1 260px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '8px', color: 'var(--ink-primary)' }}>
                  Trial screening
                </div>
                {result.trials.map((trial) => (
                  <div key={trial.id} style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', marginBottom: '3px' }}>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{trial.eligible}</span> of {trial.evaluated} eligible — {trial.id}
                  </div>
                ))}
              </div>
            </div>
          </Card>

          <Card title="What this does not show">
            {result.limitations.map((line) => (
              <div key={line} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', marginBottom: '7px' }}>
                <Info size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0, marginTop: '2px' }} aria-hidden />
                <span style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>{line}</span>
              </div>
            ))}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', marginTop: '10px' }}>
              <HelpCircle size={14} style={{ color: 'var(--ink-muted)', flexShrink: 0, marginTop: '2px' }} aria-hidden />
              <span style={{ fontSize: '12.5px', color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
                To benchmark a different generator, such as Synthea, import its FHIR bundle and the same counts are
                produced over those records instead.
              </span>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
