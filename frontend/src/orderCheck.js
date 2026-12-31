// The words on "Check an order". Everything comes from the engine's answer to one order;
// checked for every sample patient by tests/test_order_and_connections_pages.py.

// The engine's exact sentence on the left. If its wording ever changes, its own new words are shown instead.
const PLAIN = {
  'Severely reduced formation of active thiol metabolite. High residual platelet reactivity with markedly elevated risk of acute stent thrombosis, recurrent MI, and ischemic stroke.':
    'The body barely switches this drug on, so clots can still form. That raises the risk of a blocked stent, another heart attack or a stroke.',
  'Marked increase in bioactivation to active morphine metabolite. Substantially elevated risk of fatal respiratory depression and supratherapeutic opioid toxicity.':
    'The body turns this drug into morphine too quickly. Breathing can slow down dangerously, even at a normal dose.',
  'Direct presentation of abacavir within antigen-binding cleft of HLA-B*57:01 triggers severe multi-system hypersensitivity reaction, acute hypotension, and death upon rechallenge.':
    'This gene result makes a severe allergic reaction likely. Taking the drug a second time can be fatal.',
  'Defective OATP1B1 hepatic influx transporter (*5 allele) leads to elevated systemic statin concentrations. Markedly increased risk of severe myopathy and rhabdomyolysis.':
    'The liver takes in too little of this drug, so blood levels run high. That raises the risk of serious muscle damage.',
};
export const plainRisk = (s) => PLAIN[s] || s;

export const withoutBrand = (name) => name.replace(/ \(.*$/, '');
export const firstSentence = (s) => s.split(/(?<=[.!?]) /)[0];
export const geneName = (gene) => gene.replace('_', ' and ');
/** "CYP2C19 *2/*2: poor metabolizer", or "HLA-B*57:01: positive" where the two say the same. */
export const geneResult = (v) => `${geneName(v.gene)}${v.diplotype && v.diplotype !== v.phenotype ? ` ${v.diplotype}` : ''}: ${v.phenotype.toLowerCase()}`;
export const stoppedVerdict = (a) => (a.gene === 'CYP2C19' && a.phenotype === 'Poor Metabolizer' && /clopidogrel/i.test(a.recommendation)
  ? 'Stopped. This drug would barely work for this patient.' : 'Stopped. This drug could seriously harm this patient.');

/** level is the strength of the heartbeat line: 0 flat, 1 full. */
export function describeOrder(check, genes) {
  const a = check.alert;
  const drug = withoutBrand(check.drugName);
  const needs = (check.genesChecked || []).map(geneName).join(', ');
  const result = (value, answer) => [['The order', drug], ['The gene that matters', needs || 'None in these rules'], ["This patient's result", value], ['The rule says', answer]];

  if (a && check.allowOrder === false) {
    const stopped = check.safetyStatus === 'CONTRAINDICATED';
    return {
      state: stopped ? 'stopped' : 'held', level: stopped ? 0 : 0.5,
      verdict: stopped ? stoppedVerdict(a) : 'Not yet. This order needs a change first.',
      text: plainRisk(a.clinicalRisk),
      steps: result(geneResult(a), firstSentence(a.recommendation)),
      advice: a.recommendation, evidence: `CPIC ${a.cpicLevel}${a.fdaBlackBox ? ', and the drug carries an FDA boxed warning' : ''}`,
      alternatives: a.alternativeMedications || [],
    };
  }
  if (check.safetyStatus === 'PASSED') {
    const own = (genes?.variants || []).filter((v) => check.genesChecked.includes(v.gene)).map(geneResult).join(', ');
    return {
      state: 'clear', level: 1, verdict: 'No conflict with the genes on file.',
      text: 'This checks genes only. Allergies, dose and other medicines still need the doctor.',
      steps: result(own || 'On file', 'Nothing to change'), alternatives: [],
    };
  }
  if (check.safetyStatus === 'NOT_ASSESSED') {
    const missing = (check.genesMissing || []).map(geneName).join(', ');
    return {
      state: 'unknown', level: 0.3, verdict: "Can't be checked. The gene result is missing.",
      text: `This does not mean the drug is fine. It means there is no usable ${missing || needs} result on file.`,
      steps: result(missing ? 'Not on file' : "On file, but the rules can't read it", 'No answer without a result'), alternatives: [],
    };
  }
  return {
    state: 'unknown', level: 0.3, verdict: "Can't be checked. There is no gene rule for this drug here.",
    text: 'This does not mean the drug is fine. HealthGraph has nothing to say about it.',
    steps: result('Nothing to look up', 'No rule, so no answer'), alternatives: [],
  };
}
