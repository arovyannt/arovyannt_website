'use client';

import Image from 'next/image';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { HERO_ASSETS, HERO_COPY, HERO_DESKTOP_PHRASES, HERO_PHONE_MEDIA_QUERY } from './hero-data';
import { LivingContoursCanvas } from './living-contours-canvas';
import styles from './hero.module.css';

const BLOB_COUNT = 3;

/**
 * Desktop & Tablet Hero V4 implementation (recreated cleanly in React/TS).
 * Permanent production reveal: Variant C (refined staggered tile pattern with radial
 * fade + 14s CSS-only ambient Mint/Gold breathing glow). Temporary Reveal All and
 * A/B/C dev-only controls have been completely removed.
 * Retains pointer, touch, and accessible focus-only keyboard reveal interactions.
 * Replaces Spectral with genuine Philosopher (Decision E1). Never uses iframe/HTML embed.
 */
export function HeroDesktop() {
  const heroRef = useRef<HTMLDivElement>(null);
  const circleRefs = useRef<Array<SVGCircleElement | null>>([]);
  const [revealed, setRevealed] = useState(false);
  const [trioMounted, setTrioMounted] = useState(false);
  const [revealLayerActive, setRevealLayerActive] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const [ambientActive, setAmbientActive] = useState(false);
  const [inViewport, setInViewport] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);

  const rawId = useId().replace(/:/g, '');
  const gooId = `ar-goo-${rawId}`;
  const maskId = `ar-reveal-mask-${rawId}`;

  const toggleReveal = useCallback(() => {
    setTrioMounted(true);
    setRevealed((prev) => !prev);
    setRevealLayerActive(!revealed);
  }, [revealed]);

  const warmTrioIfDesktop = useCallback(() => {
    if (window.matchMedia(HERO_PHONE_MEDIA_QUERY).matches) return;
    setTrioMounted(true);
  }, []);

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;

    const phoneQuery = window.matchMedia(HERO_PHONE_MEDIA_QUERY);
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    let width = hero.clientWidth || 1;
    let height = hero.clientHeight || 1;
    let pointerX = width / 2;
    let pointerY = height / 2;
    let lastX = pointerX;
    let lastY = pointerY;
    let speed = 0;
    let radius = 0;
    let active = false;
    let visible = true;
    let rafId = 0;
    let lastTs = 0;
    let disposed = false;
    let idleHandle: number | null = null;
    let timeoutHandle: number | null = null;
    let trioWarmed = false;

    const preloadTrioInCache = () => {
      if (disposed || trioWarmed || phoneQuery.matches) return;
      trioWarmed = true;
      const img = new window.Image();
      img.decoding = 'async';
      img.fetchPriority = 'low';
      img.src = HERO_ASSETS.trio.src;
      if (typeof img.decode === 'function') {
        void img.decode().catch(() => {
          // Ignore abort/decode rejections if navigated away before idle fetch completes.
        });
      }
    };

    const scheduleIdleWarmup = () => {
      if (phoneQuery.matches || trioWarmed) return;
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(preloadTrioInCache, { timeout: 1800 });
      } else {
        timeoutHandle = window.setTimeout(preloadTrioInCache, 1200);
      }
    };

    const points = Array.from({ length: BLOB_COUNT }, () => ({ x: pointerX, y: pointerY }));

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTs = 0;
    };

    const updateParallax = (px: string, py: string) => {
      hero.style.setProperty('--hero-px', px);
      hero.style.setProperty('--hero-py', py);
    };

    const drawCircles = () => {
      for (let i = 0; i < BLOB_COUNT; i++) {
        const el = circleRefs.current[i];
        const p = points[i];
        if (!el || !p) continue;
        const r =
          i === 0
            ? radius
            : Math.max(
                0,
                radius *
                  (0.6 - i * 0.075) *
                  Math.min(1, speed / 12 + Math.hypot(p.x - pointerX, p.y - pointerY) / 100),
              );
        el.setAttribute('cx', p.x.toFixed(2));
        el.setAttribute('cy', p.y.toFixed(2));
        el.setAttribute('r', r.toFixed(2));
      }
    };

    const tick = (now: number) => {
      if (disposed || phoneQuery.matches || !visible || document.hidden) {
        stopLoop();
        return;
      }
      const dt = lastTs ? Math.min(50, now - lastTs) : 16;
      lastTs = now;

      const reduced = motionQuery.matches;
      const k = reduced ? 1 : 1 - Math.exp(-dt / 70);
      speed += (Math.hypot(pointerX - lastX, pointerY - lastY) - speed) * 0.2;
      lastX = pointerX;
      lastY = pointerY;

      const targetRadius = active ? Math.min(width * 0.34, height * 0.38) * 0.46 : 0;
      radius += (targetRadius - radius) * (reduced ? 1 : 1 - Math.exp(-dt / 100));

      let maxDelta = Math.abs(targetRadius - radius);
      for (let i = 0; i < BLOB_COUNT; i++) {
        const p = points[i];
        const target =
          i === 0 ? { x: pointerX, y: pointerY } : (points[i - 1] ?? { x: pointerX, y: pointerY });
        if (!p) continue;
        const dx = (target.x - p.x) * k;
        const dy = (target.y - p.y) * k;
        p.x += dx;
        p.y += dy;
        maxDelta = Math.max(maxDelta, Math.abs(dx), Math.abs(dy));
      }

      drawCircles();

      if (!reduced) {
        updateParallax(
          active ? `${((width / 2 - pointerX) * 0.012).toFixed(2)}px` : '0px',
          active ? `${((height / 2 - pointerY) * 0.012).toFixed(2)}px` : '0px',
        );
      } else {
        updateParallax('0px', '0px');
      }

      if (!active && radius < 0.15 && maxDelta < 0.15 && speed < 0.15) {
        radius = 0;
        speed = 0;
        drawCircles();
        updateParallax('0px', '0px');
        setRevealLayerActive(false);
        stopLoop();
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    const ensureRunning = () => {
      if (disposed || rafId || phoneQuery.matches || !visible || document.hidden) return;
      rafId = window.requestAnimationFrame(tick);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (phoneQuery.matches) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button')) return;
      const bounds = hero.getBoundingClientRect();
      pointerX = e.clientX - bounds.left;
      pointerY = e.clientY - bounds.top;
      if (!active) {
        for (const p of points) {
          p.x = pointerX;
          p.y = pointerY;
        }
        lastX = pointerX;
        lastY = pointerY;
        trioWarmed = true;
        setTrioMounted(true);
        setRevealLayerActive(true);
        setAmbientActive(true);
      }
      active = true;
      ensureRunning();
    };

    const handlePointerLeave = () => {
      active = false;
      setAmbientActive(false);
      ensureRunning();
    };

    const handleResize = () => {
      width = Math.max(1, hero.clientWidth);
      height = Math.max(1, hero.clientHeight);
      if (!active) {
        pointerX = width / 2;
        pointerY = height / 2;
        for (const p of points) {
          p.x = pointerX;
          p.y = pointerY;
        }
        drawCircles();
      }
    };

    const handleVisibility = () => {
      setPageVisible(!document.hidden);
      if (document.hidden) {
        stopLoop();
      } else if (active) {
        ensureRunning();
      }
    };

    const handleMotionChange = () => {
      if (motionQuery.matches) {
        updateParallax('0px', '0px');
      }
      ensureRunning();
    };

    const handleMediaChange = () => {
      if (phoneQuery.matches) {
        active = false;
        setAmbientActive(false);
        stopLoop();
        updateParallax('0px', '0px');
      }
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(hero);

    const intersectionObserver = new IntersectionObserver((entries) => {
      const first = entries[0];
      if (!first) return;
      visible = first.isIntersecting;
      setInViewport(visible);
      if (!visible) stopLoop();
      else if (active) ensureRunning();
    });
    intersectionObserver.observe(hero);

    hero.addEventListener('pointermove', handlePointerMove);
    hero.addEventListener('pointerdown', handlePointerMove);
    hero.addEventListener('pointerleave', handlePointerLeave);
    hero.addEventListener('pointercancel', handlePointerLeave);
    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery.addEventListener('change', handleMotionChange);
    phoneQuery.addEventListener('change', handleMediaChange);

    handleResize();
    scheduleIdleWarmup();

    return () => {
      disposed = true;
      stopLoop();
      if (idleHandle !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle);
      }
      if (timeoutHandle !== null) {
        window.clearTimeout(timeoutHandle);
      }
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      hero.removeEventListener('pointermove', handlePointerMove);
      hero.removeEventListener('pointerdown', handlePointerMove);
      hero.removeEventListener('pointerleave', handlePointerLeave);
      hero.removeEventListener('pointercancel', handlePointerLeave);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery.removeEventListener('change', handleMotionChange);
      phoneQuery.removeEventListener('change', handleMediaChange);
    };
  }, []);

  const isAmbientRunning = (revealed || ambientActive) && inViewport && pageVisible;

  return (
    <div
      ref={heroRef}
      className={styles.desktopHero}
      aria-label="AROVYANNT interactive hero"
      role="region"
    >
      {/* Screen-reader accessible heading, reveal pillars, and discovery instructions */}
      <h1 className="sr-only">AROVYANNT</h1>
      <p className="sr-only">{HERO_DESKTOP_PHRASES.map((phrase) => phrase.srText).join('. ')}.</p>
      <p className="sr-only">{HERO_COPY.accessibleHint}</p>

      <svg className={styles.defs} aria-hidden="true" focusable="false">
        <defs>
          <filter id={gooId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="13" result="blur" />
            <feColorMatrix
              in="blur"
              type="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -9"
            />
          </filter>
          <mask
            id={maskId}
            maskUnits="objectBoundingBox"
            maskContentUnits="userSpaceOnUse"
            x="0"
            y="0"
            width="1"
            height="1"
            style={{ maskType: 'alpha' }}
          >
            <g filter={`url(#${gooId})`}>
              {Array.from({ length: BLOB_COUNT }).map((_, i) => (
                <circle
                  key={i}
                  ref={(el) => {
                    circleRefs.current[i] = el;
                  }}
                  fill="white"
                  cx="0"
                  cy="0"
                  r="0"
                />
              ))}
            </g>
          </mask>
        </defs>
      </svg>

      <div className={`${styles.layer} ${styles.rest}`}>
        <LivingContoursCanvas
          variant="desktop"
          protectSelector="[data-contour-protect='desktop']"
          className={styles.livingContours}
        />
        <div className={`${styles.lockup} ${introDone ? styles.introDone : ''}`}>
          <Image
            src={HERO_ASSETS.symbol.src}
            alt={HERO_ASSETS.symbol.alt}
            width={HERO_ASSETS.symbol.width}
            height={HERO_ASSETS.symbol.height}
            unoptimized
            data-contour-protect="desktop"
            className={styles.symbol}
            preload
            fetchPriority="high"
            decoding="async"
          />
          <Image
            src={HERO_ASSETS.wordmark.src}
            alt={HERO_ASSETS.wordmark.alt}
            width={HERO_ASSETS.wordmark.width}
            height={HERO_ASSETS.wordmark.height}
            unoptimized
            data-contour-protect="desktop"
            className={styles.word}
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
          <p
            data-contour-protect="desktop"
            className={styles.tag}
            onAnimationEnd={() => setIntroDone(true)}
          >
            {HERO_COPY.tagline}
          </p>
        </div>
      </div>

      <div
        className={`${styles.layer} ${styles.reveal}`}
        data-revealed={revealed ? 'true' : 'false'}
        style={{
          visibility: revealed || revealLayerActive ? 'visible' : 'hidden',
          maskImage: revealed ? 'none' : `url(#${maskId})`,
          WebkitMaskImage: revealed ? 'none' : `url(#${maskId})`,
        }}
      >
        <div className={styles.tilesRefined} aria-hidden="true" />
        <div
          aria-hidden="true"
          data-ambient-glow={isAmbientRunning ? 'running' : 'paused'}
          className={`${styles.ambientGlow} ${isAmbientRunning ? styles.ambientGlowRunning : ''}`}
        />
        {trioMounted ? (
          <Image
            src={HERO_ASSETS.trio.src}
            alt={HERO_ASSETS.trio.alt}
            width={HERO_ASSETS.trio.width}
            height={HERO_ASSETS.trio.height}
            unoptimized
            className={styles.trio}
            loading="eager"
            decoding="async"
          />
        ) : null}
        {HERO_DESKTOP_PHRASES.map((phrase) => (
          <span
            key={phrase.id}
            aria-hidden="true"
            className={`${styles.phrase} ${styles[phrase.id]} ${
              phrase.tone === 'gold'
                ? styles.phraseGold
                : phrase.tone === 'mint'
                  ? styles.phraseMint
                  : styles.phraseLight
            }`}
            style={{
              fontWeight: phrase.weight,
              fontStyle: phrase.italic ? 'italic' : 'normal',
            }}
          >
            {phrase.lines.map((line, idx) => (
              <span key={line}>
                {idx > 0 ? <br /> : null}
                {line}
              </span>
            ))}
          </span>
        ))}
      </div>

      {/* Accessible focus-only toggle for keyboard/non-hover users (invisible at rest). */}
      <button
        type="button"
        aria-pressed={revealed}
        onFocus={warmTrioIfDesktop}
        onClick={toggleReveal}
        data-testid="keyboard-reveal-toggle"
        className="sr-only focus:not-sr-only focus:absolute focus:right-4 focus:bottom-4 focus:z-20 focus:rounded-pill focus:border focus:border-pine focus:bg-alabaster focus:px-4 focus:py-2 focus:font-sans focus:text-xs focus:font-semibold focus:text-pine focus:outline-2 focus:outline-offset-2 focus:outline-sage"
      >
        {revealed ? HERO_COPY.returnRestLabel : HERO_COPY.accessibleRevealLabel}
      </button>
    </div>
  );
}
