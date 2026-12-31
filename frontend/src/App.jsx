import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import Header from './components/Header';
import Intro from './components/Intro';
import HomeNarrative from './components/HomeNarrative';
import InteropLab from './components/InteropLab';
import PatientDossier from './components/PatientDossier';
import RelationshipGraph from './components/RelationshipGraph';
import QualityLedger from './components/QualityLedger';
import TerminologyMap from './components/TerminologyMap';
import ArchitectureAndApi from './components/ArchitectureAndApi';
import EhrSimulator from './components/EhrSimulator';
import RosettaStone from './components/RosettaStone';
import ClinicalCopilot from './components/ClinicalCopilot';
import PrivacySandbox from './components/PrivacySandbox';
import ActuarialSandbox from './components/ActuarialSandbox';
import ResourceInspector from './components/ResourceInspector';
import RecordUploader from './components/RecordUploader';
import CommandPalette from './components/CommandPalette';
import SmartOnFhir from './components/SmartOnFhir';
import SubscriptionsConsole from './components/SubscriptionsConsole';
import PharmacogenomicsLab from './components/PharmacogenomicsLab';
import BenchmarkLab from './components/BenchmarkLab';
import EngineStatus from './components/EngineStatus';
import { api } from './api';
import EditedRecordBanner from './components/EditedRecordBanner';
import ErrorBoundary from './components/ErrorBoundary';

const VALID_TABS = new Set([
  'narrative', 'smart', 'subscriptions', 'pgx', 'benchmark', 'ehr-sim', 'rosetta', 'copilot', 'privacy',
  'actuarial', 'pipeline', 'dossier', 'graph', 'quality', 'terminology', 'api',
]);

export default function App() {
  const [currentTab, setCurrentTab] = useState(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab && VALID_TABS.has(tab) ? tab : 'narrative';
  });

  // Keep ?tab= in the address bar so any screen can be linked to directly.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (currentTab === 'narrative') url.searchParams.delete('tab');
    else url.searchParams.set('tab', currentTab);
    window.history.replaceState(null, '', url);
  }, [currentTab]);
  const [selectedPatientId, setSelectedPatientId] = useState('PAT-VANCE-01');
  const [patients, setPatients] = useState([]);
  const [stats, setStats] = useState(null);
  const [inspector, setInspector] = useState({
    isOpen: false,
    resourceType: '',
    resourceId: ''
  });
  const [isUploaderOpen, setIsUploaderOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  // Initial data load
  useEffect(() => {
    async function initData() {
      try {
        const [statsData, patientsData] = await Promise.all([
          api.getStats(),
          api.getPatients()
        ]);
        setStats(statsData);
        setPatients(patientsData);
        if (patientsData && patientsData.length > 0 && !selectedPatientId) {
          setSelectedPatientId(patientsData[0].id);
        }
      } catch (err) {
        console.error('Failed to load initial system data:', err);
      }
    }
    initData();
  }, []);

  // Counts imports and resets, so an open page rereads the records even when the patient stays the same.
  const [recordsVersion, setRecordsVersion] = useState(0);
  const handleImportSuccess = async (importedPatientId) => {
    try {
      const [statsData, patientsData] = await Promise.all([
        api.getStats(),
        api.getPatients()
      ]);
      setStats(statsData);
      setPatients(patientsData);
      setRecordsVersion((n) => n + 1);
      if (importedPatientId) {
        setSelectedPatientId(importedPatientId);
        setCurrentTab('dossier');
      }
    } catch (err) {
      console.error('Failed to reload data after import:', err);
    }
  };

  const handleSelectResource = (resourceType, resourceId) => {
    setInspector({
      isOpen: true,
      resourceType,
      resourceId
    });
  };

  const handleCloseInspector = () => {
    setInspector(prev => ({ ...prev, isOpen: false }));
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--canvas-bg)' }}>
      <Intro />
      {/* Sticky Top Header Instrument */}
      <Header
        currentTab={currentTab}
        setCurrentTab={setCurrentTab}
        selectedPatientId={selectedPatientId}
        setSelectedPatientId={setSelectedPatientId}
        patients={patients}
        onOpenUploader={() => setIsUploaderOpen(true)}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
      />

      <EngineStatus home={currentTab === 'narrative'} />

      <EditedRecordBanner />

      {/* Main View Transition Container (Motion) */}
      <main key={recordsVersion} style={{ flex: 1 }}>
        {/* One screen failing must never blank the whole site. */}
        <ErrorBoundary resetKey={currentTab}>
        <AnimatePresence mode="wait">
          {currentTab === 'narrative' && (
            <motion.div
              key="narrative"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              <HomeNarrative
                setCurrentTab={setCurrentTab}
                setSelectedPatientId={setSelectedPatientId}
                onSelectResource={handleSelectResource}
              />
            </motion.div>
          )}

          {currentTab === 'pipeline' && (
            <motion.div
              key="pipeline"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <InteropLab onSelectResource={handleSelectResource} />
            </motion.div>
          )}

          {currentTab === 'dossier' && (
            <motion.div
              key="dossier"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <PatientDossier
                patientId={selectedPatientId}
                setPatientId={setSelectedPatientId}
                patients={patients}
                onSelectResource={handleSelectResource}
                setCurrentTab={setCurrentTab}
              />
            </motion.div>
          )}

          {currentTab === 'graph' && (
            <motion.div
              key="graph"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <RelationshipGraph
                key={selectedPatientId}
                patientId={selectedPatientId}
                onSelectResource={handleSelectResource}
              />
            </motion.div>
          )}

          {currentTab === 'quality' && (
            <motion.div
              key="quality"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <QualityLedger onSelectResource={handleSelectResource} />
            </motion.div>
          )}

          {currentTab === 'terminology' && (
            <motion.div
              key="terminology"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <TerminologyMap onSelectResource={handleSelectResource} />
            </motion.div>
          )}

          {currentTab === 'api' && (
            <motion.div
              key="api"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <ArchitectureAndApi />
            </motion.div>
          )}

          {currentTab === 'ehr-sim' && (
            <motion.div
              key="ehr-sim"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <EhrSimulator
                key={selectedPatientId}
                selectedPatientId={selectedPatientId}
                onSelectResource={handleSelectResource}
                setCurrentTab={setCurrentTab}
              />
            </motion.div>
          )}

          {currentTab === 'rosetta' && (
            <motion.div
              key="rosetta"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <RosettaStone
                onSelectResource={handleSelectResource}
                onImportSuccess={handleImportSuccess}
              />
            </motion.div>
          )}

          {currentTab === 'copilot' && (
            <motion.div
              key="copilot"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <ClinicalCopilot
                setSelectedPatientId={setSelectedPatientId}
                selectedPatientId={selectedPatientId}
                onSelectResource={handleSelectResource}
              />
            </motion.div>
          )}

          {currentTab === 'privacy' && (
            <motion.div
              key="privacy"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <PrivacySandbox
                key={selectedPatientId}
                selectedPatientId={selectedPatientId}
                onSelectResource={handleSelectResource}
                onImportSuccess={handleImportSuccess}
              />
            </motion.div>
          )}

          {currentTab === 'actuarial' && (
            <motion.div
              key="actuarial"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <ActuarialSandbox
                onSelectResource={handleSelectResource}
                setCurrentTab={setCurrentTab}
                setSelectedPatientId={setSelectedPatientId}
              />
            </motion.div>
          )}

          {currentTab === 'smart' && (
            <motion.div
              key="smart"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <SmartOnFhir
                selectedPatientId={selectedPatientId}
                onSelectResource={handleSelectResource}
                setCurrentTab={setCurrentTab}
              />
            </motion.div>
          )}

          {currentTab === 'subscriptions' && (
            <motion.div
              key="subscriptions"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <SubscriptionsConsole
                selectedPatientId={selectedPatientId}
                setCurrentTab={setCurrentTab}
              />
            </motion.div>
          )}

          {currentTab === 'benchmark' && (
            <motion.div
              key="benchmark"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <BenchmarkLab />
            </motion.div>
          )}

          {currentTab === 'pgx' && (
            <motion.div
              key="pgx"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              <PharmacogenomicsLab
                patientId={selectedPatientId}
              />
            </motion.div>
          )}
        </AnimatePresence>
        </ErrorBoundary>
      </main>

      {/* Global Technical Resource Inspection Surface Drawer (Motion) */}
      <ResourceInspector
        resourceType={inspector.resourceType}
        resourceId={inspector.resourceId}
        isOpen={inspector.isOpen}
        onClose={handleCloseInspector}
        onSelectResource={handleSelectResource}
      />

      {/* Synthetic Record Uploader Modal */}
      <RecordUploader
        isOpen={isUploaderOpen}
        onClose={() => setIsUploaderOpen(false)}
        onImportSuccess={handleImportSuccess}
      />

      {/* Global Clinician Command Palette */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        setCurrentTab={setCurrentTab}
        setSelectedPatientId={setSelectedPatientId}
        patients={patients}
        onOpenUploader={() => setIsUploaderOpen(true)}
        onSelectResource={handleSelectResource}
      />

      {/* Technical Instrument Footer */}
      <footer style={{
        background: 'var(--surface-recessed)',
        borderTop: '1px solid var(--border-medium)',
        padding: '24px 20px',
        fontSize: '12px',
        color: 'var(--ink-secondary)'
      }}>
        <div style={{
          maxWidth: '1200px',
          margin: '0 auto',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px'
        }}>
          <div>HealthGraph is a working prototype. Every patient here is made up. It is not for medical use.</div>
          {stats && <div>{stats.totalResources} records, {stats.patientCount} patients, {stats.danglingReferencesCount} broken link{stats.danglingReferencesCount === 1 ? '' : 's'}</div>}
        </div>
      </footer>
    </div>
  );
}
