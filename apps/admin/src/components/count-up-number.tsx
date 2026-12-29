'use client';

import { useEffect, useState } from 'react';

export interface CountUpNumberProps {
  value: number;
  label: string;
  className?: string;
  durationMs?: number;
}

/**
 * Purposeful restrained admin metric counter:
 * - Animates once on mount/value change (default 450ms ease-out).
 * - Exposes the final numeric value directly to screen readers (`sr-only`).
 * - Visual animated digits are `aria-hidden="true"`.
 * - Respects `prefers-reduced-motion: reduce` by displaying final value immediately.
 */
export function CountUpNumber({
  value,
  label,
  className = '',
  durationMs = 450,
}: CountUpNumberProps) {
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || value === 0) return;

    let rafId = 0;
    const start = performance.now();
    const startVal = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayValue(Math.round(startVal + (value - startVal) * eased));
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return (
    <span className={`tabular-nums ${className}`}>
      <span className="sr-only">
        {value} {label}
      </span>
      <span aria-hidden="true">{displayValue.toLocaleString('en-IN')}</span>
    </span>
  );
}
