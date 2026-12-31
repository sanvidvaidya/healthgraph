// What the edit panel may offer for a patient: only facts the record holds.
// "Latest" is chosen as the engine chooses it. Checked by tests/test_imported_and_edited_records.py.
const codes = (concept) => (concept?.coding || []).map((c) => c.code || '');

export function editableFacts(dossier, genes) {
  const { Observation = [], Condition = [], MedicationRequest = [] } = dossier.resourcesByType || {};
  const latest = (loinc) => {
    const found = Observation.filter((o) => codes(o.code).includes(loinc));
    const last = found.reduce((a, b) => ((b.effectiveDateTime || '') > (a.effectiveDateTime || '') ? b : a), found[0]);
    return typeof last?.valueQuantity?.value === 'number' ? last.valueQuantity.value : null;
  };
  const drug = (m) => [m.medicationCodeableConcept?.text, ...(m.medicationCodeableConcept?.coding || []).map((c) => c.display)].find(Boolean) || '';
  return {
    egfr: latest('33914-3'),
    hba1c: latest('4548-4'),
    cyp2c19: (genes?.variants || []).some((v) => v.gene === 'CYP2C19'),
    diabetes: Condition.some((c) => codes(c.code).some((code) => code.startsWith('E11'))),
    metformin: MedicationRequest.some((m) => drug(m).toLowerCase().includes('metformin')),
  };
}
