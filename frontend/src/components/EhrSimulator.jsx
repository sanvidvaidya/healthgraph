import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Monitor, 
  Sparkles, 
  ExternalLink, 
  AlertCircle, 
  CheckCircle2, 
  ShieldAlert, 
  ChevronRight, 
  Plus, 
  FileText, 
  Pill, 
  Stethoscope, 
  Activity, 
  Code, 
  Play, 
  Layers,
  ArrowUpRight,
  RefreshCw,
  Cpu
} from 'lucide-react';
import PageTop, { More, words } from './PageTop';
import { api } from '../api';

export default function EhrSimulator({ onSelectResource, setCurrentTab, selectedPatientId: patientId = 'PAT-VANCE-01' }) {
  // The cohort as the bundle holds it, so this screen can never show a patient who is not there.
  const [patients, setPatients] = useState([]);
  useEffect(() => {
    api.getPatients()
      .then(list => setPatients(list || []))
      .catch(() => {});
  }, []);
  const [activeTab, setActiveTab] = useState('orders'); // 'orders' | 'chart' | 'json'
  const [patientCards, setPatientCards] = useState([]);
  const [orderCards, setOrderCards] = useState([]);
  const [selectedOrders, setSelectedOrders] = useState(['Empagliflozin 10mg PO Daily (Jardiance)']);
  const [signedState, setSignedState] = useState(false);
  // The engine's answer to the last signing attempt. The screen used to throw
  // it away and turn green even when a card said the order must not be signed.
  const [signResult, setSignResult] = useState(null);
  const [loadingHook, setLoadingHook] = useState(false);
  // Counts changes to the order or the patient. An answer asked for before the last change is dropped.
  const version = useRef(0);
  const [activeCardView, setActiveCardView] = useState('formatted'); // 'formatted' | 'raw'

  const catalogOrders = [
    { id: 'empagliflozin', name: 'Empagliflozin 10mg PO Daily (Jardiance)', category: 'SGLT2 Inhibitor', tier: 'Tier 2 Preferred' },
    { id: 'semaglutide', name: 'Semaglutide 0.5mg SQ Weekly (Ozempic)', category: 'GLP-1 Receptor Agonist', tier: 'Non-Formulary / PA Req' },
    { id: 'cardiac_mri', name: 'Cardiac MRI with Contrast (Stress Perfusion)', category: 'Advanced Diagnostic', tier: 'AUC Pre-Auth Req' },
    { id: 'atorvastatin', name: 'Atorvastatin 40mg PO Daily (Lipitor)', category: 'HMG-CoA Reductase Inhibitor', tier: 'Tier 1 Generic' },
    { id: 'metformin', name: 'Metformin HCl 1000mg PO Twice Daily', category: 'Biguanide', tier: 'Tier 1 Generic' }
  ];

  // Trigger patient-view hook when patient changes
  useEffect(() => {
    let current = true;
    async function triggerPatientView() {
      setPatientCards([]);
      setLoadingHook(true);
      try {
        const res = await api.callCdsHook('patient-view', patientId);
        if (current) setPatientCards(res.cards || []);
      } catch (err) {
        console.error('Failed to trigger patient-view hook:', err);
      } finally {
        if (current) setLoadingHook(false);
      }
    }
    triggerPatientView();
    return () => { current = false; };
  }, [patientId]);

  // Trigger order-select hook when order selections change
  useEffect(() => {
    const asked = ++version.current;
    setSignedState(false);
    setSignResult(null);
    setOrderCards([]);
    async function triggerOrderSelect() {
      if (selectedOrders.length === 0) {
        setOrderCards([]);
        return;
      }
      try {
        const res = await api.callCdsHook('order-select', patientId, { selections: selectedOrders });
        if (asked === version.current) setOrderCards(res.cards || []);
      } catch (err) {
        console.error('Failed to trigger order-select hook:', err);
      }
    }
    triggerOrderSelect();
  }, [selectedOrders, patientId]);

  const handleToggleOrder = (orderName) => {
    setSelectedOrders(prev => 
      prev.includes(orderName) 
        ? prev.filter(o => o !== orderName) 
        : [...prev, orderName]
    );
  };

  const handleSignOrders = async () => {
    const asked = ++version.current;
    setLoadingHook(true);
    try {
      const res = await api.callCdsHook('order-sign', patientId, { orders: selectedOrders });
      if (asked !== version.current) return;
      const cards = res.cards || [];
      setOrderCards(cards);
      const blocked = cards.some(card => card.indicator === 'critical' || (card.hardStops || 0) > 0);
      setSignResult({ blocked, cards });
      // Only a clean check signs the order.
      setSignedState(!blocked);
    } catch (err) {
      console.error('Sign error:', err);
      if (asked !== version.current) return;
      setSignResult({ blocked: true, cards: [], error: 'The signing check could not be run, so nothing was signed.' });
      setSignedState(false);
    } finally {
      setLoadingHook(false);
    }
  };

  // Read from the loaded patient record. Anything the record does not hold says so,
  // rather than borrowing a name, a ward or an allergy from nowhere.
  const current = patients.find(p => p.id === patientId);
  const patientDemographics = {
    name: current?.name || patientId,
    mrn: current?.mrn || 'Not recorded',
    dob: current?.birthDate || 'Not recorded',
    sex: current?.gender ? current.gender[0].toUpperCase() + current.gender.slice(1) : 'Not recorded',
    location: current?.managingOrg || 'Not recorded',
    attending: 'Not recorded in this bundle',
    allergies: 'No allergy records in this bundle'
  };

  return (
    <>
      <PageTop tab="ehr-sim" lead="A practice screen for ordering medicines. Tick an order, and the rules answer before it is signed. It is not connected to any real hospital system." />
      <div className="rec-wrap page-body">
      {/* 3D Perspective Monitor Shell */}
      <div style={{
        perspective: '1200px',
        marginBottom: '32px'
      }}>
        <div style={{
          borderRadius: '14px',
          overflow: 'hidden',
          background: '#0B2A30',
          border: '2px solid rgba(13, 148, 136, 0.3)',
          transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
        }}>
          {/* EHR Top Header Bar */}
          <div style={{
            background: '#0B2A30',
            padding: '10px 18px',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            color: '#FFF'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <span style={{
                fontWeight: 800,
                fontSize: '15px',
                fontFamily: 'var(--font-mono)',
                color: '#5EEAD4'
              }}>
                Practice screen, made-up patients only
              </span>
            </div>

          </div>

          {/* Patient Banner Bar */}
          <div style={{
            background: '#0B2A30',
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            color: '#F8FAFC'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div style={{
                width: '38px',
                height: '38px',
                borderRadius: '50%',
                background: 'rgba(255,255,255,0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '15px'
              }}>
                {patientDemographics.name.split(' ').map(n => n[0]).join('')}
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ fontSize: '16px', fontWeight: 700 }}>{patientDemographics.name}</span>
                  <span style={{ fontSize: '14px', fontFamily: 'var(--font-mono)', opacity: 0.8 }}>{patientDemographics.mrn}</span>
                </div>
                <div style={{ fontSize: '13px', opacity: 0.75, display: 'flex', gap: '12px', marginTop: '2px' }}>
                  <span>DOB: {patientDemographics.dob}</span>
                  <span>Sex: {patientDemographics.sex}</span>
                  <span>Loc: {patientDemographics.location}</span>
                </div>
              </div>
            </div>

            <div style={{ fontSize: '13px', textAlign: 'right' }}>
              <div style={{ color: '#F87171', fontWeight: 600 }}>Allergies: {patientDemographics.allergies}</div>
              <div style={{ opacity: 0.8 }}>Attending: {patientDemographics.attending}</div>
            </div>
          </div>

          {/* Split-Screen Workspace */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1.1fr) minmax(360px, 1fr)' }}>
            {/* Left Column: Clinician Order Desk */}
            <div style={{
              background: '#0B2A30',
              padding: '20px',
              borderRight: '1px solid rgba(255,255,255,0.08)',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '15px', fontWeight: 700, color: '#E2E8F0' }}>
                  Choose orders
                </span>
                <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: '#94A3B8' }}>
                  Each tick runs the rules
                </span>
              </div>

              {/* Order Selection Catalog */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {catalogOrders.map(item => {
                  const isSelected = selectedOrders.includes(item.name);
                  return (
                    <div
                      key={item.id}
                      onClick={() => handleToggleOrder(item.name)}
                      style={{
                        padding: '12px 14px',
                        borderRadius: '8px',
                        background: isSelected 
                          ? 'rgba(13, 148, 136, 0.22)'
                          : 'rgba(255,255,255,0.03)',
                        border: isSelected 
                          ? '1px solid #5EEAD4'
                          : '1px solid rgba(255,255,255,0.08)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '4px',
                          border: isSelected ? 'none' : '1px solid rgba(255,255,255,0.3)',
                          background: isSelected ? '#5EEAD4' : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#FFF',
                          fontSize: '13px',
                          fontWeight: 700
                        }}>
                          {isSelected && '✓'}
                        </div>
                        <div>
                          <div style={{ fontSize: '15px', fontWeight: 600, color: '#F8FAFC' }}>{item.name}</div>
                          <div style={{ fontSize: '13px', color: '#94A3B8' }}>{item.category}</div>
                        </div>
                      </div>
                      <span style={{
                        fontSize: '13px',
                        fontFamily: 'var(--font-mono)',
                        padding: '2px 8px',
                        borderRadius: '4px',
                        background: item.tier.includes('Non-Formulary') ? 'rgba(239, 68, 68, 0.2)' : 'rgba(255,255,255,0.06)',
                        color: item.tier.includes('Non-Formulary') ? '#FCA5A5' : '#CBD5E1',
                        border: '1px solid rgba(255,255,255,0.1)'
                      }}>
                        {item.tier}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Order Sign Action Bar */}
              <div style={{
                marginTop: 'auto',
                paddingTop: '16px',
                borderTop: '1px solid rgba(255,255,255,0.08)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between'
              }}>
                <div style={{ fontSize: '14px', color: signResult?.blocked ? '#FCA5A5' : '#94A3B8' }}>
                  {signResult?.blocked
                    ? (signResult.error || 'Not signed: the check found a hard stop. See the cards on the right.')
                    : `${selectedOrders.length} order${selectedOrders.length !== 1 ? 's' : ''} waiting to be signed`}
                </div>
                <button
                  onClick={handleSignOrders}
                  disabled={selectedOrders.length === 0}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '8px 18px',
                    borderRadius: '6px',
                    background: signResult?.blocked
                      ? '#B91C1C'
                      : signedState
                      ? '#10B981' 
                      : '#0F766E',
                    color: '#FFF',
                    fontSize: '14px',
                    fontWeight: 700,
                    border: 'none',
                    cursor: selectedOrders.length === 0 ? 'not-allowed' : 'pointer',
                    opacity: selectedOrders.length === 0 ? 0.5 : 1,
                    boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <CheckCircle2 size={14} />
                  {signResult?.blocked
                    ? 'Blocked: not signed'
                    : signedState ? 'Signed in this practice screen' : 'Check and sign'}
                </button>
              </div>
            </div>

            {/* Right Column: Live CDS Hooks 2.0 Card Feed */}
            <div style={{
              background: '#071B21',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              overflowY: 'auto'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Cpu size={16} color="#5EEAD4" />
                  <span style={{ fontSize: '15px', fontWeight: 700, color: '#E2E8F0' }}>
                    What the rules say
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    onClick={() => setActiveCardView(activeCardView === 'formatted' ? 'raw' : 'formatted')}
                    style={{
                      background: 'rgba(255,255,255,0.06)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '4px',
                      padding: '3px 8px',
                      color: '#94A3B8',
                      fontSize: '13px',
                      fontFamily: 'var(--font-mono)',
                      cursor: 'pointer'
                    }}
                  >
                    {activeCardView === 'formatted' ? 'Show raw answer' : 'Show cards'}
                  </button>
                </div>
              </div>

              {/* JSON Spec View */}
              {activeCardView === 'raw' ? (
                <div style={{
                  background: 'rgba(0,0,0,0.5)',
                  padding: '14px',
                  borderRadius: '8px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '13px',
                  color: '#A7F3D0',
                  overflowX: 'auto',
                  border: '1px solid rgba(255,255,255,0.1)'
                }}>
                  <pre>{JSON.stringify({ patientViewCards: patientCards, orderSelectCards: orderCards }, null, 2)}</pre>
                </div>
              ) : (
                /* Formatted CDS Cards Feed */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {/* Order-Select Cards */}
                  {orderCards.map(card => {
                    const isWarn = card.indicator === 'warning';
                    const isCrit = card.indicator === 'critical';
                    const accentColor = isCrit ? '#EF4444' : isWarn ? '#F59E0B' : '#10B981';
                    const bgGlow = isCrit ? 'rgba(239, 68, 68, 0.08)' : isWarn ? 'rgba(245, 158, 11, 0.08)' : 'rgba(16, 185, 129, 0.08)';

                    return (
                      <motion.div
                        key={card.uuid || card.summary}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        style={{
                          borderRadius: '10px',
                          background: bgGlow,
                          border: `1px solid ${accentColor}40`,
                          padding: '16px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '10px',
                          boxShadow: `0 4px 16px ${accentColor}15`
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {isCrit ? <ShieldAlert size={16} color={accentColor} /> : isWarn ? <AlertCircle size={16} color={accentColor} /> : <CheckCircle2 size={16} color={accentColor} />}
                            <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: accentColor }}>
                              About this order: {words(card.indicator)}
                            </span>
                          </div>
                          {card.source && (
                            <span style={{ fontSize: '13px', color: '#94A3B8', fontFamily: 'var(--font-mono)' }}>
                              Source: {card.source.label}
                            </span>
                          )}
                        </div>

                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#F8FAFC' }}>
                          {card.summary}
                        </div>

                        <div style={{ fontSize: '14px', color: '#CBD5E1', lineHeight: '1.5' }}>
                          {card.detail}
                        </div>

                        {/* Interactive Suggestions */}
                        {card.suggestions && card.suggestions.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                            {card.suggestions.map(sug => (
                              <button
                                key={sug.uuid || sug.label}
                                onClick={() => {
                                  if (sug.label.includes('Empagliflozin')) {
                                    setSelectedOrders(['Empagliflozin 10mg PO Daily (Jardiance)']);
                                  }
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '8px 12px',
                                  borderRadius: '6px',
                                  background: 'rgba(255,255,255,0.08)',
                                  border: '1px solid rgba(255,255,255,0.15)',
                                  color: '#FFF',
                                  fontSize: '14px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  textAlign: 'left',
                                  transition: 'all 0.15s ease'
                                }}
                              >
                                <span>{sug.label}</span>
                                <Plus size={14} color="#5EEAD4" />
                              </button>
                            ))}
                          </div>
                        )}

                        {/* SMART on FHIR Launch Links */}
                        {card.links && card.links.length > 0 && (
                          <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                            {card.links.map(link => (
                              <button
                                key={link.label}
                                onClick={() => setCurrentTab && setCurrentTab('dossier')}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  background: '#0F766E',
                                  color: '#FFF',
                                  fontSize: '13px',
                                  fontWeight: 700,
                                  border: 'none',
                                  cursor: 'pointer'
                                }}
                              >
                                <ExternalLink size={12} />
                                {link.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </motion.div>
                    );
                  })}

                  {/* Patient-View Cards (HCC Recapture & Quality Gaps) */}
                  {patientCards.length > 0 && <More title={`Also in this patient's record (${patientCards.length})`} open={patientCards.some((c) => c.indicator === 'critical')}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {patientCards.map(card => {
                    const isWarn = card.indicator === 'warning';
                    const isCrit = card.indicator === 'critical';
                    const accentColor = isCrit ? '#EF4444' : isWarn ? '#F59E0B' : '#5EEAD4';
                    const bgGlow = isCrit ? 'rgba(239, 68, 68, 0.08)' : isWarn ? 'rgba(245, 158, 11, 0.08)' : 'rgba(13, 148, 136, 0.08)';

                    return (
                      <motion.div
                        key={card.uuid || card.summary}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        style={{
                          borderRadius: '10px',
                          background: bgGlow,
                          border: `1px solid ${accentColor}40`,
                          padding: '16px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '10px',
                          boxShadow: `0 4px 16px ${accentColor}15`
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <Activity size={16} color={accentColor} />
                            <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: accentColor }}>
                              About this patient: {words(card.indicator)}
                            </span>
                          </div>
                          {card.source && (
                            <span style={{ fontSize: '13px', color: '#94A3B8', fontFamily: 'var(--font-mono)' }}>
                              Source: {card.source.label}
                            </span>
                          )}
                        </div>

                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#F8FAFC' }}>
                          {card.summary}
                        </div>

                        <div style={{ fontSize: '14px', color: '#CBD5E1', lineHeight: '1.5' }}>
                          {card.detail}
                        </div>

                        {card.suggestions && card.suggestions.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                            {card.suggestions.map(sug => (
                              <div
                                key={sug.uuid || sug.label}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '8px 12px',
                                  borderRadius: '6px',
                                  background: 'rgba(255,255,255,0.06)',
                                  border: '1px solid rgba(255,255,255,0.1)',
                                  color: '#FFF',
                                  fontSize: '14px',
                                  fontWeight: 600
                                }}
                              >
                                <span>{sug.label}</span>
                                <span style={{ fontSize: '13px', fontFamily: 'var(--font-mono)', color: '#34D399' }}>Suggested</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {card.links && card.links.length > 0 && (
                          <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
                            {card.links.map(link => (
                              <button
                                key={link.label}
                                onClick={() => setCurrentTab && setCurrentTab('dossier')}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  background: 'rgba(255,255,255,0.12)',
                                  color: '#FFF',
                                  fontSize: '13px',
                                  fontWeight: 600,
                                  border: '1px solid rgba(255,255,255,0.2)',
                                  cursor: 'pointer'
                                }}
                              >
                                <ArrowUpRight size={12} />
                                {link.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </motion.div>
                    );
                  })}
                  </div>
                  </More>}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      </div>
    </>
  );
}
