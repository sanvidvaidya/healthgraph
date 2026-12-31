import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { buildMap, KINDS, linksOf } from '../connections';

/** Curves between the cards inside `box`, measured from where the page really put them. pairs: [fromId, toId, style]. */
function useLines(box, pairs) {
  const [lines, setLines] = useState([]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => {
      const o = el.getBoundingClientRect();
      const at = {};
      el.querySelectorAll('[data-node]').forEach((n) => { at[n.dataset.node] = n.getBoundingClientRect(); });
      setLines(pairs.filter(([a, b]) => at[a] && at[b]).map(([a, b, style]) => {
        const [l, r] = at[a].left <= at[b].left ? [at[a], at[b]] : [at[b], at[a]];
        const y1 = l.top + l.height / 2 - o.top, y2 = r.top + r.height / 2 - o.top;
        // Cards in the same column are joined around their left side.
        if (r.left - l.right < 8) { const x = l.left - o.left; return { key: `${a}>${b}`, style, d: `M${x},${y1} C${x - 26},${y1} ${x - 26},${y2} ${x},${y2}` }; }
        const x1 = l.right - o.left, x2 = r.left - o.left, m = (x1 + x2) / 2;
        return { key: `${a}>${b}`, style, d: `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}` };
      }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [box, pairs]);
  return lines;
}

const Lines = ({ lines }) => (
  <svg className="con-lines" aria-hidden="true">{lines.map((l) => <path key={l.key} d={l.d} pathLength="1" data-style={l.style} />)}</svg>
);

/** One record in the middle and everything it is joined to around it. */
function Focus({ map, id, onPick, onOpen }) {
  const box = useRef(null);
  const node = map.nodes[id] || map.example;
  const links = linksOf(map, id);
  const half = Math.ceil(links.length / 2);
  const cards = links.map((l, i) => ({ ...l, key: `${id}:${i}` }));
  const pairs = useMemo(() => cards.map((c) => ['focus', c.key, c.missing || c.urgent ? 'red' : c.rule ? 'rule' : 'record']), [map, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useLines(box, pairs);
  const card = (c) => {
    const inside = <><span>{c.relation}</span><strong>{c.name}</strong>{c.detail && <small>{c.detail}</small>}</>;
    return (
      <li key={c.key} data-node={c.key} data-rule={c.rule} data-red={Boolean(c.missing || c.urgent)}>
        {c.id && !c.missing ? <button onClick={() => onPick(c.id)}>{inside}</button> : <div>{inside}</div>}
      </li>
    );
  };
  return (
    <div className="con-focus" ref={box} key={id}>
      <Lines lines={lines} />
      <ul>{cards.slice(0, half).map(card)}</ul>
      <div className="con-centre" data-node="focus" data-red={Boolean(node.stopped)} aria-live="polite">
        <strong>{node.name}</strong>
        {node.detail && <small>{node.detail}</small>}
        {!node.example && <button onClick={() => onOpen(node.type, node.resourceId)}>Open this record</button>}
      </div>
      <ul>{cards.slice(half).map(card)}</ul>
    </div>
  );
}

/** Every record of the patient, sorted by kind. Picking one lights up what it is linked to. */
function FullMap({ map, picked, onPick }) {
  const box = useRef(null);
  const near = useMemo(() => new Set(map.links.filter((l) => l.from === picked || l.to === picked).flatMap((l) => [l.from, l.to])), [map, picked]);
  const pairs = useMemo(() => map.links.map((l) => [l.from, l.to, l.broken ? 'red' : l.from === picked || l.to === picked ? 'on' : picked ? 'off' : 'record']), [map, picked]);
  const lines = useLines(box, pairs);
  return (
    <div className="con-map" ref={box} data-picked={Boolean(picked)}>
      <Lines lines={lines} />
      {KINDS.map((kind) => {
        const own = Object.values(map.nodes).filter((n) => n.kind === kind);
        return own.length > 0 && (
          <div key={kind}>
            <h3>{kind}</h3>
            <ul>
              {own.map((n) => (
                <li key={n.id}>
                  <button data-node={n.id} data-red={n.missing} data-near={near.has(n.id)} aria-pressed={n.id === picked} onClick={() => onPick(n.id === picked ? null : n.id)}>
                    <strong>{n.name}</strong>{n.detail && <small>{n.detail}</small>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

const count = (n, word) => `${n || 'no'} ${word}${n === 1 ? '' : 's'}`;

export default function RelationshipGraph({ patientId, onSelectResource }) {
  const [map, setMap] = useState(null);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState(null);
  const [full, setFull] = useState(false);
  const [picked, setPicked] = useState(null);

  useEffect(() => {
    let current = true;
    Promise.all([
      api.getPatientGraph(patientId),
      api.getPatientDossier(patientId),
      api.getCdsAlerts(patientId).catch(() => null),
      api.getPatientPgxProfile(patientId).catch(() => null),
      api.preOrderPgxCheck(patientId, 'Clopidogrel (Plavix)').catch(() => null),
    ]).then(([graph, dossier, alerts, genes, check]) => {
      if (!current) return;
      const next = buildMap({ graph, events: dossier.timeline.events, alerts: alerts?.alerts, genes, check });
      setMap(next);
      setFocus(next.start);
    }).catch(() => current && setFailed(true));
    return () => { current = false; };
  }, [patientId]);

  if (!map) {
    return <section className="rec-band con-wait"><div className="rec-wrap"><h1>Connections</h1><p role="status">{failed ? 'The record could not be loaded. Choose the patient again to retry.' : 'Joining up the record.'}</p></div></section>;
  }

  if (!map.start) {
    return <section className="rec-band con-wait"><div className="rec-wrap"><h1>Connections</h1><p>{map.patient || 'This patient'} has no other records yet, so there is nothing to connect.</p></div></section>;
  }

  const recentre = !map.focuses.includes(focus);
  const all = Object.values(map.nodes);
  const around = all.filter((n) => n.kind === 'People and places').length;
  return (
    <>
      <section className="rec-band con-band">
        <div className="rec-wrap">
          <h1>Connections</h1>
          <p>How the records of {map.patient}, a made-up patient, join up. Pick anything to put it in the middle.</p>
          <div className="rec-orders" role="group" aria-label="Start from">
            {map.focuses.map((id) => <button key={id} aria-pressed={id === focus} onClick={() => setFocus(id)}>{(map.nodes[id] || map.example).name}</button>)}
            {recentre && <button aria-pressed="true">{map.nodes[focus].name}</button>}
          </div>
          <Focus map={map} id={focus} onPick={setFocus} onOpen={onSelectResource} />
          <p className="con-key"><i /> written in the record <i data-style="rule" /> worked out by a rule</p>
        </div>
      </section>
      <div className={full ? 'rec-wrap rec-page con-wide' : 'rec-wrap rec-page'}>
        <section>
          <h2>The full map</h2>
          <p>{count(all.length - around, 'record')}, {around === 1 ? 'one person or place' : `${around || 'no'} people or places`} they name, and {count(map.links.length, 'link')} between them. Links to {map.patient} aren't drawn, because every record has one.</p>
          <button className="rec-more con-show" aria-expanded={full} onClick={() => setFull(!full)}>{full ? 'Hide the full map' : 'Show the full map'}</button>
          {full && <FullMap map={map} picked={picked} onPick={setPicked} />}
        </section>
      </div>
    </>
  );
}
