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
  className?: string;
  onStateChange?: (state: AnimState) => void;
}

// Balanced directional anchors (top, bottom, left, right & intermediate) used strictly
// when a canvas is cropped by a narrow `windowRect` (footer wordmark). Keeps exact Hero
// emitter count (6), ring count (8), scale, stroke, colour, speed, and easing unchanged.
const WINDOW_DISTRIBUTED_ANCHORS: ReadonlyArray<readonly [number, number]> = [
  [0.14, -0.35], // top-left (gold)
  [0.82, -0.35], // top-right (pine)
  [-0.06, 0.5], // left (gold)
  [1.06, 0.5], // right (gold)
  [0.36, 1.35], // bottom-left (pine)
  [0.64, 1.35], // bottom-right (gold)
];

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
      const maxRadius = (18 + 114) * scale;

      for (let i = 0; i < CONTOUR_SITES.length; i++) {
        const phase = elapsed * 0.16 + i * 1.93;
        let cx: number;
        let cy: number;

        if (win) {
          const anchor = WINDOW_DISTRIBUTED_ANCHORS[i];
          if (!anchor) continue;
          const [ax, ay] = anchor;
          const fx = 0.08 + i * 0.013;
          const fy = 0.065 + ((i * 3) % 5) * 0.014;
          cx =
            win.x +
            win.w * ax +
            Math.sin(elapsed * fx + i * 2.17) * win.w * 0.22 +
            Math.sin(phase) * 12 * scale;
          cy =
            win.y +
            win.h * ay +
            Math.cos(elapsed * fy + i * 2.39) * (win.h * 0.85 + 0.12 * maxRadius) +
            Math.cos(phase * 0.8) * 15 * scale;
        } else {
          const site = CONTOUR_SITES[i];
          if (!site) continue;
          const [sx, sy] = site;
          cx = width * sx + Math.sin(phase) * 12 * scale;
          cy = height * sy + Math.cos(phase * 0.8) * 15 * scale;
        }
        const isGold = i % 3 !== 1;
        const rgb = isGold ? '173,126,43' : '11,46,30';

        for (let j = 0; j < 8; j++) {
          const u = (((elapsed / (13 + i * 0.8) + j / 8 + i * 0.19) % 1) + 1) % 1;
          const radius = (18 + u * 114) * scale;
          const fade = Math.pow(Math.sin(Math.PI * u), 1.6);

          ctx.beginPath();
          for (let k = 0; k <= 100; k++) {
            const angle = (k / 100) * Math.PI * 2;
            const r =
              radius *
              (1 + 0.17 * Math.sin(3 * angle + phase) + 0.085 * Math.cos(2 * angle - phase * 0.7));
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
        elapsed += Math.min((now - lastTs) / 1000, 0.05);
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
  }, [variant, protectSelector, alwaysActive]);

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
