'use client';

import { useEffect, useRef, useState } from 'react';
import { CONTOUR_SITES, HERO_PHONE_MEDIA_QUERY } from './hero-data';

export type ContoursVariant = 'desktop' | 'phone';
type AnimState = 'running' | 'paused' | 'reduced' | 'inactive';

interface WindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LivingContoursCanvasProps {
  variant: ContoursVariant;
  protectSelector?: string;
  alwaysActive?: boolean;
  windowRect?: WindowRect | null;
  maxActiveRipples?: number | null;
  className?: string;
  onStateChange?: (state: AnimState) => void;
}

export type RippleZone = 'top' | 'bottom' | 'left' | 'right' | 'inside';

export interface ScheduledRipple {
  id: number;
  zone: RippleZone;
  originX: number; // normalized relative to windowRect (0..1, slightly outside on edges)
  originY: number; // normalized relative to windowRect (0..1, slightly outside on edges)
  driftAngle: number; // randomised flow angle in radians
  driftSpeed: number; // subtle drift magnitude multiplier
  phaseOffset: number;
  duration: number; // single-ring lifetime in seconds (matches Hero 13..17s range)
  age: number;
  isGold: boolean;
}

const RIPPLE_ZONES: readonly RippleZone[] = ['top', 'bottom', 'left', 'right', 'inside'];
const RING_COUNT = 8;

function randomBetween(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function pickZoneOrigin(zone: RippleZone, rng: () => number): { x: number; y: number } {
  switch (zone) {
    case 'top':
      return { x: randomBetween(rng, 0.08, 0.92), y: randomBetween(rng, -0.65, -0.1) };
    case 'bottom':
      return { x: randomBetween(rng, 0.08, 0.92), y: randomBetween(rng, 1.1, 1.65) };
    case 'left':
      return { x: randomBetween(rng, -0.16, -0.02), y: randomBetween(rng, 0.05, 0.95) };
    case 'right':
      return { x: randomBetween(rng, 1.02, 1.16), y: randomBetween(rng, 0.05, 0.95) };
    case 'inside':
      return { x: randomBetween(rng, 0.12, 0.88), y: randomBetween(rng, 0.15, 0.85) };
  }
}

export function getRippleTotalLifetime(ripple: Pick<ScheduledRipple, 'duration'>): number {
  const ringSpacing = ripple.duration / RING_COUNT;
  return ripple.duration + (RING_COUNT - 1) * ringSpacing;
}

export interface RippleScheduler {
  readonly active: readonly ScheduledRipple[];
  step: (dt: number) => void;
}

/**
 * Discrete ripple lifecycle scheduler isolated to the footer wordmark (`maxActiveRipples`).
 * - Strictly caps simultaneously active ripple systems at `maxActive`.
 * - Allows natural 0-active and 1-active periods with randomised spawn intervals.
 * - Defers new spawning while at capacity; removes ripples ONLY after all 8 rings fade to u >= 1.
 * - Hero instances do not use this scheduler and remain completely unchanged.
 */
export function createRippleScheduler(
  maxActive: number,
  rng: () => number = Math.random,
): RippleScheduler {
  let nextId = 1;
  let active: ScheduledRipple[] = [];
  let spawnCountdown = randomBetween(rng, 0.4, 1.8);

  const spawnOne = () => {
    const occupied = new Set(active.map((r) => r.zone));
    const candidates = RIPPLE_ZONES.filter((z) => !occupied.has(z));
    const pool = candidates.length > 0 ? candidates : RIPPLE_ZONES;
    const zone = pool[Math.floor(rng() * pool.length)] ?? 'inside';
    const origin = pickZoneOrigin(zone, rng);
    const duration = randomBetween(rng, 13, 17);

    active.push({
      id: nextId++,
      zone,
      originX: origin.x,
      originY: origin.y,
      driftAngle: rng() * Math.PI * 2,
      driftSpeed: randomBetween(rng, 0.75, 1.25),
      phaseOffset: rng() * Math.PI * 2,
      duration,
      age: 0,
      isGold: rng() < 2 / 3,
    });
  };

  const step = (dt: number) => {
    if (dt <= 0) return;

    const previousCount = active.length;
    const remaining: ScheduledRipple[] = [];
    for (const ripple of active) {
      const nextAge = ripple.age + dt;
      if (nextAge < getRippleTotalLifetime(ripple)) {
        ripple.age = nextAge;
        remaining.push(ripple);
      }
    }
    active = remaining;

    if (active.length < previousCount && active.length < maxActive) {
      // Wait a fresh natural interval after completion instead of spawning immediately.
      spawnCountdown =
        active.length === 0 ? randomBetween(rng, 1.2, 4.5) : randomBetween(rng, 3.0, 10.5);
    }

    if (active.length >= maxActive) {
      // Strictly defer generation while at capacity.
      return;
    }

    spawnCountdown -= dt;
    if (spawnCountdown <= 0) {
      spawnOne();
      if (active.length < maxActive) {
        spawnCountdown = randomBetween(rng, 3.0, 11.0);
      }
    }
  };

  return {
    get active() {
      return active;
    },
    step,
  };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Canvas 2D Living Contours engine faithfully recreated from Master Hero V4 / Phone V9.
 * Optimization preserving visual fidelity: caches the `destination-out` text-feathering
 * mask on an offscreen canvas rebuilt only on resize / font load (not per frame).
 */
export function LivingContoursCanvas({
  variant,
  protectSelector = '',
  alwaysActive = false,
  windowRect = null,
  maxActiveRipples = null,
  className = '',
  onStateChange,
}: LivingContoursCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const windowRectRef = useRef<WindowRect | null>(windowRect);
  const onStateChangeRef = useRef(onStateChange);
  const [animState, setAnimState] = useState<AnimState>('inactive');

  useEffect(() => {
    windowRectRef.current = windowRect;
    onStateChangeRef.current = onStateChange;
  }, [windowRect, onStateChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const phoneQuery = window.matchMedia(HERO_PHONE_MEDIA_QUERY);
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    // Offscreen alpha mask storing radial text-feathering cutouts.
    const maskCanvas = document.createElement('canvas');
    const maskCtx = maskCanvas.getContext('2d');

    let width = 1;
    let height = 1;
    let dpr = 1;
    let rafId = 0;
    let elapsed = 0;
    let lastTs = 0;
    let isVisible = true;
    let disposed = false;
    let rects: Rect[] = [];
    const scheduler =
      maxActiveRipples !== null && maxActiveRipples > 0
        ? createRippleScheduler(maxActiveRipples)
        : null;

    const isVariantActive = () =>
      alwaysActive || (variant === 'phone' ? phoneQuery.matches : !phoneQuery.matches);

    const updateState = (next: AnimState) => {
      setAnimState(next);
      onStateChangeRef.current?.(next);
    };

    const rebuildMaskCache = () => {
      if (!maskCtx) return;
      maskCanvas.width = canvas.width;
      maskCanvas.height = canvas.height;
      maskCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      maskCtx.clearRect(0, 0, width, height);

      for (const r of rects) {
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        const rx = r.w / 2 + 20;
        const ry = r.h / 2 + 14;
        maskCtx.save();
        maskCtx.translate(cx, cy);
        maskCtx.scale(rx, ry);
        const grad = maskCtx.createRadialGradient(0, 0, 0, 0, 0, 1);
        grad.addColorStop(0, 'rgba(0,0,0,0.99)');
        grad.addColorStop(0.72, 'rgba(0,0,0,0.95)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        maskCtx.fillStyle = grad;
        maskCtx.fillRect(-1, -1, 2, 2);
        maskCtx.restore();
      }
    };

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const scale =
        variant === 'desktop'
          ? Math.max(1, Math.min(width / 390, height / 260, 3.2))
          : Math.min(width / 390, 1.5);
      const goldAlpha = variant === 'desktop' ? 0.48 : 0.62;
      const pineAlpha = variant === 'desktop' ? 0.22 : 0.29;
      const strokeScale = variant === 'desktop' ? Math.sqrt(scale) : scale;

      const win = windowRectRef.current;

      if (scheduler && win) {
        canvas.dataset.activeRipples = String(scheduler.active.length);
        for (const ripple of scheduler.active) {
          const phase = ripple.age * 0.16 + ripple.phaseOffset;
          const driftDist = ripple.age * 1.4 * ripple.driftSpeed * scale;
          const cx =
            win.x +
            win.w * ripple.originX +
            Math.cos(ripple.driftAngle) * driftDist +
            Math.sin(phase) * 12 * scale;
          const cy =
            win.y +
            win.h * ripple.originY +
            Math.sin(ripple.driftAngle) * driftDist +
            Math.cos(phase * 0.8) * 15 * scale;
          const rgb = ripple.isGold ? '173,126,43' : '11,46,30';
          const ringSpacing = ripple.duration / RING_COUNT;

          for (let j = 0; j < RING_COUNT; j++) {
            const u = (ripple.age - j * ringSpacing) / ripple.duration;
            if (u <= 0 || u >= 1) continue;
            const radius = (18 + u * 114) * scale;
            const fade = Math.pow(Math.sin(Math.PI * u), 1.6);

            ctx.beginPath();
            for (let k = 0; k <= 100; k++) {
              const angle = (k / 100) * Math.PI * 2;
              const r =
                radius *
                (1 +
                  0.17 * Math.sin(3 * angle + phase) +
                  0.085 * Math.cos(2 * angle - phase * 0.7));
              const px = cx + Math.cos(angle) * r;
              const py = cy + Math.sin(angle) * r * 0.82;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.strokeStyle = `rgba(${rgb},${fade * (ripple.isGold ? goldAlpha : pineAlpha)})`;
            ctx.lineWidth = (ripple.isGold ? 0.85 : 0.7) * strokeScale;
            ctx.stroke();
          }
        }
      } else {
        for (let i = 0; i < CONTOUR_SITES.length; i++) {
          const site = CONTOUR_SITES[i];
          if (!site) continue;
          const [sx, sy] = site;
          const phase = elapsed * 0.16 + i * 1.93;
          const cx = width * sx + Math.sin(phase) * 12 * scale;
          const cy = height * sy + Math.cos(phase * 0.8) * 15 * scale;
          const isGold = i % 3 !== 1;
          const rgb = isGold ? '173,126,43' : '11,46,30';

          for (let j = 0; j < RING_COUNT; j++) {
            const u = (((elapsed / (13 + i * 0.8) + j / RING_COUNT + i * 0.19) % 1) + 1) % 1;
            const radius = (18 + u * 114) * scale;
            const fade = Math.pow(Math.sin(Math.PI * u), 1.6);

            ctx.beginPath();
            for (let k = 0; k <= 100; k++) {
              const angle = (k / 100) * Math.PI * 2;
              const r =
                radius *
                (1 +
                  0.17 * Math.sin(3 * angle + phase) +
                  0.085 * Math.cos(2 * angle - phase * 0.7));
              const px = cx + Math.cos(angle) * r;
              const py = cy + Math.sin(angle) * r * 0.82;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.strokeStyle = `rgba(${rgb},${fade * (isGold ? goldAlpha : pineAlpha)})`;
            ctx.lineWidth = (isGold ? 0.85 : 0.7) * strokeScale;
            ctx.stroke();
          }
        }
      }

      if (maskCtx && rects.length > 0) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'destination-out';
        ctx.drawImage(maskCanvas, 0, 0);
        ctx.restore();
      }
    };

    const measureAndDraw = () => {
      if (disposed || !isVariantActive()) return;
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      // Cap DPR at 1.5 on both desktop and mobile to prevent excessive iOS GPU fill cost.
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);

      const scale =
        variant === 'desktop'
          ? Math.max(1, Math.min(width / 390, height / 260, 3.2))
          : Math.min(width / 390, 1.5);
      const strokeScale = variant === 'desktop' ? Math.sqrt(scale) : scale;
      canvas.dataset.contourWidth = String(Math.round(width));
      canvas.dataset.contourHeight = String(Math.round(height));
      canvas.dataset.contourScale = scale.toFixed(4);
      canvas.dataset.contourMaxRadius = ((18 + 114) * scale).toFixed(2);
      canvas.dataset.contourGoldWidth = (0.85 * strokeScale).toFixed(3);
      canvas.dataset.contourPineWidth = (0.7 * strokeScale).toFixed(3);

      const base = container.getBoundingClientRect();
      rects = protectSelector
        ? Array.from(container.querySelectorAll(protectSelector)).map((el) => {
            const rect = el.getBoundingClientRect();
            return {
              x: rect.left - base.left,
              y: rect.top - base.top,
              w: rect.width,
              h: rect.height,
            };
          })
        : [];

      rebuildMaskCache();
      draw();
    };

    const stopLoop = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastTs = 0;
    };

    const loop = (now: number) => {
      if (disposed) return;
      if (lastTs) {
        const dt = Math.min((now - lastTs) / 1000, 0.05);
        elapsed += dt;
        scheduler?.step(dt);
      }
      lastTs = now;
      draw();
      rafId = window.requestAnimationFrame(loop);
    };

    const sync = () => {
      stopLoop();
      if (disposed) return;
      if (!isVariantActive()) {
        updateState('inactive');
        return;
      }
      measureAndDraw();
      if (motionQuery.matches) {
        updateState('reduced');
        return;
      }
      if (isVisible && !document.hidden) {
        updateState('running');
        rafId = window.requestAnimationFrame(loop);
      } else {
        updateState('paused');
      }
    };

    const resizeObserver = new ResizeObserver(measureAndDraw);
    resizeObserver.observe(container);

    const intersectionObserver = new IntersectionObserver((entries) => {
      const first = entries[0];
      if (!first) return;
      isVisible = first.isIntersecting;
      sync();
    });
    intersectionObserver.observe(container);

    document.addEventListener('visibilitychange', sync);
    motionQuery.addEventListener('change', sync);
    phoneQuery.addEventListener('change', sync);

    const fontsReady = document.fonts?.ready;
    if (fontsReady) {
      void fontsReady.then(() => {
        if (!disposed) measureAndDraw();
      });
    }

    sync();

    return () => {
      disposed = true;
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', sync);
      motionQuery.removeEventListener('change', sync);
      phoneQuery.removeEventListener('change', sync);
    };
  }, [variant, protectSelector, alwaysActive, maxActiveRipples]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-contours-variant={variant}
      data-anim-state={animState}
      className={className}
    />
  );
}
