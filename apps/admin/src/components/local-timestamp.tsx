'use client';

import { useSyncExternalStore } from 'react';
import { formatLocalTimestamp, formatUtcTimestamp } from '../lib/format';

const emptySubscribe = () => () => {};

/**
 * Hydration-safe timestamp component using React's `useSyncExternalStore`.
 * Renders deterministic UTC on SSR and initial hydration (matching every browser ICU identically),
 * then displays the viewer's local timezone with timezone abbreviation post-hydration.
 * Preserves the exact UTC value on `title` for forensic reference.
 */
export function LocalTimestamp({
  value,
  className = '',
}: {
  value: string | Date | null | undefined;
  className?: string;
}) {
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const utc = formatUtcTimestamp(value);
  if (utc === '—') {
    return <span className={className}>—</span>;
  }

  return (
    <time
      dateTime={
        typeof value === 'string' ? value : value instanceof Date ? value.toISOString() : undefined
      }
      title={utc}
      className={className}
    >
      {isClient ? formatLocalTimestamp(value) : utc}
    </time>
  );
}
