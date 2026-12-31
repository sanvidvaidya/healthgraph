import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const SEEN = 'healthgraph.intro';
const LENGTH = 2500;

// Once per tab, only on the home page, and never for someone who has asked for less motion.
function wanted() {
  if (new URLSearchParams(window.location.search).has('tab')) return false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    if (sessionStorage.getItem(SEEN)) return false;
    sessionStorage.setItem(SEEN, '1');
    return true;
  } catch { return false; }
}
const PLAY = wanted();

/** Four loose records are joined into the logo, one turns red, then it flies to the header. Any key, click or scroll skips it. */
export default function Intro() {
  const [on, setOn] = useState(PLAY);
  const logo = useRef(null);

  // Sits exactly on the real logo, and starts from the middle of the screen.
  useLayoutEffect(() => {
    if (!logo.current) return;
    const el = logo.current;
    const home = document.querySelector('.hg-bar .hg-brand svg').getBoundingClientRect();
    const mark = el.querySelector('svg').getBoundingClientRect();
    el.style.left = `${home.left - mark.left}px`;
    el.style.top = `${home.top - mark.top}px`;
    const r = el.getBoundingClientRect();
    const size = Math.min(4.5, (window.innerWidth * 0.8) / r.width);
    el.style.setProperty('--from', `translate(${window.innerWidth / 2 - r.left - r.width / 2}px, ${window.innerHeight / 2 - r.top - r.height / 2}px) scale(${size})`);
  }, []);

  useEffect(() => {
    if (!on) return undefined;
    const end = () => setOn(false);
    const t = setTimeout(end, LENGTH);
    const skips = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    skips.forEach((e) => window.addEventListener(e, end, { passive: true }));
    return () => { clearTimeout(t); skips.forEach((e) => window.removeEventListener(e, end)); };
  }, [on]);

  if (!on) return null;
  return (
    <div className="intro" aria-hidden="true">
      <div ref={logo} className="hg-brand intro-logo">
        <Mark />
        <span className="intro-word">HealthGraph</span>
      </div>
    </div>
  );
}

export function Mark() {
  return (
    <svg viewBox="0 0 28 28" aria-hidden="true">
      <path d="M6 7v14M22 7v14M6 14h16" pathLength="1" />
      <circle cx="6" cy="6" r="4" /><circle cx="6" cy="22" r="4" /><circle cx="22" cy="6" r="4" /><circle cx="22" cy="22" r="4" className="hg-hot" />
    </svg>
  );
}
