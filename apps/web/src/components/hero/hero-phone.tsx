'use client';

import Image from 'next/image';
import type { CSSProperties } from 'react';
import { HERO_ASSETS, HERO_COPY, splitTextIntoBlurWords } from './hero-data';
import { LivingContoursCanvas } from './living-contours-canvas';
import styles from './hero.module.css';

interface BlurTextProps {
  text: string;
  startMs: number;
  className?: string;
}

function BlurLetters({ text, startMs, className = '' }: BlurTextProps) {
  const words = splitTextIntoBlurWords(text);
  return (
    <span className={className} style={{ '--start': `${startMs}ms` } as CSSProperties}>
      {words.map((item, wordIdx) => (
        <span key={`${item.word}-${wordIdx}`}>
          {wordIdx > 0 ? ' ' : null}
          <span className={styles.blurWord} aria-hidden="true">
            {item.letters.map((letter) => (
              <span
                key={letter.index}
                className={styles.blurLetter}
                style={{ '--i': letter.index } as CSSProperties}
              >
                {letter.char}
              </span>
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * Phone Hero V9 — Living Contours (recreated cleanly in React/TS).
 * Preserves approved composition, animations, and timing.
 *
 * Accessibility notes:
 * - Decision Q2: Uses approved Sage (#4E7A5B, 4.57:1 on #F6F7EF) instead of
 *   Gold (#C9A961, 2.09:1) for "Engineering trust." with zero new colour derivatives.
 * - Decision Q3: Uses standardised "Built to Evolve from Vision to Value." copy.
 * - Heading-level `aria-label` preserves clean screen-reader output (no aria-label on bare spans).
 */
export function HeroPhone() {
  return (
    <div className={styles.phoneHero} role="region" aria-label="AROVYANNT introduction">
      <LivingContoursCanvas
        variant="phone"
        protectSelector="[data-contour-protect='phone']"
        className={styles.phoneWavefield}
      />

      <div className={styles.phoneContent}>
        <Image
          src={HERO_ASSETS.symbol.src}
          alt={HERO_ASSETS.symbol.alt}
          width={HERO_ASSETS.symbol.width}
          height={HERO_ASSETS.symbol.height}
          unoptimized
          data-contour-protect="phone"
          className={styles.phoneLogo}
          preload
          fetchPriority="high"
          decoding="async"
        />

        <h1
          data-contour-protect="phone"
          aria-label="AROVYANNT"
          className={`${styles.phoneName} ${styles.phoneHalo}`}
        >
          <BlurLetters text="AROVYANNT" startMs={250} className={styles.phoneNameLetters} />
        </h1>

        <p data-contour-protect="phone" className={`${styles.phoneTag} ${styles.phoneHalo}`}>
          {HERO_COPY.tagline}
        </p>

        <div className={styles.phoneDivider} aria-hidden="true" />

        <h2
          data-contour-protect="phone"
          aria-label={`${HERO_COPY.phoneHeadlineLead} ${HERO_COPY.phoneHeadlineSub}`}
          className={`${styles.phoneStatement} ${styles.phoneHalo}`}
        >
          <BlurLetters
            text={HERO_COPY.phoneHeadlineLead}
            startMs={1200}
            className={styles.phoneAccentSage}
          />
          <br />
          <BlurLetters
            text={HERO_COPY.phoneHeadlineSub}
            startMs={1500}
            className={styles.phoneAccentPine}
          />
        </h2>

        <p data-contour-protect="phone" className={`${styles.phoneSupport} ${styles.phoneHalo}`}>
          {HERO_COPY.phoneSupport}
        </p>

        {/* Routes cleanly to site footer contact anchor until M06 Capabilities section ships. */}
        <a href="#site-footer" data-contour-protect="phone" className={styles.phoneCta}>
          <span>{HERO_COPY.phoneCtaLabel}</span>
          <span aria-hidden="true">→</span>
        </a>
      </div>
    </div>
  );
}
