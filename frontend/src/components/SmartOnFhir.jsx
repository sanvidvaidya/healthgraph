import React, { useState, useEffect } from 'react';
import PageTop, { More, Raw } from './PageTop';
import { api } from '../api';

const STEPS = ['Find the server', 'Make a secret', 'Swap it for a pass', 'Fetch the records'];
const PRACTICE = { id: 'practice', name: 'HealthGraph practice server', description: 'Made-up patients. All four steps work here.' };
const TYPES = { Condition: 'Conditions', Observation: 'Results', MedicationRequest: 'Medicines', Encounter: 'Visits' };

/** The four steps of a SMART App Launch. Only the practice server can be signed in to: a real
    server hands out its codes on its own login page, which this page does not have. */
export default function SmartOnFhir({ setCurrentTab, selectedPatientId = 'PAT-VANCE-01' }) {
  const [servers, setServers] = useState([PRACTICE]);
  const [server, setServer] = useState(PRACTICE);
  const [address, setAddress] = useState('');
  const [config, setConfig] = useState(null);
  const [secret, setSecret] = useState(null);
  const [pass, setPass] = useState(null);
  const [records, setRecords] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.getSmartPresets()
      .then((list) => setServers([PRACTICE, ...(list || [])]))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    let current = true;
    setConfig(null); setSecret(null); setPass(null); setRecords(null); setError('');
    setBusy('Asking the server.');
    (server.iss ? api.discoverSmart(server.iss).then((r) => r.smart_configuration) : api.getPracticeServer())
      .then((found) => { if (current) setConfig(found); })
      .catch((err) => { if (current) setError(err.message); })
      .finally(() => { if (current) setBusy(''); });
    return () => { current = false; };
  }, [server, selectedPatientId]);

  const attempt = async (label, work) => {
    setBusy(label); setError('');
    try { await work(); } catch (err) { setError(err.message); } finally { setBusy(''); }
  };

  const practice = !server.iss;
  const done = records ? 4 : pass ? 3 : secret ? 2 : config ? 1 : 0;
  const next = [
    null,
    ['Make a secret', () => attempt('Making a secret.', async () => setSecret(await api.makePkce()))],
    ['Get a pass', () => attempt('Signing in.', async () => setPass(await api.signInToPractice(selectedPatientId, secret)))],
    ['Fetch the records', () => attempt('Fetching.', async () => setRecords(await api.countRecords(pass.patient, Object.keys(TYPES))))],
  ][done];

  return (
    <>
      <PageTop tab="smart" lead="The four steps an app takes to read a hospital's records. You can do all four on HealthGraph's own practice server. No real hospital is connected.">
        <ol className="rec-chain ord-chain page-steps" data-count="4">
          {STEPS.map((label, i) => (
            <li key={label} data-shown={done >= i} aria-current={done === i ? 'step' : undefined}><span>Step {i + 1}{done > i && ', done'}</span><strong>{label}</strong></li>
          ))}
        </ol>
        <div className="rec-orders">
          {next && practice && <button className="page-go" onClick={next[1]} disabled={!!busy}>{busy || next[0]}</button>}
          {done === 4 && <button className="page-go" onClick={() => setCurrentTab('dossier')}>Open the record</button>}
        </div>
      </PageTop>

      <div className="rec-wrap rec-page page-body">
        {error && <p role="alert" className="page-alert"><strong>That didn't work.</strong> {error}</p>}

        <section>
          <h2>Which server?</h2>
          <div className="page-choices" role="group" aria-label="Server">
            {servers.map((s) => <button key={s.id} aria-pressed={server.id === s.id} onClick={() => setServer(s)}><strong>{s.name}</strong><span>{s.description}</span></button>)}
          </div>
          <form className="page-address" onSubmit={(e) => { e.preventDefault(); setServer({ id: 'custom', iss: address.trim() }); }}>
            <label htmlFor="smart-address">Or another server's address</label>
            <input id="smart-address" type="url" required value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://fhir.hospital.org/r4" />
            <button>Ask it</button>
          </form>
          {!practice && <p role="status">{busy || (config ? "This server answered step 1. The other steps need its own login page, so this page stops here." : 'This server did not describe how to connect.')}</p>}
        </section>

        {records && (
          <section>
            <h2>What came back</h2>
            <dl className="page-counts">
              {Object.entries(TYPES).map(([type, label]) => <div key={type}><dt>{label}</dt><dd>{records[type]}</dd></div>)}
            </dl>
          </section>
        )}

        {config && <Raw title="What the server said about itself" data={config} />}
        {secret && (
          <More title="The secret, and the scrambled copy sent first">
            <p>The app sends the scrambled copy when it asks to sign in, and shows the secret when it collects the pass. A thief who sees only the first message can't use it.</p>
            <pre className="raw">{`Secret:         ${secret.verifier}\nScrambled copy: ${secret.challenge}`}</pre>
          </More>
        )}
        {pass && <Raw title="The pass (simulated)" data={pass} />}
      </div>
    </>
  );
}
