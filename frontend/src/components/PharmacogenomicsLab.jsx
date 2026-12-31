import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { describeOrder, geneName, geneResult, plainRisk, withoutBrand } from '../orderCheck';
import Heartbeat from './Heartbeat';
import WhatIfPanel from './WhatIfPanel';

const FIRST = ['Clopidogrel (Plavix)', 'Codeine / Tramadol', 'Atorvastatin (Lipitor)', 'Fluorouracil (5-FU)', 'Abacavir (Ziagen)'];
const STEP = 420; // ms between the steps of a check
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Pick a medicine and watch the engine's check run. Every word is built in orderCheck.js from its answer. */
export default function PharmacogenomicsLab({ patientId }) {
  const [drug, setDrug] = useState(FIRST[0]);
  const [genes, setGenes] = useState(null);
  const [rules, setRules] = useState([]);
  const [page, setPage] = useState(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(0); // steps revealed so far; the answer follows the last one
  const [edits, setEdits] = useState(0); // counts changes made in the what-if panel, so the check runs again
  const band = useRef(null);

  useEffect(() => { api.getPgxGuidelines().then((r) => setRules(r.catalogue || [])).catch(() => {}); }, []);

  useEffect(() => {
    let current = true; // a slow answer for the last choice must not land on this one
    let timer;
    setFailed(false);
    setShown(0);
    Promise.all([api.preOrderPgxCheck(patientId, drug), api.getPatientPgxProfile(patientId)]).then(([check, profile]) => {
      if (!current) return;
      setGenes(profile);
      const next = describeOrder(check, profile);
      setPage(next);
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(next.steps.length); return; }
      timer = setInterval(() => setShown((n) => { if (n + 1 >= next.steps.length) clearInterval(timer); return n + 1; }), STEP);
    }).catch(() => current && setFailed(true));
    return () => { current = false; clearInterval(timer); };
  }, [patientId, drug, edits]);

  const done = page && shown >= page.steps.length;
  const names = [...FIRST, ...(FIRST.includes(drug) ? [] : [drug])];
  const others = [...new Set(rules.map((r) => r.drug))].filter((d) => !FIRST.some((f) => f.toLowerCase().includes(d))).sort();
  const checkInstead = (name) => { setDrug(withoutBrand(name)); band.current.scrollIntoView({ block: 'start' }); };

  return (
    <>
      <section className="rec-band" ref={band}>
        <div className="rec-wrap">
          <h1>Check an order</h1>
          <p>{genes ? `Pick a medicine for ${genes.patientName}, a made-up patient. The rules look it up against the gene results on file.` : 'Pick a medicine.'}</p>
          <div className="rec-orders" role="group" aria-label="Medicine to check">
            {names.map((n) => <button key={n} aria-pressed={n === drug} onClick={() => setDrug(n)}>{withoutBrand(n)}</button>)}
            {others.length > 0 && (
              <select aria-label="More medicines" value="" onChange={(e) => setDrug(capital(e.target.value))}>
                <option value="" disabled>More medicines</option>
                {others.map((d) => <option key={d} value={d}>{capital(d)}</option>)}
              </select>
            )}
          </div>
          <div className="rec-answer" aria-live="polite" aria-busy={!done}>
            <h2>{failed ? 'The check could not run.' : done ? page.verdict : 'Checking the order'}</h2>
            <p className="ord-text">{failed ? 'Pick the medicine again to retry.' : done ? page.text : 'Looking up the gene result this drug depends on.'}</p>
          </div>
          {page && !failed && (
            <ol className="rec-chain ord-chain" data-state={done ? page.state : 'running'} data-count={page.steps.length} aria-hidden={!done}>
              {page.steps.map(([label, value], i) => <li key={label} data-shown={i < shown}><span>{label}</span><strong>{i < shown ? value : ''}</strong></li>)}
            </ol>
          )}
        </div>
        <Heartbeat level={done ? page.level : 1} />
      </section>

      <div className="rec-wrap rec-page">
        {done && page.advice && (
          <section>
            <h2>What the rule says</h2>
            <dl className="rec-matters">
              <div><dt>Advice</dt><dd>{page.advice}</dd></div>
              <div><dt>Evidence</dt><dd>{page.evidence}</dd></div>
              {page.alternatives.length > 0 && (
                <div>
                  <dt>Suggested instead</dt>
                  <dd>The doctor still decides. Pick one to check it too.
                    <span className="ord-instead">{page.alternatives.map((m) => <button key={m} onClick={() => checkInstead(m)}>{m}</button>)}</span>
                  </dd>
                </div>
              )}
            </dl>
          </section>
        )}
        <section>
          <h2>Try to break it</h2>
          <WhatIfPanel patientId={patientId} patientName={genes?.patientName} onChanged={() => setEdits((n) => n + 1)} />
        </section>
        <section className="ord-more">
          <details>
            <summary>Gene results on file{genes ? ` (${genes.variants.length} of ${genes.genesInCatalog})` : ''}</summary>
            {genes && !genes.variants.length && <p>This patient has none, so no gene check can give an answer.</p>}
            <dl className="rec-matters">
              {genes?.variants.map((v) => (
                <div key={v.gene}><dt>{geneResult(v)}</dt><dd>{plainRisk(v.clinicalImplication)}{v.activeMedicationInteractions.map((m) => <strong key={m.drug}> Taking {m.drug} now: {m.recommendation}</strong>)}</dd></div>
              ))}
            </dl>
          </details>
          <details>
            <summary>All {rules.length} rules</summary>
            <dl className="rec-matters">
              {rules.map((r) => <div key={r.ruleId}><dt>{capital(r.drug)}, {geneName(r.gene)} {r.phenotype.toLowerCase()}</dt><dd>{r.recommendation} <em>CPIC {r.cpicLevel}.</em></dd></div>)}
            </dl>
          </details>
        </section>
      </div>
    </>
  );
}
