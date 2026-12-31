import React, { useEffect, useMemo, useRef, useState } from 'react';

const day = 86400000;
const t = (d) => new Date(d).getTime();
const nice = (d) => new Date(d).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const short = (s) => s.replace(/^(Condition Diagnosed|Rx Order|Measurement|\w+ Encounter): /, '').replace(/ Oral Tablet$/, '');

/** Visits, results, conditions and medicines on one shared line of time. Everything drawn is in the record. */
export default function PatientTimeline({ events, series, onSelectResource }) {
  const box = useRef(null);
  const [w, setW] = useState(0);
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => setPicked(null), [events]);

  const view = useMemo(() => {
    const dated = events.filter((e) => e.category !== 'demographic' && e.timestamp);
    const visits = dated.filter((e) => e.resourceType === 'Encounter');
    if (!visits.length) return null;
    const from = Math.min(...visits.map((e) => t(e.timestamp)));
    const to = Math.max(...dated.map((e) => t(e.timestamp)));
    const span = Math.max(to - from, 60 * day);
    const lines = Object.entries(series)
      .map(([name, pts]) => ({ name: /A1c/i.test(name) ? 'Blood sugar (HbA1c)' : /Glomerular/i.test(name) ? 'Kidney function (eGFR)' : null, pts }))
      .filter((l) => l.name && l.pts.length > 1);
    return {
      visits, lines, from: from - span * 0.05, to: to + span * 0.05,
      conditions: dated.filter((e) => e.resourceType === 'Condition'),
      medicines: dated.filter((e) => e.resourceType === 'MedicationRequest'),
    };
  }, [events, series]);

  if (!view) return <div ref={box} />;
  const x = (d) => Math.max(0, Math.min(w, ((t(d) - view.from) / (view.to - view.from)) * w));
  const chosen = picked || view.visits[view.visits.length - 1];
  const sameDay = events.filter((e) => e.dateOnly === chosen.dateOnly && e !== chosen);

  let y = 26;
  const rows = [];
  const add = (h, draw) => { rows.push(draw(y)); y += h; };
  view.lines.forEach((l) => add(92, (top) => {
    const vals = l.pts.map((p) => p.value);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const py = (v) => top + 66 - ((v - lo) / (hi - lo || 1)) * 28;
    return (
      <g key={l.name}>
        <text x="0" y={top + 14} className="tl-label">{l.name}</text>
        <polyline points={l.pts.map((p) => `${x(p.timestamp)},${py(p.value)}`).join(' ')} className="tl-line" />
        {l.pts.map((p, i) => (
          <g key={p.observationId}>
            <circle cx={x(p.timestamp)} cy={py(p.value)} r="4" className="tl-dot" />
            {(w > 560 || i === 0 || i === l.pts.length - 1) && (
              <text x={x(p.timestamp)} y={py(p.value) - 9} textAnchor="middle" className="tl-value">{p.unit === '%' ? `${p.value.toFixed(1)}%` : p.value}</text>
            )}
          </g>
        ))}
      </g>
    );
  }));
  const bars = (title, list, cls) => list.length > 0 && add(26 + list.length * 28, (top) => (
    <g key={title}>
      <text x="0" y={top + 14} className="tl-label">{title}</text>
      {list.map((e, i) => {
        const left = x(e.timestamp);
        const by = top + 24 + i * 28;
        const text = w > 560 ? `${short(e.title)}, since ${nice(e.timestamp)}` : short(e.title);
        // Near the right edge the name starts earlier, so it is never cut off.
        const textX = Math.max(6, Math.min(left + 8, w - text.length * 6.7 - 6));
        return (
          <g key={e.resourceId}>
            <rect x={left} y={by} width={Math.max(6, w - left)} height="22" className={cls} />
            <text x={textX} y={by + 15.5} className="tl-bar-text">{text}</text>
          </g>
        );
      })}
    </g>
  ));
  bars('Conditions', view.conditions, 'tl-cond');
  bars('Medicines', view.medicines, 'tl-med');

  return (
    <section className="tl" aria-label="Patient timeline">
      <h2>The record on one timeline</h2>
      <p>Each vertical line is a visit. Pick one to see what was recorded that day.</p>
      <div ref={box}>
        {w > 0 && (
          <svg width={w} height={y + 6} role="group" aria-label="Visits, results, conditions and medicines over time">
            {view.visits.map((v) => (
              <g key={v.resourceId} role="button" tabIndex={0} aria-pressed={v === chosen} aria-label={`Visit, ${nice(v.timestamp)}`} className="tl-visit" data-on={v === chosen}
                onClick={() => setPicked(v)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setPicked(v))}>
                <rect x={x(v.timestamp) - 14} y="0" width="28" height={y} fill="transparent" />
                <line x1={x(v.timestamp)} x2={x(v.timestamp)} y1="18" y2={y} />
                <text x={x(v.timestamp)} y="11" textAnchor="middle">{w > 560 ? nice(v.timestamp) : new Date(v.timestamp).toLocaleDateString('en-GB', { month: '2-digit', year: '2-digit', timeZone: 'UTC' })}</text>
              </g>
            ))}
            <g style={{ pointerEvents: 'none' }}>{rows}</g>
          </svg>
        )}
      </div>
      <div className="tl-day" aria-live="polite">
        <button onClick={() => onSelectResource(chosen.resourceType, chosen.resourceId)}><strong>{short(chosen.title)}</strong>, {nice(chosen.timestamp)}</button>
        <ul>
          {sameDay.map((e) => (
            <li key={e.resourceKey}><button onClick={() => onSelectResource(e.resourceType, e.resourceId)}>{short(e.title)}{e.valueDisplay ? `: ${e.valueDisplay}` : ''}</button></li>
          ))}
          {!sameDay.length && <li>Nothing else was recorded on this day.</li>}
        </ul>
      </div>
    </section>
  );
}
