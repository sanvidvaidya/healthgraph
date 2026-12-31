import React from 'react';
import { Search, Upload } from 'lucide-react';

// Every screen, grouped by the question it answers. ?tab= links still reach each one.
export const SECTIONS = [
  { name: 'Patient', tabs: [['dossier', 'Record'], ['graph', 'Connections'], ['privacy', 'Privacy']] },
  { name: 'Orders', tabs: [['pgx', 'Check an order'], ['ehr-sim', 'Ordering screen'], ['copilot', 'Ask the record']] },
  { name: 'Data', tabs: [['rosetta', 'Convert a message'], ['pipeline', 'Checks on arrival'], ['terminology', 'Codes'], ['smart', 'Connect a hospital'], ['subscriptions', 'Live alerts']] },
  { name: 'Proof', tabs: [['benchmark', 'Test the rules'], ['quality', 'Data quality'], ['actuarial', 'Cost model'], ['api', 'How it is built']] },
];

export default function Header({ currentTab, setCurrentTab, selectedPatientId, setSelectedPatientId, patients, onOpenUploader, onOpenCommandPalette }) {
  const section = SECTIONS.find((s) => s.tabs.some(([id]) => id === currentTab));
  const go = (tab) => { setCurrentTab(tab); window.scrollTo(0, 0); };

  return (
    <header className="hg-header" data-home={!section}>
      <div className="hg-bar">
        <button className="hg-brand" onClick={() => go('narrative')} aria-label="HealthGraph, home">
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d="M6 7v14M22 7v14M6 14h16" />
            <circle cx="6" cy="6" r="4" /><circle cx="6" cy="22" r="4" /><circle cx="22" cy="6" r="4" /><circle cx="22" cy="22" r="4" className="hg-hot" />
          </svg>
          HealthGraph
        </button>
        <nav aria-label="Main">
          {SECTIONS.map((s) => (
            <button key={s.name} onClick={() => go(s.tabs[0][0])} data-on={s === section} aria-current={s === section ? 'page' : undefined}>{s.name}</button>
          ))}
        </nav>
        <div className="hg-tools">
          <button onClick={onOpenUploader} title="Import a record"><Upload size={15} aria-hidden /><span>Import</span></button>
          <button onClick={onOpenCommandPalette} title="Search (Ctrl+K)" aria-label="Search"><Search size={15} aria-hidden /><span>Search</span></button>
        </div>
      </div>
      {section && (
        <div className="hg-sub">
          <nav aria-label={section.name}>
            {section.tabs.map(([id, label]) => (
              <button key={id} onClick={() => go(id)} data-on={id === currentTab} aria-current={id === currentTab ? 'page' : undefined}>{label}</button>
            ))}
          </nav>
          {(section.name === 'Patient' || section.name === 'Orders') && patients.length > 0 && (
            <label>
              <span>Patient</span>
              <select value={selectedPatientId || ''} onChange={(e) => setSelectedPatientId(e.target.value)}>
                {patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
    </header>
  );
}
