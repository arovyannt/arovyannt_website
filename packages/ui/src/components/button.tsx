import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline-dark' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  // Alabaster (#F6F5F0) on Pine (#0B2E1E) => 13.51:1 contrast (WCAG AA/AAA pass)
  primary:
    'bg-pine text-alabaster hover:bg-pine-hover border border-pine focus-visible:outline-pine',
  // Pine (#0B2E1E) on Tint (#ECEAE2) => >12:1 contrast
  secondary:
    'bg-tint text-pine hover:bg-surface-white border border-border-subtle focus-visible:outline-pine',
  // For dark Pine surfaces: Mint (#8FE388) on Pine (#0B2E1E) => 9.49:1; hover fills with Mint + Pine text
  'outline-dark':
    'bg-transparent text-alabaster border border-border-gold hover:bg-pine-hover focus-visible:outline-mint',
  // Transparent on light surfaces with Pine text
  ghost:
    'bg-transparent text-pine border border-transparent hover:bg-tint focus-visible:outline-pine',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-10 px-4 py-2 text-sm',
  md: 'min-h-11 px-5 py-2.5 text-sm',
  lg: 'min-h-12 px-6 py-3 text-base',
};

export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  className = '',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-pill font-sans font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}
