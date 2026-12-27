import { brandMetadata } from '@arovyannt/ui';

export const HERO_PHONE_MEDIA_QUERY =
  '(max-width: 599px), (max-height: 500px) and (pointer: coarse) and (orientation: landscape)';

export const HERO_ASSETS = {
  symbol: {
    src: '/images/brand/arovyannt-symbol.webp',
    width: 640,
    height: 640,
    alt: 'AROVYANNT emblem',
  },
  wordmark: {
    src: '/images/brand/arovyannt-wordmark.webp',
    width: 1440,
    height: 180,
    alt: 'AROVYANNT',
  },
  trio: {
    src: '/images/hero/directors-trio.webp',
    width: 1920,
    height: 1080,
    alt: 'Three AROVYANNT directors',
  },
} as const;

export const HERO_COPY = {
  tagline: brandMetadata.tagline,
  accessibleHint:
    'Interactive reveal: move pointer over the hero, touch, or use the explore toggle to view the three directors and engineering pillars.',
  returnRestLabel: 'Return to resting state',
  accessibleRevealLabel: 'Explore directors view',
  phoneHeadlineLead: 'Engineering trust.',
  phoneHeadlineSub: 'Building what matters.',
  // Decision Q3: standardised from prototype "Build" to "Built" across experiences.
  phoneSupport: 'Built to Evolve from Vision to Value.',
  phoneCtaLabel: 'Explore our Capabilities',
} as const;

export interface HeroPhrase {
  id: 'p1' | 'p2' | 'p3' | 'p4' | 'p5' | 'p6' | 'p7';
  lines: readonly string[];
  srText: string;
  tone: 'light' | 'gold' | 'mint';
  weight: 400 | 700;
  italic: boolean;
}

/**
 * Exact reveal phrases from frozen Master Hero V4.
 * Mapped cleanly to genuine Philosopher font weights (400 / 700) and italic (400 italic).
 */
export const HERO_DESKTOP_PHRASES: readonly HeroPhrase[] = [
  {
    id: 'p1',
    lines: ['Engineering Trust'],
    srText: 'Engineering Trust',
    tone: 'light',
    weight: 700,
    italic: false,
  },
  {
    id: 'p2',
    lines: ['AI with Purpose'],
    srText: 'AI with Purpose',
    tone: 'gold',
    weight: 400,
    italic: true,
  },
  {
    id: 'p3',
    lines: ['Designed for Scale'],
    srText: 'Designed for Scale',
    tone: 'mint',
    weight: 400,
    italic: false,
  },
  {
    id: 'p4',
    lines: ['Building What', 'Matters'],
    srText: 'Building What Matters',
    tone: 'light',
    weight: 700,
    italic: false,
  },
  {
    id: 'p5',
    lines: ['From Vision', 'to Value'],
    srText: 'From Vision to Value',
    tone: 'gold',
    weight: 400,
    italic: true,
  },
  {
    id: 'p6',
    lines: ['Built to Evolve'],
    srText: 'Built to Evolve',
    tone: 'mint',
    weight: 400,
    italic: true,
  },
  {
    id: 'p7',
    lines: ['Human-Centred', 'Technology'],
    srText: 'Human-Centred Technology',
    tone: 'light',
    weight: 700,
    italic: false,
  },
];

/**
 * Exact 6 contour emitter sites from Master Hero V4 / Phone V9 Living Contours.
 */
export const CONTOUR_SITES: ReadonlyArray<readonly [number, number]> = [
  [-0.04, 0.16],
  [1.04, 0.31],
  [-0.02, 0.7],
  [1.02, 0.86],
  [0.48, -0.12],
  [0.53, 1.12],
];

export interface BlurWord {
  word: string;
  letters: ReadonlyArray<{ char: string; index: number }>;
}

/**
 * Splits heading text into words and grapheme-safe code-point letter indices
 * for the Phone V9 letter-blur entrance animation.
 */
export function splitTextIntoBlurWords(text: string): BlurWord[] {
  let index = 0;
  return text.split(' ').map((word) => {
    const letters = Array.from(word).map((char) => ({ char, index: index++ }));
    return { word, letters };
  });
}
