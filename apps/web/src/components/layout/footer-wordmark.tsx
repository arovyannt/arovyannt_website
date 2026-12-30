'use client';

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { brandMetadata } from '@arovyannt/ui';
import { HERO_PHONE_MEDIA_QUERY } from '../hero/hero-data';
import { LivingContoursCanvas, type ContoursVariant } from '../hero/living-contours-canvas';
import styles from './footer-wordmark.module.css';

type WordmarkAnimState = 'running' | 'paused' | 'reduced' | 'inactive';

interface HeroSurfaceSpec {
  width: number;
  height: number;
  maskWidth: number;
  maskHeight: number;
  variant: ContoursVariant;
}

/**
 * Footer AROVYANNT wordmark acting exclusively as an alpha clipping window over
 * the exact full-scale Hero `LivingContoursCanvas` animation surface.
 *
 * - Base layer: transparent monochromatic Alabaster (#F6F5F0) derivative of the
 *   original `Arovyannt_NameOnly_transparent.png` artwork (exact 8:1 aspect ratio
 *   and custom V–Y connection preserved; original raw PNG untouched).
 * - Animation surface: dynamically mirrors the rendered `[data-hero-section]`
 *   dimensions and active variant (`desktop` on desktop/tablet, `phone` on mobile)
 *   so effective scale, contour radius, line thickness, spacing, speed, easing,
 *   colours, and opacity are mathematically identical to the Hero at every viewport.
 * - Lifecycle: runs indefinitely while visible, pauses offscreen or when the
 *   document is hidden, and falls back to static Alabaster under `prefers-reduced-motion`.
 * - Accessibility note (D-28): visible Pause/Resume button intentionally omitted per
 *   owner-approved WCAG 2.2 SC 2.2.2 exception; deferred for review in M11.
 */
export function FooterWordmark() {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [animState, setAnimState] = useState<WordmarkAnimState>('inactive');
  const [surface, setSurface] = useState<HeroSurfaceSpec | null>(null);

  useEffect(() => {
    const heroEl = document.querySelector('[data-hero-section="true"]') as HTMLElement | null;
    const maskEl = wrapperRef.current;
    const phoneQuery = window.matchMedia(HERO_PHONE_MEDIA_QUERY);

    const measure = () => {
      if (!heroEl || !maskEl) return;
      const heroRect = heroEl.getBoundingClientRect();
      const maskRect = maskEl.getBoundingClientRect();
      if (
        heroRect.width <= 0 ||
        heroRect.height <= 0 ||
        maskRect.width <= 0 ||
        maskRect.height <= 0
      )
        return;
      const next: HeroSurfaceSpec = {
        width: Math.round(heroRect.width),
        height: Math.round(heroRect.height),
        maskWidth: Math.round(maskRect.width),
        maskHeight: Math.round(maskRect.height),
        variant: phoneQuery.matches ? 'phone' : 'desktop',
      };
      setSurface((prev) =>
        prev &&
        prev.width === next.width &&
        prev.height === next.height &&
        prev.maskWidth === next.maskWidth &&
        prev.maskHeight === next.maskHeight &&
        prev.variant === next.variant
          ? prev
          : next,
      );
    };

    measure();

    const resizeObserver = heroEl ? new ResizeObserver(measure) : null;
    if (heroEl && resizeObserver) {
      resizeObserver.observe(heroEl);
    }
    if (maskEl && resizeObserver) {
      resizeObserver.observe(maskEl);
    }
    phoneQuery.addEventListener('change', measure);

    return () => {
      resizeObserver?.disconnect();
      phoneQuery.removeEventListener('change', measure);
    };
  }, []);

  const windowRect = surface
    ? {
        x: (surface.width - surface.maskWidth) / 2,
        y: (surface.height - surface.maskHeight) / 2,
        w: surface.maskWidth,
        h: surface.maskHeight,
      }
    : null;

  return (
    <div ref={wrapperRef} data-wordmark-anim={animState} className={styles.wrapper}>
      <Image
        src="/images/brand/arovyannt-wordmark-alabaster.webp"
        alt={brandMetadata.name}
        width={1440}
        height={180}
        unoptimized
        className={styles.baseWordmark}
        decoding="async"
      />
      <div className={styles.contourMask} aria-hidden="true">
        {surface ? (
          <div
            className={styles.virtualSurface}
            style={{ width: `${surface.width}px`, height: `${surface.height}px` }}
          >
            <LivingContoursCanvas
              variant={surface.variant}
              alwaysActive
              windowRect={windowRect}
              maxActiveRipples={2}
              className={styles.canvas}
              onStateChange={setAnimState}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
