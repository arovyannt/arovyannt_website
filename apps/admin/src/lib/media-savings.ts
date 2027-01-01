/**
 * Pure helpers for per-asset and aggregate image optimization savings display (`M05 Batch C`).
 * - Returns `null` for PDFs (zero compression claimed), missing legacy metadata,
 *   zero/non-positive denominators, or cases where optimized size is not strictly smaller.
 * - Never displays `100.0%` while optimized bytes remain: values `>= 99.95%` render as `>99.9%`.
 * - Distinct from physical storage savings achieved by SHA-256 deduplication.
 */

export interface MediaSavingsSummary {
  originalBytes: number;
  storedBytes: number;
  originalLabel: string;
  storedLabel: string;
  percentSaved: number;
  percentSavedLabel: string;
}

export interface OptimizationPercentDisplay {
  percent: number;
  label: string;
}

export function formatMediaBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1_048_576).toFixed(2)} MB`;
}

/**
 * Shared weighted optimization percentage formatter for both per-asset badges and
 * future Batch E aggregate R2 metrics: `(1 - optimizedBytes / originalBytes) * 100`.
 */
export function formatOptimizationPercent(
  originalBytes: number,
  optimizedBytes: number,
): OptimizationPercentDisplay | null {
  if (
    typeof originalBytes !== 'number' ||
    typeof optimizedBytes !== 'number' ||
    !Number.isFinite(originalBytes) ||
    !Number.isFinite(optimizedBytes) ||
    originalBytes <= 0 ||
    optimizedBytes <= 0 ||
    optimizedBytes >= originalBytes
  ) {
    return null;
  }

  const rawPct = (1 - optimizedBytes / originalBytes) * 100;
  if (rawPct < 0.1) return null;

  // Never imply complete elimination (100.0%) while stored bytes remain > 0.
  if (rawPct >= 99.95) {
    return { percent: 99.9, label: '>99.9%' };
  }

  const rounded = Math.round(rawPct * 10) / 10;
  return { percent: rounded, label: `${rounded.toFixed(1)}%` };
}

export function computeOptimizationSavings(asset: {
  mediaKind: 'image' | 'pdf';
  byteSize: number;
  originalByteSize?: number | null;
}): MediaSavingsSummary | null {
  if (asset.mediaKind !== 'image') return null;
  const orig = asset.originalByteSize;
  if (typeof orig !== 'number' || !Number.isFinite(orig) || orig <= 0) return null;

  const formatted = formatOptimizationPercent(orig, asset.byteSize);
  if (!formatted) return null;

  return {
    originalBytes: orig,
    storedBytes: asset.byteSize,
    originalLabel: formatMediaBytes(orig),
    storedLabel: formatMediaBytes(asset.byteSize),
    percentSaved: formatted.percent,
    percentSavedLabel: `${formatted.label} saved`,
  };
}
