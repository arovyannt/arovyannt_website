import type { HTMLAttributes, ReactNode } from 'react';

export type SurfaceTone = 'light' | 'tint' | 'dark';

export interface SurfaceCardProps extends HTMLAttributes<HTMLDivElement> {
  tone?: SurfaceTone;
  children: ReactNode;
}

const TONE_CLASSES: Record<SurfaceTone, string> = {
  light: 'bg-surface-white text-pine border border-border-subtle',
  tint: 'bg-tint text-pine border border-border-subtle',
  dark: 'bg-pine text-alabaster border border-border-gold',
};

export function SurfaceCard({
  tone = 'light',
  className = '',
  children,
  ...props
}: SurfaceCardProps) {
  return (
    <div className={`rounded-md p-6 ${TONE_CLASSES[tone]} ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}
