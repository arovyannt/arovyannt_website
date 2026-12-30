import type { ReactNode } from 'react';
import Image from 'next/image';
import { BrandEmblem } from './brand-emblem';

export interface AdminAuthFrameProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

/**
 * Branded split-panel layout for unauthenticated, MFA, recovery, and session-locked flows.
 * Uses Manrope exclusively with the static glowing emblem and original Alabaster wordmark artwork.
 */
export function AdminAuthFrame({ title, subtitle, children }: AdminAuthFrameProps) {
  return (
    <div className="grid min-h-dvh bg-alabaster lg:grid-cols-[minmax(0,26rem)_1fr]">
      <aside className="flex flex-col justify-between gap-10 bg-pine px-8 py-10 text-alabaster lg:px-10 lg:py-12">
        <div className="flex flex-col gap-6">
          <div className="flex items-center gap-3">
            <BrandEmblem size={46} priority alt="AROVYANNT emblem" />
            <Image
              src="/images/brand/arovyannt-wordmark-alabaster.webp"
              alt="AROVYANNT"
              width={200}
              height={25}
              unoptimized
              priority
              className="h-auto w-44 object-contain opacity-100"
            />
          </div>
          <div className="h-px w-16 bg-gold/60" aria-hidden="true" />
          <div className="flex flex-col gap-2">
            <p className="font-sans text-xs font-semibold uppercase tracking-[0.2em] text-gold">
              Protected Governance Console
            </p>
            <p className="font-sans text-sm leading-relaxed text-alabaster/90">
              Invitation-only administration backed by server-enforced MFA, allowlist validation,
              peer quorum governance, and protected append-only audit logging.
            </p>
          </div>
        </div>
        <p className="font-sans text-xs text-alabaster/80">Innovating Today. Enriching Tomorrow.</p>
      </aside>

      <main
        id="main-content"
        className="flex flex-col items-center justify-center px-6 py-12 sm:px-10"
      >
        <div className="ar-admin-enter w-full max-w-md rounded-md border border-border-subtle bg-surface-white p-7 shadow-sm sm:p-8">
          <h1 className="font-sans text-2xl font-bold tracking-tight text-pine">{title}</h1>
          <p className="mt-1.5 font-sans text-sm leading-relaxed text-text-secondary">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}
