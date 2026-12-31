import React from 'react';

/** The reason behind a stopped order, drawn as the path the engine followed. Every word comes from its answer. */
export default function WhyStopped({ result }) {
  const a = result.alert;
  const stopped = !result.allowOrder;
  const steps = [
    ['The order', result.drugName],
    ['Gene the rule looks at', a.gene],
    [`Result for ${result.patientName}`, [...new Set([a.diplotype, a.phenotype])].join(', ')],
    [`${a.cpicLevel} rule says`, stopped ? 'Order stopped' : 'Use with care'],
  ];
  return (
    <figure className="why" data-stopped={stopped}>
      <figcaption>{stopped ? 'Why was this stopped?' : 'Why is there a warning?'}</figcaption>
      <ol>
        {steps.map(([label, value]) => <li key={label}><span>{label}</span><strong>{value}</strong></li>)}
      </ol>
    </figure>
  );
}
