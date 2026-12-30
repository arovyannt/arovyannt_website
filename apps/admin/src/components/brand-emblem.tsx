import Image from 'next/image';

export interface BrandEmblemProps {
  /** Rendered pixel height (preserves the trimmed source aspect ratio 1904×1645 / ~1.157:1). */
  size?: number;
  /** Accessible alternative text; pass "" when decorative alongside the wordmark. */
  alt?: string;
  priority?: boolean;
  className?: string;
}

/**
 * Reusable static AROVYANNT glowing emblem component.
 * Renders the owner-supplied trimmed `Arovyannt_Glowing_Logo.png` derivative at full opacity
 * with preserved transparency, proportions, and zero rotation, breathing, timers, or extra CSS glow.
 * Structured for direct reuse in future M11 AI assistant entry points.
 */
export function BrandEmblem({
  size = 44,
  alt = 'AROVYANNT emblem',
  priority = false,
  className = '',
}: BrandEmblemProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ height: size }}
    >
      <Image
        src="/images/brand/arovyannt-glowing-logo.webp"
        alt={alt}
        width={296}
        height={256}
        unoptimized
        priority={priority}
        className="block h-full w-auto object-contain opacity-100"
      />
    </span>
  );
}
