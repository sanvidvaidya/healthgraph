// The left side of "Convert a message": the parts of the old message, as they were sent.
// A blank field is said to be blank, never filled in. Checked by tests/test_imported_and_edited_records.py.
const BLANK = 'not given';

/** A care summary has no lines to split, so its parts are the ones the engine found in it. */
function summaryParts(text, bundle) {
  const found = (type) => (bundle?.entry || []).map((e) => e.resource).filter((r) => r.resourceType === type);
  const sent = text.match(/<effectiveTime\s+value="(\d{4})(\d{2})(\d{2})/i);
  return [
    { seg: 'HEADER', title: 'Document header', status: 'mapped', detail: `Dated: ${sent ? sent.slice(1).join('-') : BLANK}`, targetType: 'Bundle' },
    ...found('Patient').map((p) => {
      const name = [...(p.name?.[0]?.given || []), p.name?.[0]?.family].filter(Boolean).join(' ');
      return { seg: 'PATIENT', title: 'Who it is about', status: 'mapped', detail: `Name: ${name || BLANK} • DOB: ${p.birthDate || BLANK}`, targetType: 'Patient' };
    }),
    ...found('Condition').map((c) => ({ seg: 'PROBLEM', title: 'Problem list entry', status: 'mapped', detail: `${c.code?.coding?.[0]?.code || BLANK}: ${c.code?.text || BLANK}`, targetType: 'Condition' })),
    ...(/<text[\s>]/i.test(text) ? [{ seg: 'NARRATIVE', title: 'Written notes', status: 'lost', detail: 'Free text has no codes, so it is not converted.', targetType: 'Loss' }] : []),
  ];
}

export function messageParts(format, text, bundle) {
  if (format === 'ccda') return summaryParts(text, bundle);

  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  return lines.map(line => {
    const parts = line.split('|');
    const segName = parts[0].toUpperCase();
    let status = 'mapped';
    let title = segName;
    let detail = line;
    let targetType = 'Unknown';

    if (segName === 'MSH') {
      title = 'Message Header';
      detail = `Sending: ${parts[2] || BLANK} • MsgType: ${parts[8] || BLANK} • Time: ${parts[6] || BLANK}`;
      targetType = 'Bundle';
    } else if (segName === 'PID') {
      title = 'Patient Identification';
      detail = `ID: ${parts[3] || BLANK} • Name: ${parts[5]?.replace('^', ', ') || BLANK} • DOB: ${parts[7] || BLANK}`;
      targetType = 'Patient';
    } else if (segName === 'PV1') {
      title = 'Patient Visit / Encounter';
      detail = `Class: ${parts[2] === 'O' ? 'Outpatient' : parts[2] === 'I' ? 'Inpatient' : parts[2] || BLANK} • Attending: ${parts[7] || BLANK}`;
      status = 'inferred';
      targetType = 'Encounter';
    } else if (segName === 'DG1') {
      title = 'Diagnosis Entry';
      detail = `Code: ${parts[3]?.replace('^', ' - ') || BLANK}`;
      targetType = 'Condition';
    } else if (segName === 'OBX') {
      title = 'Observation / Result';
      detail = `${parts[3]?.split('^')[1] || 'Unnamed result'}: ${parts[5] || BLANK} ${parts[6] || ''} (LOINC: ${parts[3]?.split('^')[0] || BLANK})`;
      targetType = 'Observation';
    } else if (segName === 'OBR') {
      title = 'Observation Request';
      detail = `Panel: ${parts[4]?.replace('^', ' ') || BLANK}`;
      targetType = 'ServiceRequest';
    } else if (segName === 'RXO') {
      title = 'Pharmacy Dispense Order';
      detail = `Rx: ${parts[1]?.replace('^', ' ') || BLANK}`;
      targetType = 'MedicationRequest';
    } else if (segName.startsWith('Z')) {
      title = 'Vendor Custom Extension (Z-Segment)';
      detail = `Non-standard hospital extension '${segName}' dropped without custom profile.`;
      status = 'lost';
      targetType = 'Loss';
    } else if (segName === 'NTE') {
      title = 'Unstructured Comment Note';
      detail = parts[3] || 'Free-text note without terminology anchor.';
      status = 'lost';
      targetType = 'Loss';
    }

    return { seg: segName, title, status, detail, raw: line, targetType };
  });
}
