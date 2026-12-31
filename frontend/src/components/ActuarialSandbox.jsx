import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { 
  TrendingUp, 
  DollarSign, 
  ShieldCheck, 
  AlertTriangle, 
  Users, 
  Award, 
  ArrowUpRight, 
  Activity, 
  Sliders, 
  Zap,
  Building2,
  Calendar,
  Layers,
  ChevronRight
} from 'lucide-react';
import PageTop, { More } from './PageTop';
import { api } from '../api';

export default function ActuarialSandbox({ onSelectResource, setCurrentTab, setSelectedPatientId }) {
  const [contractType, setContractType] = useState('mssp_enhanced');
  const [attributedLives, setAttributedLives] = useState(10000);
  const [benchmarkPmpm, setBenchmarkPmpm] = useState(850.0);
  const [hccRecaptureLift, setHccRecaptureLift] = useState(0.08); // +0.08 RAF
  const [hedisStarRating, setHedisStarRating] = useState(4.5);
  const [edReductionPct, setEdReductionPct] = useState(0.12); // 12%

  const [simulation, setSimulation] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const runSimulation = async () => {
    setIsLoading(true);
    try {
      const res = await api.simulateActuarial({
        contractType,
        attributedLives,
        benchmarkPmpm,
        hccRecaptureLift,
        hedisStarRating,
        edReductionPct
      });
      setSimulation(res);
    } catch (err) {
      console.error('Actuarial simulation failed:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    runSimulation();
  }, [contractType, attributedLives, benchmarkPmpm, hccRecaptureLift, hedisStarRating, edReductionPct]);

  const fin = simulation?.financials;

  const formatCurrency = (val) => {
    if (val == null) return 'Not returned';
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(val);
  };

  return (
    <>
      <PageTop tab="actuarial" lead="An example only. The money below comes from the sliders, not from real patients, contracts or payments.">
        <p className="page-note">Some US insurers share the savings with a hospital group that keeps patients healthier. Move a slider to see how that could add up.</p>
      </PageTop>
      <div className="rec-wrap page-body">
      {/* Primary KPI Cards */}
      {fin && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px', marginBottom: '24px' }}>
          {/* Net Shared Savings Payout */}
          <div style={{
            background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.08), rgba(5, 150, 105, 0.04))',
            borderRadius: '12px',
            border: '1px solid rgba(16, 185, 129, 0.3)',
            padding: '20px',
            boxShadow: '0 4px 16px rgba(16, 185, 129, 0.08)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#059669' }}>
                Example payout
              </span>
              <DollarSign size={16} color="#059669" />
            </div>
            <div style={{ fontSize: '26px', fontWeight: 800, color: '#047857', fontFamily: 'var(--font-mono)', letterSpacing: '-0.02em' }}>
              {formatCurrency(fin.netSharedSavingsPayout)}
            </div>
            <div style={{ fontSize: '14px', color: '#065F46', marginTop: '4px' }}>
              The group's share of the example savings ({fin.savingsPercentage}% saved)
            </div>
          </div>

          {/* Downside Penalty Avoidance */}
          <div style={{
            background: 'linear-gradient(135deg, rgba(13, 148, 136, 0.08), rgba(37, 99, 235, 0.04))',
            borderRadius: '12px',
            border: '1px solid rgba(13, 148, 136, 0.3)',
            padding: '20px',
            boxShadow: '0 4px 16px rgba(13, 148, 136, 0.08)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#0F766E' }}>
                Example penalty avoided
              </span>
              <ShieldCheck size={16} color="#0F766E" />
            </div>
            <div style={{ fontSize: '26px', fontWeight: 800, color: '#0F766E', fontFamily: 'var(--font-mono)', letterSpacing: '-0.02em' }}>
              {formatCurrency(fin.downsidePenaltyAvoided)}
            </div>
            <div style={{ fontSize: '14px', color: '#0F766E', marginTop: '4px' }}>
              What the group would owe if it had overspent
            </div>
          </div>

          {/* Benchmark vs Managed Delta */}
          <div style={{
            background: '#FFF',
            borderRadius: '12px',
            border: '1px solid var(--border-medium)',
            padding: '20px',
            boxShadow: '0 4px 16px rgba(15,23,42,0.04)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--ink-muted)' }}>
                Example budget
              </span>
              <Activity size={16} color="var(--ink-muted)" />
            </div>
            <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--ink-primary)', fontFamily: 'var(--font-mono)' }}>
              {formatCurrency(fin.adjustedBenchmark)}
            </div>
            <div style={{ fontSize: '14px', color: 'var(--ink-secondary)', marginTop: '4px' }}>
              Spent: {formatCurrency(fin.actualSpending)}. Saved: {formatCurrency(fin.grossSavings)}.
            </div>
          </div>
        </div>
      )}

      {/* Interactive Controls & High Opportunity Cohort Grid */}
      {/* Contract Parameters Workbench */}
        <div style={{
          background: '#FFF',
          borderRadius: '12px',
          border: '1px solid var(--border-medium)',
          padding: '24px',
          boxShadow: '0 4px 20px rgba(15,23,42,0.04)',
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: '20px 32px',
          marginBottom: '28px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', gridColumn: '1 / -1' }}>
            <Sliders size={18} color="#0F766E" />
            <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--ink-primary)' }}>
              Change the example
            </h3>
          </div>

          {/* Contract Model Switcher */}
          <div>
            <label style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink-secondary)', display: 'block', marginBottom: '6px' }}>
              Type of contract
            </label>
            <select
              value={contractType}
              onChange={(e) => setContractType(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-medium)',
                background: 'var(--canvas-bg)',
                fontSize: '14px',
                fontWeight: 600,
                color: 'var(--ink-primary)'
              }}
            >
              <option value="mssp_enhanced">Medicare, higher risk (keeps 75%, owes 40%)</option>
              <option value="mssp_basic_e">Medicare, lower risk (keeps 50%, owes 30%)</option>
              <option value="ma_full_risk">Medicare Advantage, full risk</option>
            </select>
          </div>

          {/* Slider 1: Attributed Lives */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '6px' }}>
              <span style={{ color: 'var(--ink-secondary)' }}>Patients in the group</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--ink-primary)' }}>
                {attributedLives.toLocaleString()}
              </span>
            </div>
            <input
              type="range"
              min="1000"
              max="50000"
              step="1000"
              value={attributedLives}
              onChange={(e) => setAttributedLives(Number(e.target.value))}
              style={{ width: '100%', cursor: 'pointer' }}
            />
          </div>

          {/* Slider 2: Baseline PMPM */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '6px' }}>
              <span style={{ color: 'var(--ink-secondary)' }}>Budget for each patient</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--ink-primary)' }}>
                ${benchmarkPmpm} a month
              </span>
            </div>
            <input
              type="range"
              min="650"
              max="1300"
              step="25"
              value={benchmarkPmpm}
              onChange={(e) => setBenchmarkPmpm(Number(e.target.value))}
              style={{ width: '100%', cursor: 'pointer' }}
            />
          </div>

          {/* Slider 3: HCC Recapture Lift */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '6px' }}>
              <span style={{ color: 'var(--ink-secondary)' }}>Better recording of long-term illness</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#059669' }}>
                +{hccRecaptureLift.toFixed(2)} risk score
              </span>
            </div>
            <input
              type="range"
              min="0.02"
              max="0.25"
              step="0.01"
              value={hccRecaptureLift}
              onChange={(e) => setHccRecaptureLift(Number(e.target.value))}
              style={{ width: '100%', cursor: 'pointer' }}
            />
          </div>

          {/* Slider 4: HEDIS Star Rating */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '6px' }}>
              <span style={{ color: 'var(--ink-secondary)' }}>Quality rating</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#0F766E' }}>
                {hedisStarRating.toFixed(1)} stars{fin && ` (counts ${Math.round(fin.qualityMultiplier * 100)}%)`}
              </span>
            </div>
            <input
              type="range"
              min="3.0"
              max="5.0"
              step="0.5"
              value={hedisStarRating}
              onChange={(e) => setHedisStarRating(Number(e.target.value))}
              style={{ width: '100%', cursor: 'pointer' }}
            />
          </div>

          {/* Slider 5: Avoidable ED Utilization Reduction */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '6px' }}>
              <span style={{ color: 'var(--ink-secondary)' }}>Fewer avoidable emergency visits</span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: '#0F766E' }}>
                {Math.round(edReductionPct * 100)}% fewer
              </span>
            </div>
            <input
              type="range"
              min="0.0"
              max="0.30"
              step="0.02"
              value={edReductionPct}
              onChange={(e) => setEdReductionPct(Number(e.target.value))}
              style={{ width: '100%', cursor: 'pointer' }}
            />
          </div>
        </div>

        <More title="Sample patients with something overdue">
        {/* High-Opportunity Patient Attribution Roster */}
        <div style={{
          background: '#FFF',
          borderRadius: '12px',
          border: '1px solid var(--border-medium)',
          padding: '24px',
          boxShadow: '0 4px 20px rgba(15,23,42,0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Users size={18} color="#0F766E" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--ink-primary)' }}>
                Sample patients with something overdue
              </h3>
            </div>
          </div>

          <p style={{ fontSize: '14px', color: 'var(--ink-secondary)', margin: 0 }}>
            They have a check that's due, or a long-term illness not recorded this year.
            {simulation?.rosterNote && ` ${simulation.rosterNote}`}
          </p>
          {simulation && !simulation.highOpportunityPatients?.length && (
            <p style={{ fontSize: '14px', color: 'var(--ink-muted)', margin: 0 }}>No patient in the loaded bundle has an open gap.</p>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {simulation?.highOpportunityPatients?.map(patient => (
              <div
                key={patient.patientId}
                style={{
                  padding: '16px',
                  borderRadius: '10px',
                  background: 'var(--canvas-bg)',
                  border: '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      background: 'rgba(13, 148, 136, 0.12)',
                      color: '#0F766E',
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '14px'
                    }}>
                      {patient.name.split(' ').map(n => n[0]).join('')}
                    </div>
                    <div>
                      <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--ink-primary)' }}>
                        {patient.name} (born {patient.birthDate})
                      </div>
                      <div style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                        {patient.patientId}
                      </div>
                    </div>
                  </div>

                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                  {patient.unclosedGaps.map((gap, i) => (
                    <span
                      key={i}
                      style={{
                        fontSize: '13px',
                        fontFamily: 'var(--font-mono)',
                        padding: '3px 8px',
                        borderRadius: '4px',
                        background: '#FEF3C7',
                        color: '#0F766E',
                        border: '1px solid rgba(13, 148, 136, 0.2)'
                      }}
                    >
                      {gap}
                    </span>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                  <button
                    onClick={() => {
                      setSelectedPatientId?.(patient.patientId);
                      setCurrentTab?.('dossier');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 10px',
                      borderRadius: '4px',
                      background: '#FFF',
                      border: '1px solid var(--border-medium)',
                      color: 'var(--ink-primary)',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    <span>Open the record</span>
                    <ChevronRight size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
        </More>
      </div>
    </>
  );
}
