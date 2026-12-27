/**
 * AROVYANNT locked brand & semantic design tokens (Master Handoff v1.2).
 *
 * IMPORTANT (Decision E5 — Pending owner review):
 * Do NOT add unapproved color derivatives without explicit owner approval.
 * In Milestone 02, foundation UI uses ONLY WCAG 2.2 AA-compliant combinations:
 * - On Pine (#0B2E1E): Alabaster (#F6F5F0), White (#FFFFFF), Gold (#C9A961), Mint (#8FE388)
 * - On Alabaster (#F6F5F0) / White (#FFFFFF): Pine (#0B2E1E), Secondary (#3D5247)
 * Avoid Gold (#C9A961) text on light surfaces (2.06:1) and Muted (#6B7D73) for
 * small normal text on Alabaster (4.00:1) pending E5 review.
 */
export const brandColors = {
  pine: '#0B2E1E',
  pineHover: '#14452F',
  sage: '#4E7A5B',
  mint: '#8FE388',
  gold: '#C9A961',
  alabaster: '#F6F5F0',
  tint: '#ECEAE2',
  white: '#FFFFFF',
  textSecondary: '#3D5247',
  textMuted: '#6B7D73',
  borderSubtle: 'rgba(11, 46, 30, 0.12)',
  borderGold: 'rgba(201, 169, 97, 0.45)',
} as const;

export const radii = {
  sm: '8px',
  md: '16px',
  lg: '24px',
  pill: '9999px',
} as const;

export const brandMetadata = {
  name: 'AROVYANNT',
  legalName: 'AROVYANNT Pvt. Ltd.',
  domain: 'https://arovyannt.in',
  tagline: 'Innovating Today. Enriching Tomorrow.',
  philosophy: 'Limitless by Nature',
  phoneDisplay: '+91 70489 63946',
  phoneHref: 'tel:+917048963946',
  email: 'contact@arovyannt.in',
  emailHref: 'mailto:contact@arovyannt.in',
  proposedOfficeAddress: 'Grandthum, Tech Zone IV, Greater Noida, Uttar Pradesh 201318',
} as const;

export const typography = {
  publicHeadingFont: 'Philosopher',
  bodyAndUiFont: 'Manrope',
} as const;
