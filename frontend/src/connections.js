// What "Connections" shows: the links in the patient's own records, in plain words.
// Checked against the engine's graph by tests/test_order_and_connections_pages.py.
import { firstSentence, geneResult, withoutBrand } from './orderCheck.js';
import { medicine, monthYear, plainCondition, reading, testName, visitName } from './recordSummary.js';

export const KINDS = ['Conditions', 'Medicines', 'Visits', 'Results', 'People and places'];
const KIND = {
  Condition: 'Conditions', MedicationRequest: 'Medicines', Encounter: 'Visits', Practitioner: 'People and places', Organization: 'People and places',
};
const EXAMPLE = 'example-order';
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// How a link reads from the record that makes it, and from the record it points to.
const WORDS = {
  prescriber: ['Prescribed by', 'Prescribed'], justification: ['Prescribed for', 'Treated with'], diagnosis: ['Visit about', 'Seen at'],
  context: ['Recorded at', 'Recorded there'], performer: ['Done by', 'Did'], result: ['Includes', 'Part of'],
  organization: ['Took place at', 'Hosted'], references: ['Seen by', 'Saw the patient at'],
};

function describeNode(n, event) {
  const when = n.date ? monthYear(n.date) : '';
  const node = { id: n.id, type: n.resourceType, resourceId: n.resourceId, kind: KIND[n.resourceType] || 'Results', detail: when, date: n.date || '', missing: Boolean(n.isDangling), example: false };
  if (node.missing) return { ...node, name: n.resourceType === 'Practitioner' ? "A doctor who isn't in the record" : "Something that isn't in the record", detail: 'Broken link' };
  if (n.resourceType === 'Condition') return { ...node, name: capital(plainCondition(n.title)), detail: when && `Since ${when}` };
  if (n.resourceType === 'MedicationRequest') return { ...node, name: medicine(n.title), detail: when && `Ordered ${when}` };
  if (n.resourceType === 'Encounter') return { ...node, name: (event && visitName(event)) || 'Visit' };
  if (n.resourceType === 'Observation') return { ...node, name: `${testName(n.title)}${event?.valueDisplay ? ` ${reading(event.valueDisplay)}` : ''}` };
  return { ...node, name: n.title };
}

export function buildMap({ graph, events, alerts, genes, check }) {
  const byKey = Object.fromEntries((events || []).map((e) => [e.resourceKey, e]));
  const patient = graph.nodes.find((n) => n.resourceType === 'Patient');
  const nodes = {};
  graph.nodes.filter((n) => n !== patient).sort((a, b) => (a.date || '').localeCompare(b.date || '')).forEach((n) => { nodes[n.id] = describeNode(n, byKey[n.id]); });
  // Every record belongs to the patient, so those links are said once in the page's words and not drawn.
  const links = graph.edges.filter((e) => nodes[e.source] && nodes[e.target]).map((e) => ({ from: e.source, to: e.target, label: e.label, broken: e.isResolved === false }));

  // Links a rule makes, which are not in the record itself.
  const rules = [];
  (alerts || []).forEach((a) => {
    const ids = (a.target_resources || []).map((t) => `${t.resourceType}/${t.id}`).filter((id) => nodes[id]);
    ids.forEach((from) => ids.forEach((to) => from !== to && rules.push({ from, to, relation: 'A rule compares it with' })));
  });
  const medicines = Object.values(nodes).filter((n) => n.kind === 'Medicines');
  const geneLinks = (genes?.variants || []).flatMap((v) => (v.activeMedicationInteractions || []).flatMap((i) => medicines
    .filter((m) => m.name.toLowerCase().includes(i.drug.toLowerCase()))
    .flatMap((m) => [
      { from: m.id, relation: 'Affected by this gene result', name: geneResult(v) },
      { from: m.id, relation: 'The rule says', name: firstSentence(i.recommendation), urgent: true },
    ])));

  let example = null;
  const a = check?.alert;
  if (a && check.safetyStatus === 'CONTRAINDICATED') {
    example = { id: EXAMPLE, name: withoutBrand(check.drugName), kind: 'Medicines', detail: "Example order, not in this patient's record", missing: false, example: true, stopped: true };
    geneLinks.push(
      { from: EXAMPLE, relation: 'Stopped by this gene result', name: geneResult(a) },
      { from: EXAMPLE, relation: 'The rule says', name: firstSentence(a.recommendation), urgent: true },
      ...(a.alternativeMedications || []).slice(0, 2).map((m) => ({ from: EXAMPLE, relation: 'Suggested instead', name: withoutBrand(m) })),
    );
  }
  const others = Object.values(nodes);
  const own = [medicines, others.filter((n) => ['Conditions', 'Visits'].includes(n.kind)), others].find((group) => group.length) || [];
  const focuses = [...(example ? [EXAMPLE] : []), ...own.map((n) => n.id)];
  return { patient: patient?.title || '', nodes, links, rules, geneLinks, example, focuses, start: focuses[0] };
}

/** Everything one record is joined to. Links made by a rule, not by the record, have rule: true. */
export function linksOf(map, id) {
  const to = (other, relation, extra) => ({ id: other, relation, name: map.nodes[other].name, detail: map.nodes[other].detail, missing: map.nodes[other].missing, rule: false, ...extra });
  return [
    ...map.geneLinks.filter((l) => l.from === id).map((l) => ({ id: null, relation: l.relation, name: l.name, detail: '', missing: false, urgent: Boolean(l.urgent), rule: true })),
    ...map.links.filter((l) => l.from === id).map((l) => to(l.to, l.label === 'context' && map.nodes[id].kind === 'Medicines' ? 'Ordered at' : WORDS[l.label]?.[0] || 'Linked to')),
    ...map.links.filter((l) => l.to === id).map((l) => to(l.from, l.label === 'context' && map.nodes[l.from].kind === 'Medicines' ? 'Ordered there' : WORDS[l.label]?.[1] || 'Linked to')),
    ...map.rules.filter((l) => l.from === id).map((l) => to(l.to, l.relation, { rule: true })),
  ];
}
