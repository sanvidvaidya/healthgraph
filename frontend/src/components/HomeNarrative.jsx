import React, { useEffect, useRef, useState, useCallback } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ArrowRight, ChevronDown, Pause, Play } from 'lucide-react';
import { api } from '../api';
// Eleanor's real values, so the story can start before the engine has loaded.
// tests/test_screens_match_engine.py checks every one of them against the engine.
import story from '../story.json';

gsap.registerPlugin(ScrollTrigger);

const CHAPTERS = ['The problem', 'Her record', 'Joined up', 'The catch', 'What next'];
const TARGETS = [0, 0.27, 0.56, 0.82, 1];

const PLATES = [
  { label: 'Patient', id: story.patientId, title: `${story.name}, born ${story.birthYear}`, note: 'Type 2 diabetes, high blood pressure, kidney disease', open: ['Patient', 'PAT-VANCE-01'] },
  { label: 'Gene result', id: story.gene, title: `${story.gene} ${story.diplotype}: poor metabolizer`, note: 'Her body barely switches some medicines on', colour: '#B00F1C', tab: 'pgx' },
  { label: 'Kidney test', id: 'eGFR', title: `Kidney function ${story.egfr}`, note: 'Below 60, so some doses need care', open: ['Observation', 'OBS-VANCE-EGFR-4'] },
  { label: 'Medicines she takes', id: `${story.medicines.length} active`, title: story.medicines.join(', '), note: 'For her diabetes, blood pressure and kidneys', open: ['MedicationRequest', 'MED-VANCE-METFORMIN'] },
  { label: 'New order', id: 'Not signed yet', title: 'Clopidogrel, a blood thinner', note: 'It only works once the body switches it on', tab: 'pgx' },
];
// Where each plate rests when explored by hand: x, then share of the spacing in y and z.
const SPREAD = [[-15, -1.1, 0.55], [-30, -0.55, 0.28], [0, 0, 0], [30, 0.55, -0.28], [15, 1.1, -0.55]];

export default function HomeNarrative({ setCurrentTab, setSelectedPatientId, onSelectResource }) {
  const scrollTrackRef = useRef(null);
  const pinnedViewportRef = useRef(null);
  const scene3DRef = useRef(null);
  const plate1Ref = useRef(null);
  const plate2Ref = useRef(null);
  const plate3Ref = useRef(null);
  const plate4Ref = useRef(null);
  const plate5Ref = useRef(null);
  const plateRefs = [plate1Ref, plate2Ref, plate3Ref, plate4Ref, plate5Ref];
  const ch1Ref = useRef(null);
  const ch2Ref = useRef(null);
  const ch3Ref = useRef(null);
  const ch4Ref = useRef(null);
  const ch5Ref = useRef(null);
  const laserConduitsRef = useRef(null);
  const fractureBeamRef = useRef(null);
  const stopLineRef = useRef(null);
  const stopTagRef = useRef(null);
  const warmRef = useRef(null);
  const floodRef = useRef(null);
  const progressBarRef = useRef(null);

  const lenisRef = useRef(null);
  const quickRotX = useRef(null);
  const quickRotY = useRef(null);
  const activeChapterRef = useRef(0);

  const [activeChapter, setActiveChapter] = useState(0);
  const [studioMode, setStudioMode] = useState('story'); // 'story' | 'sandbox'
  const [spacing, setSpacing] = useState(180);
  const [turn, setTurn] = useState(-18);
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [live, setLive] = useState(null);

  // The same check the order screen runs, answered by the engine in this page.
  useEffect(() => {
    let on = true;
    api.preOrderPgxCheck(story.patientId, story.order).then((r) => on && setLive(r)).catch(() => {});
    return () => { on = false; };
  }, []);

  // GSAP ScrollTrigger Master Timeline with Lenis
  useEffect(() => {
    if (studioMode !== 'story') return;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lenis = new Lenis({
      duration: 1.1,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: !still,
      wheelMultiplier: 1.0,
      touchMultiplier: 1.5,
      infinite: false
    });
    lenisRef.current = lenis;

    lenis.on('scroll', ScrollTrigger.update);

    const tickerFn = (time) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(tickerFn);
    gsap.ticker.lagSmoothing(0);

    // Mouse tilt setup
    if (scene3DRef.current && !still) {
      quickRotX.current = gsap.quickTo(scene3DRef.current, 'rotationX', { duration: 0.4, ease: 'power2.out' });
      quickRotY.current = gsap.quickTo(scene3DRef.current, 'rotationY', { duration: 0.4, ease: 'power2.out' });
    }

    const mm = gsap.matchMedia(scrollTrackRef);

    mm.add({
      isDesktop: "(min-width: 769px)",
      isMobile: "(max-width: 768px)"
    }, (context) => {
      const { isMobile } = context.conditions;

      // Runs with the smoothed timeline, not the raw scroll, so text and background change together.
      const paint = () => {
        const viewEl = pinnedViewportRef.current;
        if (!viewEl) return; // GSAP rewinds once more after the page has gone
        const t = tl.time();
        viewEl.dataset.tone = t < 4.2 || t > 9.3 ? 'dark' : t < 7.2 ? 'light' : 'red';
        if (floodRef.current && t > 6.8 && t < 8.2) {
          // The red starts wherever her gene result is on screen right now.
          const view = viewEl.getBoundingClientRect();
          const gene = plate2Ref.current.getBoundingClientRect();
          floodRef.current.style.setProperty('--x', `${gene.left + gene.width / 2 - view.left}px`);
          floodRef.current.style.setProperty('--y', `${gene.top + gene.height / 2 - view.top}px`);
        }
      };
      const tl = gsap.timeline({
        onUpdate: paint,
        scrollTrigger: {
          trigger: scrollTrackRef.current,
          start: 'top top',
          end: 'bottom bottom',
          pin: pinnedViewportRef.current,
          scrub: 0.6,
          anticipatePin: 1,
          onUpdate: (self) => {
            const p = self.progress;
            if (progressBarRef.current) {
              progressBarRef.current.style.width = `${p * 100}%`;
            }
            const ch = p < 0.15 ? 0 : p < 0.41 ? 1 : p < 0.67 ? 2 : p < 0.87 ? 3 : 4;
            if (activeChapterRef.current !== ch) {
              activeChapterRef.current = ch;
              setActiveChapter(ch);
            }
          }
        }
      });

      // Spatial positioning parameters: side-by-side on desktop, vertical split on mobile
      const sceneShiftX = isMobile ? 0 : 220;
      const sceneY = isMobile ? 80 : 0;
      const sceneScale = isMobile ? 0.70 : 1;

      if (isMobile) gsap.set([laserConduitsRef.current, fractureBeamRef.current], { scaleY: 0.575 });

      // 1. Initial State: Scene starts lowered below hero text
      tl.to(ch1Ref.current, { opacity: 0, y: isMobile ? -35 : -60, scale: 0.95, duration: 1.5, ease: 'power1.in' }, 0);
      tl.fromTo(scene3DRef.current, 
        { y: isMobile ? 180 : 140, scale: isMobile ? 0.62 : 0.9, x: 0 }, 
        { y: sceneY, scale: sceneScale, duration: 1.5, ease: 'power1.out' }, 
        0
      );

      // 2. Chapter 2 (1.4 -> 4.2): Deconstruction
      tl.fromTo(ch2Ref.current, 
        { opacity: 0, x: isMobile ? 0 : -50, y: isMobile ? 15 : 0 }, 
        { opacity: 1, x: 0, y: 0, duration: 0.8, ease: 'power2.out' }, 
        1.4
      );
      tl.to(scene3DRef.current, { 
        x: sceneShiftX, 
        y: sceneY,
        scale: sceneScale,
        rotateX: isMobile ? 14 : 18, 
        rotateY: isMobile ? -14 : -22, 
        rotateZ: 1, 
        duration: 2.0, 
        ease: 'power2.out' 
      }, 1.4);

      // Explode the 5 sleek glass bars along Z & Y with clean vertical separation
      tl.to(plate1Ref.current, { y: isMobile ? -115 : -200, z: isMobile ? 60 : 100, x: isMobile ? -8 : -15, rotateX: 2, duration: 2.2, ease: 'power1.inOut' }, 1.5);
      tl.to(plate2Ref.current, { y: isMobile ? -58 : -100, z: isMobile ? 30 : 50, x: isMobile ? -15 : -30, rotateY: 2, duration: 2.2, ease: 'power1.inOut' }, 1.5);
      tl.to(plate4Ref.current, { y: isMobile ? 58 : 100, z: isMobile ? -30 : -50, x: isMobile ? 15 : 30, rotateY: -2, duration: 2.2, ease: 'power1.inOut' }, 1.5);
      tl.to(plate5Ref.current, { y: isMobile ? 115 : 200, z: isMobile ? -60 : -100, x: isMobile ? 8 : 15, rotateX: -2, duration: 2.2, ease: 'power1.inOut' }, 1.5);

      tl.to(ch2Ref.current, { opacity: 0, x: isMobile ? 0 : -40, y: isMobile ? -15 : 0, duration: 0.6, ease: 'power2.in' }, 3.6);

      // 3. Chapter 3 (4.0 -> 6.8): Reference Resolution
      tl.to(scene3DRef.current, { 
        x: isMobile ? 0 : -220, 
        y: sceneY,
        scale: sceneScale,
        rotateX: isMobile ? 12 : 16, 
        rotateY: isMobile ? -10 : -14, 
        rotateZ: -1, 
        duration: 1.4, 
        ease: 'power2.inOut' 
      }, 3.8);
      tl.fromTo(ch3Ref.current, 
        { opacity: 0, x: isMobile ? 0 : 50, y: isMobile ? 15 : 0 }, 
        { opacity: 1, x: 0, y: 0, duration: 0.8, ease: 'power2.out' }, 
        isMobile ? 4.2 : 4.9
      );
      tl.fromTo(laserConduitsRef.current, { opacity: 0 }, { opacity: 1, duration: 0.8 }, 4.2);

      tl.to(ch3Ref.current, { opacity: 0, x: isMobile ? 0 : 40, y: isMobile ? -15 : 0, duration: 0.6, ease: 'power2.in' }, 6.3);

      // The colour tells the story too: cold while in pieces, warm once joined, red when caught, calm at the end.
      tl.fromTo(warmRef.current, { opacity: 0 }, { opacity: 1, duration: 0.7, ease: 'none' }, 3.9);
      tl.fromTo(floodRef.current, { '--r': '0vmax' }, { '--r': '150vmax', duration: 0.8, ease: 'none' }, 6.9);
      tl.set(warmRef.current, { opacity: 0 }, 8.2);
      tl.to(floodRef.current, { opacity: 0, duration: 0.7, ease: 'none' }, 8.95);

      // 4. Chapter 4 (6.6 -> 8.6): Silent Fracture
      tl.to(scene3DRef.current, { 
        x: sceneShiftX, 
        y: sceneY,
        scale: sceneScale,
        rotateX: isMobile ? 15 : 20, 
        rotateY: isMobile ? -16 : -24, 
        rotateZ: 1, 
        duration: 1.2, 
        ease: 'power2.inOut' 
      }, 6.5);
      tl.fromTo(ch4Ref.current, 
        { opacity: 0, x: isMobile ? 0 : -50, y: isMobile ? 15 : 0 }, 
        { opacity: 1, x: 0, y: 0, duration: 0.7, ease: 'power2.out' }, 
        7.35
      );
      // The gene result reaches the order, and the order stops.
      tl.fromTo(fractureBeamRef.current, { opacity: 0 }, { opacity: 1, duration: 0.1 }, 7.4);
      tl.fromTo(stopLineRef.current, { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.5, ease: 'none' }, 7.4);
      tl.to(laserConduitsRef.current, { opacity: 0.15, duration: 0.4 }, 7.2);
      tl.to([plate2Ref.current, plate5Ref.current], { borderColor: '#5C0A12', duration: 0.3 }, 7.5);
      tl.to(plate5Ref.current, { backgroundColor: '#FFE1DD', duration: 0.3 }, 7.8);
      tl.fromTo(stopTagRef.current, { opacity: 0, scale: 1.5 }, { opacity: 1, scale: 1, duration: 0.25, ease: 'power3.out' }, 7.9);

      tl.to(ch4Ref.current, { opacity: 0, x: isMobile ? 0 : -40, y: isMobile ? -15 : 0, duration: 0.6, ease: 'power2.in' }, 8.9);

      // 5. Chapter 5 (8.4 -> 10.0): Launchpad
      tl.to(scene3DRef.current, { 
        x: 0, 
        scale: isMobile ? 0.45 : 0.55, 
        opacity: 0, 
        y: isMobile ? -30 : -60, 
        duration: 1.2, 
        ease: 'power2.inOut' 
      }, 9.0);
      tl.to(laserConduitsRef.current, { opacity: 0, duration: 0.6 }, 9.0);
      tl.to(fractureBeamRef.current, { opacity: 0, duration: 0.6 }, 9.0);
      tl.fromTo(ch5Ref.current, { opacity: 0, scale: 0.94, y: 20 }, { opacity: 1, scale: 1, y: 0, duration: 1.0, ease: 'power2.out' }, 9.3);
    });

    return () => {
      gsap.ticker.remove(tickerFn);
      lenis.destroy();
      mm.revert();
    };
  }, [studioMode]);

  // Subtle Mouse Parallax (desktop fine pointers only)
  const handleMouseMove = useCallback((e) => {
    if (studioMode === 'sandbox' || !quickRotX.current || !quickRotY.current) return;
    if (typeof window !== 'undefined' && window.innerWidth <= 768) return;
    const nx = (e.clientX / window.innerWidth - 0.5) * 12;
    const ny = (e.clientY / window.innerHeight - 0.5) * -10;
    quickRotY.current(-18 + nx);
    quickRotX.current(18 + ny);
  }, [studioMode]);

  const scrollToShare = (share, options) => {
    if (!scrollTrackRef.current || !lenisRef.current) return;
    const top = scrollTrackRef.current.getBoundingClientRect().top + window.scrollY;
    lenisRef.current.scrollTo(top + share * (scrollTrackRef.current.offsetHeight - window.innerHeight), options);
  };

  const toggleAutoPlay = () => {
    if (isAutoPlaying) {
      // stop() alone would leave the page unable to scroll.
      lenisRef.current?.stop();
      lenisRef.current?.start();
      setIsAutoPlaying(false);
      return;
    }
    setIsAutoPlaying(true);
    scrollToShare(1, { duration: 20, easing: (t) => t, onComplete: () => setIsAutoPlaying(false) });
  };

  const go = (tab) => {
    setSelectedPatientId(story.patientId);
    setCurrentTab(tab);
    window.scrollTo(0, 0);
  };
  const openPlate = (p) => (p.open ? onSelectResource(...p.open) : go(p.tab));

  const exploring = studioMode === 'sandbox';
  const stoppedLive = live?.safetyStatus === 'CONTRAINDICATED';

  return (
    <div
      ref={scrollTrackRef}
      onMouseMove={handleMouseMove}
      className="story-track"
      style={{ height: exploring ? '100vh' : '5200px' }}
    >
      <div ref={pinnedViewportRef} className="story-view" data-tone="dark">
        {!exploring && (
          <>
            <div ref={warmRef} className="story-wash story-warm" aria-hidden />
            <div ref={floodRef} className="story-wash story-flood" aria-hidden />
          </>
        )}
        <div className="story-modes">
          <button onClick={() => setStudioMode('story')} data-on={!exploring}>Story</button>
          <button onClick={() => { window.scrollTo(0, 0); setStudioMode('sandbox'); }} data-on={exploring}>Explore the record</button>
          {!exploring && (
            <button onClick={toggleAutoPlay}>
              {isAutoPlaying ? <Pause size={13} aria-hidden /> : <Play size={13} aria-hidden />}
              {isAutoPlaying ? 'Pause' : 'Play'}
            </button>
          )}
        </div>

        {exploring && (
          <div className="story-explore">
            <label>Spread <input type="range" min="0" max="230" value={spacing} onChange={(e) => setSpacing(Number(e.target.value))} /></label>
            <label>Turn <input type="range" min="-60" max="60" value={turn} onChange={(e) => setTurn(Number(e.target.value))} /></label>
            <span>Click a card to open it</span>
          </div>
        )}

        {!exploring && (
          <>
            <div ref={ch1Ref} className="gpu-accel story-hero" style={{ pointerEvents: activeChapter === 0 ? 'auto' : 'none' }}>
              <h1>Catch the prescription that would have harmed the patient</h1>
              <p>HealthGraph reads a patient's records and checks new orders against their genes and their kidney results.</p>
              <div className="story-actions">
                <button className="story-main" onClick={() => scrollToShare(TARGETS[3], { duration: 3.5 })}>See the catch</button>
                <button className="story-quiet" onClick={() => go('dossier')}>Open a patient record</button>
              </div>
              <div className="story-hint">A working prototype with made-up patients. Scroll to follow one of them. <ChevronDown size={14} className="bounce" aria-hidden /></div>
            </div>

            <div ref={ch2Ref} className="gpu-accel story-card story-left" style={{ opacity: 0, pointerEvents: activeChapter === 1 ? 'auto' : 'none' }}>
              <h2>This is Eleanor. Her record is in pieces.</h2>
              <p>A gene test, a kidney test and her list of medicines were recorded at different times, by different people. A doctor in a hurry may only see one of them.</p>
            </div>

            <div ref={ch3Ref} className="gpu-accel story-card story-right" style={{ opacity: 0, pointerEvents: activeChapter === 2 ? 'auto' : 'none' }}>
              <h2>HealthGraph joins them back into one person.</h2>
              <p>Every result and every medicine is tied to Eleanor. In the sample data, {story.linksWorking} of {story.linksTotal} links between records work. The broken one was left in on purpose, and is reported rather than hidden.</p>
            </div>

            <div ref={ch4Ref} className="gpu-accel story-card story-left" style={{ opacity: 0, pointerEvents: activeChapter === 3 ? 'auto' : 'none' }}>
              <h2>Then a doctor orders clopidogrel. It is stopped.</h2>
              <p>The gene that switches this drug on barely works in Eleanor. She would take a pill every day and still be at risk of a clot, a heart attack or a stroke.</p>
              <p className="story-live" role="status">
                {!live && 'Asking the engine in this page to check the order…'}
                {live && stoppedLive && `Checked just now in your browser: ${live.alert.gene} ${live.alert.diplotype}, ${live.alert.phenotype.toLowerCase()}. Order not allowed.`}
                {live && !stoppedLive && `You have edited this record, so the live answer has changed: ${live.safetyStatus.toLowerCase().replace('_', ' ')}.`}
              </p>
            </div>

            <div ref={ch5Ref} className="gpu-accel story-end" style={{ opacity: 0, pointerEvents: activeChapter === 4 ? 'auto' : 'none' }}>
              <h2>Stopped before it reached her</h2>
              <p>The rule suggests {story.alternatives.join(' or ').toLowerCase()} instead. The doctor still decides.</p>
              <div className="story-doors">
                <button onClick={() => go('pgx')}>
                  <strong>See why it was stopped</strong>
                  <span>Follow the reason step by step, then change her record and try to fool it.</span>
                  <ArrowRight size={18} aria-hidden />
                </button>
                <button onClick={() => go('dossier')}>
                  <strong>Open Eleanor's record</strong>
                  <span>Her visits, results and medicines on one timeline.</span>
                  <ArrowRight size={18} aria-hidden />
                </button>
                <button onClick={() => go('benchmark')}>
                  <strong>Test the rules yourself</strong>
                  <span>Run every rule on hundreds of generated patients.</span>
                  <ArrowRight size={18} aria-hidden />
                </button>
              </div>
            </div>
          </>
        )}

        {/* The stack of records that comes apart, joins up and catches the order. */}
        <div
          ref={scene3DRef}
          className="perspective-1200 preserve-3d gpu-accel narrative-3d-scene"
          style={{
            position: 'absolute',
            width: '440px',
            height: '78px',
            top: '50%',
            left: '50%',
            marginTop: '-39px',
            marginLeft: '-220px',
            transform: exploring ? `rotateX(18deg) rotateY(${turn}deg)` : 'rotateX(18deg) rotateY(-18deg)',
            pointerEvents: exploring ? 'auto' : 'none',
            zIndex: 20,
          }}
        >
          <div ref={laserConduitsRef} className="gpu-accel story-lines" style={{ opacity: 0 }}>
            <svg aria-hidden="true">
              <path d="M 70 160 C 32 145, 42 75, 85 60" className="flowing-conduit" stroke="#14213D" />
              <path d="M 100 260 C 15 240, 20 75, 85 60" className="flowing-conduit" stroke="#14213D" />
              <path d="M 130 360 C 0 330, -5 80, 85 60" className="flowing-conduit" stroke="#14213D" />
              <path d="M 555 460 C 660 420, 640 90, 525 60" className="flowing-conduit" stroke="#14213D" />
            </svg>
          </div>
          <div ref={fractureBeamRef} className="gpu-accel story-lines" style={{ opacity: 0, zIndex: 26 }}>
            <svg aria-hidden="true">
              <path ref={stopLineRef} pathLength="1" d="M 510 160 C 640 185, 660 420, 555 460" stroke="#FFFFFF" strokeDasharray="1" style={{ strokeWidth: 4 }} />
            </svg>
          </div>

          {PLATES.map((p, i) => {
            const [x, y, z] = SPREAD[i];
            const Tag = exploring ? 'button' : 'div';
            return (
              <Tag
                key={p.label}
                ref={plateRefs[i]}
                onClick={exploring ? () => openPlate(p) : undefined}
                className="apple-glass-plate gpu-accel story-plate"
                style={{
                  transform: exploring ? `translate3d(${x}px, ${y * spacing}px, ${z * spacing}px)` : 'translate3d(0, 0, 0)',
                  cursor: exploring ? 'pointer' : 'default',
                }}
              >
                <span className="story-plate-top"><span style={{ color: p.colour }}>{p.label}</span><span>{p.id}</span></span>
                <span className="story-plate-title">{p.title}</span>
                <span className="story-plate-note">{p.note}</span>
                {i === 4 && !exploring && <span ref={stopTagRef} className="story-stop" style={{ opacity: 0 }}>Stopped</span>}
              </Tag>
            );
          })}
        </div>

        {!exploring && (
          <nav className="story-dock" aria-label="Story chapters">
            {CHAPTERS.map((title, i) => (
              <button key={title} onClick={() => scrollToShare(TARGETS[i], { duration: 1.2 })} data-on={activeChapter === i} aria-current={activeChapter === i ? 'step' : undefined}>
                <span>{title}</span>
              </button>
            ))}
            <span className="story-progress"><span ref={progressBarRef} /></span>
          </nav>
        )}
      </div>
    </div>
  );
}
