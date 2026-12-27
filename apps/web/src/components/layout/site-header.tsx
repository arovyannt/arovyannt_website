'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { brandMetadata } from '@arovyannt/ui';

/**
 * Scroll-gated fixed public header (Milestone 03 final correction).
 *
 * Visibility rule:
 * - Completely hidden at or below 50% of the hero section's ACTUAL rendered height.
 * - Reveals with a subtle opacity + vertical transition strictly above 50%.
 * - Hides again when scrolling back to 50% or below.
 * - Fixed positioning prevents layout shift (CLS = 0) at all scroll depths.
 * - `inert` + `invisible` + `pointer-events-none` prevent invisible hit targets
 *   and unintended keyboard focus while hidden.
 * - Skip-to-content link remains outside the inert header (WCAG 2.4.1).
 */
export function SiteHeader() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const heroEl = document.querySelector('[data-hero-section="true"]') as HTMLElement | null;
    let rafId = 0;

    const evaluateVisibility = () => {
      rafId = 0;
      if (!heroEl) {
        setVisible(false);
        return;
      }
      const rect = heroEl.getBoundingClientRect();
      const heroHeight = rect.height;
      if (heroHeight <= 0) {
        setVisible(false);
        return;
      }
      const heroTopDoc = rect.top + window.scrollY;
      const progress = (window.scrollY - heroTopDoc) / heroHeight;
      setVisible(progress > 0.5);
    };

    const scheduleCheck = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(evaluateVisibility);
    };

    evaluateVisibility();

    window.addEventListener('scroll', scheduleCheck, { passive: true });
    window.addEventListener('resize', scheduleCheck, { passive: true });

    const resizeObserver = heroEl ? new ResizeObserver(scheduleCheck) : null;
    if (heroEl && resizeObserver) {
      resizeObserver.observe(heroEl);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleCheck);
      window.removeEventListener('resize', scheduleCheck);
      resizeObserver?.disconnect();
    };
  }, []);

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-pill focus:bg-pine focus:px-4 focus:py-2 focus:font-sans focus:text-sm focus:font-semibold focus:text-alabaster focus:outline-2 focus:outline-offset-2 focus:outline-mint"
      >
        Skip to main content
      </a>
      <header
        data-header-visible={visible ? 'true' : 'false'}
        aria-hidden={!visible}
        inert={!visible}
        className={`fixed inset-x-0 top-0 z-40 h-14 border-b border-border-subtle bg-alabaster/95 shadow-sm backdrop-blur-sm transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:translate-y-0 motion-reduce:transition-none sm:h-16 ${
          visible
            ? 'visible translate-y-0 opacity-100 pointer-events-auto'
            : 'invisible -translate-y-2 opacity-0 pointer-events-none'
        }`}
      >
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            aria-label={`${brandMetadata.name} home`}
            className="inline-flex items-center gap-2.5 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pine"
          >
            <Image
              src="/images/brand/arovyannt-symbol.webp"
              alt=""
              width={640}
              height={640}
              unoptimized
              className="h-7 w-7 object-contain sm:h-8 sm:w-8"
              decoding="async"
            />
            <Image
              src="/images/brand/arovyannt-wordmark.webp"
              alt={brandMetadata.name}
              width={1440}
              height={180}
              unoptimized
              className="h-3.5 w-auto object-contain sm:h-4"
              decoding="async"
            />
          </Link>

          <nav aria-label="Primary">
            <a
              href="#site-footer"
              className="inline-flex min-h-10 items-center rounded-pill px-3 font-sans text-sm font-semibold text-pine transition-colors hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
            >
              Contact
            </a>
          </nav>
        </div>
      </header>
    </>
  );
}
