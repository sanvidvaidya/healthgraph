import React, { useEffect, useRef } from 'react';
import { paintLine } from '../pulse';

const BEATS_FOR = 5; // seconds of beating after the page opens or an order changes; then the line rests

/** A drawing, not a reading from the record. level is its strength: 0 flat (a stopped order), 1 a full beat. */
export default function Heartbeat({ level: to }) {
  const canvas = useRef(null);
  const level = useRef(1);
  const clock = useRef(0);
  useEffect(() => {
    const el = canvas.current;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = level.current;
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
  }, [to]);
  return <canvas ref={canvas} className="rec-pulse" aria-hidden="true" />;
}
