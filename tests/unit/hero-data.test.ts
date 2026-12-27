import { describe, expect, it } from 'vitest';
import {
  CONTOUR_SITES,
  HERO_ASSETS,
  HERO_COPY,
  HERO_DESKTOP_PHRASES,
  HERO_PHONE_MEDIA_QUERY,
  splitTextIntoBlurWords,
} from '../../apps/web/src/components/hero/hero-data';

describe('Hero V4 data & helpers', () => {
  it('preserves all 7 frozen reveal phrases mapped to genuine Philosopher weights', () => {
    expect(HERO_DESKTOP_PHRASES).toHaveLength(7);
    expect(HERO_DESKTOP_PHRASES.map((p) => p.srText)).toEqual([
      'Engineering Trust',
      'AI with Purpose',
      'Designed for Scale',
      'Building What Matters',
      'From Vision to Value',
      'Built to Evolve',
      'Human-Centred Technology',
    ]);
    for (const phrase of HERO_DESKTOP_PHRASES) {
      expect([400, 700]).toContain(phrase.weight);
    }
  });

  it('standardises Phone V9 support copy to Built per owner decision Q3 and removes visible desktopHint', () => {
    expect(HERO_COPY.phoneSupport).toBe('Built to Evolve from Vision to Value.');
    expect(HERO_COPY.tagline).toBe('Innovating Today. Enriching Tomorrow.');
    expect('desktopHint' in HERO_COPY).toBe(false);
    expect(HERO_COPY.accessibleHint.length).toBeGreaterThan(10);
  });

  it('uses exact prototype media query and 6 contour sites', () => {
    expect(HERO_PHONE_MEDIA_QUERY).toContain('max-width: 599px');
    expect(HERO_PHONE_MEDIA_QUERY).toContain('orientation: landscape');
    expect(CONTOUR_SITES).toHaveLength(6);
  });

  it('references local public WebP derivatives (no inline Base64)', () => {
    for (const asset of Object.values(HERO_ASSETS)) {
      expect(asset.src.startsWith('/images/')).toBe(true);
      expect(asset.src.endsWith('.webp')).toBe(true);
      expect(asset.width).toBeGreaterThan(0);
      expect(asset.height).toBeGreaterThan(0);
    }
  });

  it('splits text into words and sequential letter indices for blur-in', () => {
    const words = splitTextIntoBlurWords('Engineering trust.');
    expect(words).toHaveLength(2);
    expect(words[0]?.letters).toHaveLength(11);
    expect(words[1]?.letters[0]).toEqual({ char: 't', index: 11 });
    expect(words[1]?.letters[5]).toEqual({ char: '.', index: 16 });
  });
});
