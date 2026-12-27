import { describe, expect, it } from 'vitest';
import { brandColors, brandMetadata, radii, typography } from '@arovyannt/ui';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const rgb = [0, 2, 4].map((idx) => parseInt(clean.slice(idx, idx + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (lin[0] ?? 0) + 0.7152 * (lin[1] ?? 0) + 0.0722 * (lin[2] ?? 0);
}

function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe('@arovyannt/ui tokens & locked brand constants', () => {
  it('preserves locked brand identity and typography', () => {
    expect(brandMetadata.name).toBe('AROVYANNT');
    expect(brandMetadata.legalName).toBe('AROVYANNT Pvt. Ltd.');
    expect(brandMetadata.domain).toBe('https://arovyannt.in');
    expect(brandMetadata.tagline).toBe('Innovating Today. Enriching Tomorrow.');
    expect(brandMetadata.philosophy).toBe('Limitless by Nature');
    expect(typography.publicHeadingFont).toBe('Philosopher');
    expect(typography.bodyAndUiFont).toBe('Manrope');
  });

  it('preserves exact locked palette without unapproved colour derivatives', () => {
    expect(brandColors.pine).toBe('#0B2E1E');
    expect(brandColors.pineHover).toBe('#14452F');
    expect(brandColors.sage).toBe('#4E7A5B');
    expect(brandColors.mint).toBe('#8FE388');
    expect(brandColors.gold).toBe('#C9A961');
    expect(brandColors.alabaster).toBe('#F6F5F0');
    expect(brandColors.tint).toBe('#ECEAE2');
    expect(brandColors.white).toBe('#FFFFFF');
    expect(brandColors.textSecondary).toBe('#3D5247');
    expect(brandColors.textMuted).toBe('#6B7D73');
    expect(radii).toEqual({ sm: '8px', md: '16px', lg: '24px', pill: '9999px' });
  });

  it('confirms Milestone 02 foundation colour combinations satisfy WCAG 2.2 AA (>= 4.5:1)', () => {
    expect(contrastRatio(brandColors.pine, brandColors.alabaster)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(brandColors.pine, brandColors.tint)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(brandColors.textSecondary, brandColors.alabaster)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(brandColors.gold, brandColors.pine)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(brandColors.mint, brandColors.pine)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(brandColors.alabaster, brandColors.pine)).toBeGreaterThanOrEqual(4.5);
    // Decision Q2: Sage on Hero BG (#F6F7EF) & Secondary on Hero BG pass WCAG 2.2 AA
    expect(contrastRatio(brandColors.sage, '#F6F7EF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(brandColors.textSecondary, '#F6F7EF')).toBeGreaterThanOrEqual(4.5);
  });
});
