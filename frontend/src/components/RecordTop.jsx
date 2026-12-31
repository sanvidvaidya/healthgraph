import React, { useEffect, useRef, useState } from 'react';
import { paintLine } from '../pulse';
import { monthYear } from '../recordSummary';

const BEATS_FOR = 5; // seconds of beating after the page opens or an order changes; then the line rests

/** A drawing, not a reading from the record. Flat while an order is stopped, beating otherwise. */
function Heartbeat({ flat }) {
  const canvas = useRef(null);
  const level = useRef(1);
  const clock = useRef(0);
  useEffect(() => {
    const el = canvas.current;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = level.current;
    const to = flat ? 0 : 1;
    const start = clock.current;
    level.current = to;
    let frame, began;
    const paint = (s) => {
      clock.current = start + s;
      // The change enters at the bright dot and travels left with the line.
      const at = (share) => { const k = Math.max(0, Math.min(1, (s - (0.94 - share) * 1.6 - 0.2) / 0.3)); return from + (to - from) * k; };
      paintLine(el, 1, still ? 0 : clock.current * 0.8, still ? () => to : at);
    };
    const tick = (now) => {
      began ??= now;
      const s = Math.min(BEATS_FOR, (now - began) / 1000);
      paint(s);
      if (s < BEATS_FOR) frame = requestAnimationFrame(tick);
    };
    if (still) paint(0); else frame = requestAnimationFrame(tick);
    const resized = new ResizeObserver(() => paint(clock.current - start));
    resized.observe(el);
    return () => { cancelAnimationFrame(frame); resized.disconnect(); };
  }, [flat]);
  return <canvas ref={canvas} className="rec-pulse" aria-hidden="true" />;
}

function Chart({ measure, picked, onPick }) {
  const box = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const { points } = measure;
  const values = points.map((p) => p.value);
  const lo = Math.min(...values), hi = Math.max(...values);
  const x = (p) => 30 + ((p.time - points[0].time) / (points[points.length - 1].time - points[0].time)) * (w - 60);
  const y = (p) => 160 - ((p.value - lo) / (hi - lo || 1)) * 110;
  return (
    <div ref={box} className="rec-chart">
      {w > 0 && (
        <svg width={w} height="190" role="group" aria-label={measure.caption}>
          <line x1="0" x2={w} y1="184" y2="184" className="rec-axis" />
          <polyline key={measure.name} pathLength="1" points={points.map((p) => `${x(p)},${y(p)}`).join(' ')} className="rec-line" />
          {points.map((p) => (
            <g key={p.id} role="button" tabIndex={0} className="rec-point" data-on={p.date === picked} aria-pressed={p.date === picked}
              aria-label={`${measure.label} ${p.label}, ${monthYear(p.date)}`} onClick={() => onPick(p.date)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick(p.date))}>
              <circle cx={x(p)} cy={y(p)} r="20" fill="transparent" />
              <circle cx={x(p)} cy={y(p)} r="6" className="rec-dot" />
              <text x={x(p)} y={y(p) - 14} textAnchor="middle">{p.label}</text>
            </g>
          ))}
        </svg>
      )}
    </div>
  );
}

const shortDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The first two screens of a patient's record. Every word is built in recordSummary.js from the engine's answers. */
export default function RecordTop({ page, onCheckOrder }) {
  const { top, measures, days } = page;
  const [chosen, setChosen] = useState(0);
  const [measureAt, setMeasureAt] = useState(0);
  const visits = days.filter((d) => d.isVisit);
  const [picked, setPicked] = useState((visits[visits.length - 1] || days[days.length - 1])?.date);
  const option = top.options[chosen];
  const measure = measures[measureAt];
  const day = days.find((d) => d.date === picked);

  return (
    <>
      <section className="rec-band">
        <div className="rec-wrap">
          <h1>{page.name}</h1>
          <p>{page.intro} This is a made-up patient.</p>
          {top.options.length > 1 && (
            <div className="rec-orders" role="group" aria-label="Example orders">
              {top.options.map((o, i) => <button key={o.name} aria-pressed={i === chosen} onClick={() => setChosen(i)}>{o.button}</button>)}
            </div>
          )}
          <div className="rec-answer" aria-live="polite">
            <h2>{option.verdict}</h2>
            <p>{top.text}</p>
            {option.steps.length > 0 && (
              <ol key={chosen} className="rec-chain" data-stopped={option.stopped} data-count={option.steps.length}>
                {option.steps.map(([label, value]) => <li key={label}><span>{label}</span><strong>{value}</strong></li>)}
              </ol>
            )}
          </div>
          <button className="rec-link" onClick={onCheckOrder}>Check another medicine</button>
        </div>
        <Heartbeat flat={option.stopped} />
      </section>

      <div className="rec-wrap rec-page">
        {days.length > 0 && (
          <section>
            <h2>{measure ? 'Health over time' : 'What was recorded'}</h2>
            {measures.length > 1 && (
              <div className="rec-measures" role="group" aria-label="What to show">
                {measures.map((m, i) => <button key={m.name} aria-pressed={i === measureAt} onClick={() => setMeasureAt(i)}>{m.label}</button>)}
              </div>
            )}
            {measure && <><p>{measure.caption}</p><Chart measure={measure} picked={picked} onPick={setPicked} /></>}
            <div className="rec-days" role="group" aria-label="Dates in the record">
              {days.map((d) => <button key={d.date} aria-pressed={d.date === picked} onClick={() => setPicked(d.date)}>{shortDate(d.date)}</button>)}
            </div>
            {day && <div className="rec-day" aria-live="polite"><strong>{day.title}</strong><p>{day.text}</p></div>}
          </section>
        )}
        <section>
          <h2>What else matters today</h2>
          <dl className="rec-matters">
            {page.matters.map((m) => <div key={m.title} data-urgent={Boolean(m.urgent)}><dt>{m.title}</dt><dd>{m.text}</dd></div>)}
          </dl>
        </section>
      </div>
    </>
  );
}
