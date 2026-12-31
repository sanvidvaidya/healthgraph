// The words and numbers at the top of the Record page. Everything comes from the engine's answers;
// what the record doesn't hold is said to be missing, never filled in. Checked by tests/test_record_page.py.
import { firstSentence, geneResult, stoppedVerdict, withoutBrand } from './orderCheck.js';

const day = 86400000;
const time = (d) => new Date(d).getTime();
const date = (d, options) => new Date(d).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
export const monthYear = (d) => date(d, { month: 'long', year: 'numeric' });
const list = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Plain names for terms in the records. Anything not listed keeps the record's own words.
const CONDITIONS = [
  [/type 2 diabetes/i, 'type 2 diabetes'], [/hypertension/i, 'high blood pressure'], [/kidney disease/i, 'kidney disease'],
  [/myocardial infarction/i, 'a heart attack'], [/coronary artery disease/i, 'coronary artery disease'], [/asthma/i, 'asthma'],
  [/adenocarcinoma.*colon.*complete remission/i, 'colon cancer, now in complete remission'], [/^pyrexia of unknown origin$/i, 'a fever with no known cause'],
];
const TESTS = [
  [/A1c/i, 'Blood sugar', 'This is the average over about three months (HbA1c).'],
  [/Glomerular/i, 'Kidney function', 'Below 60, some doses need care (eGFR).'],
  [/Systolic/i, 'Blood pressure', 'This is the upper number.'],
  [/Troponin/i, 'Heart muscle damage', 'This is troponin, which rises when heart muscle is hurt.'],
  [/^Glucose/i, 'Blood glucose', ''], [/^Creatinine/i, 'Creatinine', ''], [/Microalbumin/i, 'Protein in urine', ''],
];
const ALERTS = {
  'CDS-RENAL-METFORMIN-CRIT': 'Metformin and very low kidney function', 'CDS-RENAL-METFORMIN-WARN': 'Metformin and low kidney function',
  'CDS-RENAL-METFORMIN-SURVEILLANCE': 'Metformin and reduced kidney function', 'CDS-GLYCEMIC-CONTROL-TARGET': 'Blood sugar is at its target',
  'CDS-GLYCEMIC-ABOVE-TARGET': 'Blood sugar is above its target', 'CDS-GLYCEMIC-CONTROL-WARN': 'Blood sugar is well above its target',
  'CDS-INTEGRITY-MISSING-PRAC': "A prescription names a doctor who isn't in the record",
};
const alertTitle = (a) => ALERTS[Object.keys(ALERTS).find((id) => a.id.startsWith(id))] || a.title;
// The engine's exact sentence on the left. If the engine's advice ever changes, its own new words are shown instead.
const PLAIN = {
  'Maintain renal function surveillance every 3 to 6 months. Withhold temporarily prior to iodinated radiocontrast procedures.':
    'Check kidney function every 3 to 6 months. Pause metformin before scans that use iodine dye.',
  'Continue current antihyperglycemic regimen and schedule routine 6-month surveillance.': 'Keep the current diabetes treatment and check again in 6 months.',
  'Reconcile the practitioner registry identifier before transmitting a clinical transfer bundle.': 'Find out who prescribed it before sending this record to another hospital.',
};
const plain = (s) => PLAIN[s] || s;
const RANK = { CRITICAL: 0, WARNING: 1, INFO: 2 };

const test = (name) => TESTS.find(([pattern]) => pattern.test(name));
const numberLabel = (value, unit) => (unit === '%' ? `${value.toFixed(1)}%` : String(value));
export const medicine = (title) => title.replace(/^Rx Order: /, '').replace(/ Oral Tablet$/, '');
export const testName = (title) => test(title)?.[1] || title;
export const plainCondition = (title) => CONDITIONS.find(([pattern]) => pattern.test(title))?.[1] || title;
/** "57.0 mL/min" reads "57 mL/min"; percentages keep their decimal. */
export const reading = (display) => display.replace(/ %$/, '%').replace(/\.0(?= )/, '');
export const visitName = (event) => { const what = event.title.replace(/^.*?Encounter: /, ''); return what === 'Encounter' ? '' : what; };

function measures(series) {
  return Object.entries(series || {}).map(([name, raw]) => {
    const points = raw.filter((p) => typeof p.value === 'number' && p.timestamp).map((p) => ({
      id: p.observationId, date: p.date, time: time(p.timestamp), value: p.value, label: numberLabel(p.value, p.unit),
    })).sort((a, b) => a.time - b.time);
    if (points.length < 2) return null;
    const [, label = name, note = ''] = test(name) || [];
    const a = points[0], b = points[points.length - 1];
    const high = points.reduce((m, p) => (p.value > m.value ? p : m));
    const short = b.time - a.time < 90 * day;
    const when = (p) => (short ? date(p.date, { day: 'numeric', month: 'long', year: 'numeric' }) : monthYear(p.date));
    return { name, label, short, points, caption: `${label} went from ${a.label} in the first reading (${when(a)}) to ${b.label} in the latest (${when(b)}).${high.value > Math.max(a.value, b.value) ? ` The highest was ${high.label} (${when(high)}).` : ''} ${note}`.trim() };
  }).filter(Boolean);
}

/** One entry per date on which something happened: the visit, what was measured and which medicines were ordered. */
function days(events) {
  const byDate = {};
  events.filter((e) => e.dateOnly && !['demographic', 'condition'].includes(e.category)).forEach((e) => (byDate[e.dateOnly] ||= []).push(e));
  return Object.entries(byDate).sort(([a], [b]) => a.localeCompare(b)).map(([on, all]) => {
    const visit = all.find((e) => e.resourceType === 'Encounter');
    const measured = all.filter((e) => e.resourceType === 'Observation' && e.valueDisplay)
      .map((e) => { const n = e.title.replace(/^Measurement: /, ''); return `${testName(n)} ${reading(e.valueDisplay)}`; });
    const ordered = all.filter((e) => e.resourceType === 'MedicationRequest').map((e) => medicine(e.title));
    const other = all.filter((e) => ['Procedure', 'DiagnosticReport'].includes(e.resourceType)).map((e) => e.title.replace(/^[^:]*: /, ''));
    const what = visit && visitName(visit);
    return {
      date: on, isVisit: Boolean(visit),
      title: !visit ? 'Recorded that day' : `${/^Emergency /.test(visit.title) ? 'Emergency visit' : 'Visit'}${what ? `: ${what}` : ''}`,
      text: [measured.length && `Measured: ${measured.join(', ')}.`, ordered.length && `Ordered: ${ordered.join(', ')}.`, other.length && `Also done: ${other.join(', ')}.`]
        .filter(Boolean).join(' ') || 'Nothing else was recorded on this day.',
    };
  });
}

function stoppedTop({ check, altCheck }) {
  const a = check.alert;
  const drug = withoutBrand(check.drugName);
  const options = [{
    name: drug, button: `Order ${drug.toLowerCase()}`, stopped: true, level: 0,
    verdict: stoppedVerdict(a),
    steps: [['The order', drug], ['The gene result', geneResult(a)], ['The rule says', firstSentence(a.recommendation)]],
  }];
  if (altCheck) {
    const name = withoutBrand(altCheck.drugName);
    const own = altCheck.alert ? `It has its own warning: ${firstSentence(altCheck.alert.recommendation)}`
      : altCheck.safetyStatus === 'NO_RULE' ? 'No gene rule of its own, so nothing to check'
        : altCheck.safetyStatus === 'PASSED' ? 'No warning from its own gene rule' : 'Its own gene check could not be completed';
    options.push({
      name, button: `Order ${name.toLowerCase()} instead`, stopped: false, level: 1,
      verdict: 'Suggested instead. The doctor still decides.',
      steps: [['The order', name], ['The gene check', own], ['Why this one', `The ${drug.toLowerCase()} rule lists it as an alternative`]],
    });
  }
  return { kind: 'stopped', text: "An example order. It isn't in this patient's record.", options };
}

// A coded field's own text, else the name that came with its code.
const named = (concept, record) => concept?.text || concept?.coding?.find((c) => c.display)?.display || record.id;
const BEAT_WHEN_CRITICAL = 0.5; // the same half beat Check an order gives an order that needs a change first

function top({ dossier, alerts, genes, check, altCheck }) {
  const urgent = alerts.find((a) => a.severity === 'CRITICAL' && !a.id.startsWith('PGX-'));
  const fromAlert = (a) => ({ kind: 'alert', alertId: a.id, text: a.id.startsWith('CDS-INTEGRITY-MISSING-PRAC') ? "So nobody can confirm who wrote it." : a.summary, options: [{ stopped: false, level: a.severity === 'CRITICAL' ? BEAT_WHEN_CRITICAL : 1, verdict: alertTitle(a), steps: [['What to do', plain(a.recommendation)]] }] });
  if (urgent) return fromAlert(urgent);
  if (check?.alert && check.allowOrder === false && check.alert.severity === 'CRITICAL') return stoppedTop({ check, altCheck });

  const variant = (genes?.variants || []).find((v) => v.activeMedicationInteractions?.length);
  if (variant) {
    const drug = variant.activeMedicationInteractions[0];
    const order = (dossier.timeline.events || []).find((e) => e.resourceType === 'MedicationRequest' && e.title.toLowerCase().includes(drug.drug.toLowerCase()));
    return {
      kind: 'medicine', text: "This medicine is in the patient's record now.",
      alertId: alerts.find((a) => a.id.includes(variant.gene) || a.title.includes(variant.gene))?.id,
      options: [{ stopped: false, level: 1, verdict: 'One current medicine needs a second look.', steps: [
        ['The medicine', order ? medicine(order.title) : drug.drug], ['The gene result', geneResult(variant)], ['The rule says', drug.recommendation]] }],
    };
  }
  if (alerts.length) return fromAlert(alerts[0]);
  return {
    kind: 'quiet', options: [{ stopped: false, level: 1, verdict: 'No warnings in this record.', steps: [] }],
    text: genes?.profileFound ? 'The rules found nothing to flag.' : "There are no gene results on file, so new orders can't be checked against this patient's genes.",
  };
}

/** Everything the Record page shows first. Any part of the engine's answers except the dossier may be missing. */
export function summarise(input) {
  const { dossier, priorAuth, genes } = input;
  const alerts = [...(input.alerts || [])].sort((a, b) => (RANK[a.severity] ?? 3) - (RANK[b.severity] ?? 3));
  const patient = dossier.patient || {};
  const events = dossier.timeline?.events || [];
  const name = patient.name?.[0]?.text || [...(patient.name?.[0]?.given || []), patient.name?.[0]?.family].filter(Boolean).join(' ') || patient.id;
  // Read from the records themselves: the timeline leaves out anything that has no date.
  const dated = (type, ...fields) => {
    const on = (r) => fields.map((f) => r[f]).find(Boolean) || '9999';
    return [...(dossier.resourcesByType?.[type] || [])].sort((a, b) => on(a).localeCompare(on(b)));
  };
  const conditions = [...new Set(dated('Condition', 'onsetDateTime', 'recordedDate').map((c) => plainCondition(named(c.code, c))))];
  const first = top({ ...input, alerts });
  const medicines = dated('MedicationRequest', 'authoredOn').filter((m) => m.status === 'active').map((m) => medicine(named(m.medicationCodeableConcept, m)));

  const matters = alerts.filter((a) => a.id !== first.alertId).map((a) => ({ title: alertTitle(a), text: plain(a.recommendation), urgent: a.severity !== 'INFO' }));
  matters.push({ title: medicines.length ? plural(medicines.length, 'current medicine') : 'No current medicines', text: medicines.length ? list(medicines) : 'None are listed as active in this record.' });
  if (priorAuth?.summary) matters.push({ title: 'Insurance paperwork', text: `${/^No order/.test(priorAuth.procedure || '') || !priorAuth.procedure ? '' : `${priorAuth.procedure}: `}${priorAuth.summary}` });
  if (genes) matters.push({ title: 'Gene results', text: genes.profileFound ? `${genes.variants.length} of the ${genes.genesInCatalog} genes the rules use are on file.` : 'None on file.' });

  return {
    name,
    intro: `${patient.birthDate ? `Born ${patient.birthDate.slice(0, 4)}.` : 'Date of birth not recorded.'} ${conditions.length ? `${capital(list(conditions))}.` : 'No conditions recorded.'}`,
    top: first, measures: measures(dossier.timeline?.series), days: days(events), matters, totalRecords: dossier.totalResources,
  };
}
