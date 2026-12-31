import React, { useState, useEffect } from 'react';
import { 
  BookOpen, 
  Search, 
  Layers, 
  ArrowRight, 
  AlertTriangle, 
  CheckCircle2, 
  Code2, 
  ExternalLink,
  Filter,
  RefreshCw,
  Play,
  Sparkles,
  Zap
} from 'lucide-react';
import PageTop, { More } from './PageTop';
import { api } from '../api';

const MORPH_EXAMPLES = [
  {
    id: 'glucose',
    name: 'Fasting Serum Glucose',
    localCode: 'EPIC_GLUC_FAST_09',
    localSystem: 'Hospital Epic Lab Dictionary #88921',
    fhirField: 'Observation.code',
    loincCode: '1558-6',
    loincDisplay: 'Fasting glucose [Mass/volume] in Serum or Plasma',
    snomedCode: '444127006',
    snomedDisplay: 'Quantitative measurement of mass concentration of glucose in postcalorie fasting serum or plasma',
    unit: 'mg/dL (UCUM)',
    challenge: 'Local hospital string cannot be aggregated across regional health information exchanges without canonical LOINC mapping.'
  },
  {
    id: 'hba1c',
    name: 'Glycated Hemoglobin',
    localCode: 'CERNER_A1C_WHOLEBLD',
    localSystem: 'Cerner Millennium Order Catalog #4401',
    fhirField: 'Observation.code',
    loincCode: '4548-4',
    loincDisplay: 'Hemoglobin A1c/Hemoglobin.total in Blood',
    snomedCode: '43396009',
    snomedDisplay: 'Hemoglobin A1c measurement (procedure)',
    unit: '% (UCUM)',
    challenge: 'Assay calibration differences (IFCC vs NGSP) require explicit method coding to prevent erroneous diabetic control classification.'
  },
  {
    id: 'metformin',
    name: 'Metformin Hydrochloride',
    localCode: 'EPIC_RX_MET_500_TAB',
    localSystem: 'Hospital Pharmacy Formulary #RX-1029',
    fhirField: 'MedicationRequest.medicationCodeableConcept',
    loincCode: 'N/A (Clinical Drug)',
    loincDisplay: 'Managed under RxNorm authority',
    snomedCode: '372567009',
    snomedDisplay: 'Metformin (substance)',
    unit: '500 mg oral tablet (RxNorm: 861007)',
    challenge: 'Formulary substitutions (extended release vs immediate release) alter bioavailability and renal dosing contraindications.'
  }
];

export default function TerminologyMap({ onSelectResource }) {
  const [terminologyData, setTerminologyData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedSystem, setSelectedSystem] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedExample, setSelectedExample] = useState(MORPH_EXAMPLES[0]);
  const [morphStep, setMorphStep] = useState(0);
  const [isMorphing, setIsMorphing] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const data = await api.getTerminology();
        setTerminologyData(data);
      } catch (err) {
        console.error('Failed to load terminology:', err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const handleSimulateMorph = () => {
    setIsMorphing(true);
    setMorphStep(0);
    const intervals = [350, 800, 1300, 1800];
    intervals.forEach((delay, idx) => {
      setTimeout(() => {
        setMorphStep(idx + 1);
        if (idx === intervals.length - 1) {
          setIsMorphing(false);
        }
      }, delay);
    });
  };

  if (loading || !terminologyData) return <PageTop tab="terminology" lead="Loading the shared codes." />;

  const catalog = terminologyData.catalog || [];
  const lesson = terminologyData.lesson || {};

  const filteredCatalog = catalog.filter((item) => {
    if (selectedSystem !== 'ALL' && item.systemName !== selectedSystem) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        item.code.toLowerCase().includes(q) ||
        item.display.toLowerCase().includes(q) ||
        item.clinicalMeaning.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <>
      <PageTop tab="terminology" lead="Two hospitals can name the same blood test differently. Shared codes let their computers know it is the same test." />
      <div className="rec-wrap page-body">
      {/* 2. Interactive Semantic Transformation Apparatus (Hero Canvas Instrument) */}
      <div style={{
        marginBottom: '40px',
        padding: '24px 28px',
        background: 'var(--surface-white)',
        border: '1px solid var(--border-medium)',
        borderRadius: '8px',
        boxShadow: 'var(--shadow-subtle)'
      }}>
        {/* Machine Toolbar */}
        <div style={{ 
          display: 'flex', 
          justifyContent: 'space-between', 
          alignItems: 'center', 
          marginBottom: '20px', 
          paddingBottom: '16px',
          borderBottom: '1px solid var(--border-hairline)',
          flexWrap: 'wrap', 
          gap: '12px' 
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={16} color="var(--spruce)" />
              <h2 style={{ fontFamily: 'var(--font-serif)', fontSize: '18px', fontWeight: 500, margin: 0, color: 'var(--ink-primary)' }}>
                From one hospital's code to a shared one
              </h2>
            </div>
            <div style={{ fontSize: '14px', color: 'var(--ink-muted)', marginTop: '2px' }}>
              Pick a test or medicine and play the steps. The hospital codes are examples.
            </div>
          </div>

          {/* Example Selector & Run Button */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ display: 'flex', gap: '4px' }}>
              {MORPH_EXAMPLES.map((ex) => (
                <button
                  key={ex.id}
                  onClick={() => {
                    setSelectedExample(ex);
                    setMorphStep(0);
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '4px',
                    fontSize: '13px',
                    fontFamily: 'var(--font-mono)',
                    background: selectedExample.id === ex.id ? 'var(--spruce-light)' : 'var(--surface-recessed)',
                    color: selectedExample.id === ex.id ? 'var(--spruce)' : 'var(--ink-secondary)',
                    border: selectedExample.id === ex.id ? '1px solid var(--spruce)' : '1px solid var(--border-hairline)',
                    cursor: 'pointer',
                    fontWeight: selectedExample.id === ex.id ? 600 : 400
                  }}
                >
                  {ex.name}
                </button>
              ))}
            </div>

            <button
              onClick={handleSimulateMorph}
              disabled={isMorphing}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                background: 'var(--spruce)',
                color: '#FFFFFF',
                borderRadius: '4px',
                fontSize: '13px',
                fontFamily: 'var(--font-mono)',
                fontWeight: 600,
                border: 'none',
                cursor: isMorphing ? 'not-allowed' : 'pointer'
              }}
            >
              <Play size={12} />
              <span>{isMorphing ? 'Playing' : 'Play the steps'}</span>
            </button>
          </div>
        </div>

        {/* 4-Stage Morph Conduit Assembly */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: '14px',
          position: 'relative'
        }}>
          {/* Stage 1: Proprietary Ingestion */}
          <div style={{
            padding: '16px',
            borderRadius: '6px',
            background: morphStep >= 1 ? 'rgba(238, 242, 255, 0.6)' : 'var(--surface-recessed)',
            border: `1px solid ${morphStep >= 1 ? 'rgba(13, 148, 136, 0.4)' : 'var(--border-hairline)'}`,
            transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                1. One hospital's code
              </span>
              <span className="badge badge-neutral" style={{ fontSize: '13px' }}>Local</span>
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '15px', fontWeight: 700, color: 'var(--ink-primary)', marginTop: '4px' }}>
              {selectedExample.localCode}
            </div>
            <div style={{ fontSize: '13px', color: 'var(--ink-muted)', marginTop: '4px', lineHeight: 1.35 }}>
              {selectedExample.localSystem}
            </div>
            <div style={{ marginTop: '10px', fontSize: '13px', color: 'var(--amber)', fontFamily: 'var(--font-mono)' }}>
              Means nothing to another hospital
            </div>
          </div>

          {/* Stage 2: FHIR Structural Container */}
          <div style={{
            padding: '16px',
            borderRadius: '6px',
            background: morphStep >= 2 ? 'rgba(240, 253, 244, 0.7)' : 'var(--surface-recessed)',
            border: `1px solid ${morphStep >= 2 ? 'rgba(34, 197, 94, 0.4)' : 'var(--border-hairline)'}`,
            transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                2. Placed in a FHIR record
              </span>
              <span className="badge badge-ok" style={{ fontSize: '13px' }}>Structured</span>
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '15px', fontWeight: 700, color: 'var(--spruce)', marginTop: '4px' }}>
              {selectedExample.fhirField}
            </div>
            <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', marginTop: '4px', lineHeight: 1.35 }}>
              Holds the code together with the system it comes from.
            </div>
            <div style={{ marginTop: '10px', fontSize: '13px', color: 'var(--emerald)', fontFamily: 'var(--font-mono)' }}>
              A standard place for the code
            </div>
          </div>

          {/* Stage 3: Canonical LOINC Resolution */}
          <div style={{
            padding: '16px',
            borderRadius: '6px',
            background: morphStep >= 3 ? 'rgba(236, 253, 245, 0.8)' : 'var(--surface-recessed)',
            border: `1px solid ${morphStep >= 3 ? 'var(--spruce)' : 'var(--border-hairline)'}`,
            transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                3. The shared test code
              </span>
              <span className="badge badge-spruce" style={{ fontSize: '13px' }}>LOINC</span>
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '15px', fontWeight: 700, color: 'var(--spruce)', marginTop: '4px' }}>
              {selectedExample.loincCode}
            </div>
            <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', marginTop: '4px', lineHeight: 1.35 }}>
              {selectedExample.loincDisplay}
            </div>
            <div style={{ marginTop: '10px', fontSize: '13px', color: 'var(--spruce)', fontFamily: 'var(--font-mono)' }}>
              URI: http://loinc.org
            </div>
          </div>

          {/* Stage 4: SNOMED CT Semantic & Unit Binding */}
          <div style={{
            padding: '16px',
            borderRadius: '6px',
            background: morphStep >= 4 ? 'rgba(240, 253, 244, 0.9)' : 'var(--surface-recessed)',
            border: `1px solid ${morphStep >= 4 ? 'var(--emerald)' : 'var(--border-hairline)'}`,
            transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                4. What it means, and its unit
              </span>
              <span className="badge badge-ok" style={{ fontSize: '13px' }}>SNOMED CT</span>
            </div>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '15px', fontWeight: 700, color: 'var(--emerald)', marginTop: '4px' }}>
              SCT: {selectedExample.snomedCode}
            </div>
            <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', marginTop: '4px', lineHeight: 1.35 }}>
              {selectedExample.snomedDisplay}
            </div>
            <div style={{ marginTop: '10px', fontSize: '13px', color: 'var(--emerald)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
              Standard Unit: {selectedExample.unit}
            </div>
          </div>
        </div>

        {/* Semantic Challenge Footer */}
        <div style={{
          marginTop: '16px',
          padding: '10px 14px',
          background: 'var(--surface-recessed)',
          borderRadius: '4px',
          fontSize: '14px',
          color: 'var(--ink-secondary)',
          borderLeft: '3px solid var(--amber)',
          display: 'flex',
          alignItems: 'baseline',
          gap: '8px'
        }}>
          <strong style={{ color: 'var(--amber)', fontFamily: 'var(--font-mono)', fontSize: '13px', flexShrink: 0 }}>
            Why it matters:
          </strong>
          <span>{selectedExample.challenge}</span>
        </div>
      </div>

      <More title="The four code systems">
      {/* 3. Hairline 4-Authority Strip (Replaces separate card grid) */}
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
        {(lesson.theFourSystems || []).map((sys, idx) => (
          <div 
            key={idx}
            style={{ 
              padding: '16px 18px', 
              borderRight: idx < 3 ? '1px solid var(--border-hairline)' : 'none' 
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 700, color: 'var(--spruce)' }}>
                {sys.system}
              </span>
              <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
                {sys.authority}
              </span>
            </div>
            <div style={{ fontSize: '14px', color: 'var(--ink-secondary)', lineHeight: 1.4, minHeight: '34px' }}>
              {sys.role}
            </div>
            <div style={{ 
              marginTop: '8px', 
              padding: '4px 6px', 
              background: 'var(--surface-recessed)', 
              borderRadius: '3px', 
              fontFamily: 'var(--font-mono)', 
              fontSize: '13px', 
              color: 'var(--ink-primary)' 
            }}>
              {sys.example}
            </div>
          </div>
        ))}
      </div>
      </More>

      <More title={`All ${catalog.length} codes in HealthGraph`}>
      {/* 4. Open Searchable Catalog (Canvas List) */}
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
                The code list
              </h2>
              <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)', fontSize: '13px' }}>
                {filteredCatalog.length} {filteredCatalog.length === 1 ? 'code' : 'codes'}
              </span>
            </div>
            <div style={{ fontSize: '14px', color: 'var(--ink-muted)', marginTop: '2px' }}>
              What each code means, and what goes wrong without it.
            </div>
          </div>

          {/* System Pills & Search Input */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '4px' }}>
              {['ALL', 'LOINC', 'SNOMED CT', 'ICD-10-CM', 'RxNorm'].map((s) => (
                <button
                  key={s}
                  onClick={() => setSelectedSystem(s)}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    fontSize: '13px',
                    fontFamily: 'var(--font-mono)',
                    background: selectedSystem === s ? 'var(--spruce-light)' : 'transparent',
                    color: selectedSystem === s ? 'var(--spruce)' : 'var(--ink-secondary)',
                    border: selectedSystem === s ? '1px solid var(--spruce)' : '1px solid var(--border-hairline)',
                    cursor: 'pointer',
                    fontWeight: selectedSystem === s ? 600 : 400
                  }}
                >
                  {s === 'ALL' ? 'All' : s}
                </button>
              ))}
            </div>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 8px',
              background: 'var(--surface-white)',
              borderRadius: '4px',
              border: '1px solid var(--border-hairline)',
              width: '220px'
            }}>
              <Search size={12} color="var(--ink-muted)" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search code, name..."
                style={{
                  border: 'none',
                  background: 'transparent',
                  outline: 'none',
                  width: '100%',
                  fontSize: '13px',
                  fontFamily: 'inherit'
                }}
              />
            </div>
          </div>
        </div>

        {/* Catalog Table */}
        <table className="open-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th style={{ width: '180px' }}>System</th>
              <th style={{ width: '140px' }}>Code</th>
              <th style={{ width: '220px' }}>Used in</th>
              <th>What it means</th>
            </tr>
          </thead>
          <tbody>
            {filteredCatalog.length === 0 ? (
              <tr>
                <td colSpan="4" style={{ padding: '40px', textAlign: 'center', color: 'var(--ink-muted)', fontFamily: 'var(--font-mono)', fontSize: '14px' }}>
                  No terminology entries match the current query.
                </td>
              </tr>
            ) : (
              filteredCatalog.map((item, idx) => (
                <tr key={`${item.system}-${item.code}-${idx}`}>
                  <td style={{ verticalAlign: 'top', paddingTop: '14px' }}>
                    <span className="badge badge-neutral" style={{ fontSize: '13px', fontWeight: 600, display: 'inline-block', marginBottom: '3px' }}>
                      {item.systemName}
                    </span>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--ink-muted)', wordBreak: 'break-all' }}>
                      {item.system}
                    </div>
                  </td>
                  <td style={{ verticalAlign: 'top', paddingTop: '14px' }}>
                    <code style={{ fontFamily: 'var(--font-mono)', fontSize: '14px', fontWeight: 700, color: 'var(--ink-primary)' }}>
                      {item.code}
                    </code>
                  </td>
                  <td style={{ verticalAlign: 'top', paddingTop: '14px' }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--spruce)' }}>
                      {item.usedInResource}.{item.usedInField}
                    </span>
                  </td>
                  <td style={{ verticalAlign: 'top', paddingTop: '12px', paddingBottom: '14px' }}>
                    <div style={{ fontWeight: 600, fontSize: '15px', color: 'var(--ink-primary)', marginBottom: '2px' }}>
                      {item.display}
                    </div>
                    <div style={{ fontSize: '14px', color: 'var(--ink-secondary)', lineHeight: 1.4 }}>
                      {item.clinicalMeaning}
                    </div>
                    <div style={{
                      marginTop: '6px',
                      padding: '6px 10px',
                      background: 'var(--surface-recessed)',
                      borderRadius: '4px',
                      fontSize: '13px',
                      color: 'var(--ink-secondary)',
                      borderLeft: '2px solid var(--amber)'
                    }}>
                      <strong style={{ color: 'var(--amber)', fontSize: '13px' }}>Without it: </strong>
                      {item.interopChallenge}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      </More>
      </div>
    </>
  );
}

