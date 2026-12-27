import type { ReactNode } from 'react';

export type BadgeTone = 'pine' | 'dark-gold' | 'dark-mint' | 'light-neutral';

export interface StatusBadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  // Alabaster on Pine => 13.51:1
  pine: 'bg-pine text-alabaster border border-pine',
  // Gold (#C9A961) on Pine (#0B2E1E) => 6.55:1 (compliant; never Gold on light!)
  'dark-gold': 'bg-pine text-gold border border-border-gold',
  // Mint (#8FE388) on Pine (#0B2E1E) => 9.49:1
  'dark-mint': 'bg-pine text-mint border border-border-gold',
  // Pine (#0B2E1E) on Tint (#ECEAE2) => >12:1
  'light-neutral': 'bg-tint text-pine border border-border-subtle',
};

export function StatusBadge({ tone = 'pine', children, className = '' }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-pill px-3 py-1 font-sans text-xs font-semibold tracking-wide ${TONE_CLASSES[tone]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}
