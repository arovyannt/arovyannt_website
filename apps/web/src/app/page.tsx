import { StatusBadge, SurfaceCard, brandMetadata } from '@arovyannt/ui';
import { FoundationDialogCheck } from '../components/foundation-dialog-check';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col justify-center gap-8 px-6 py-16">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge tone="dark-mint">Foundation Shell · Milestone 02</StatusBadge>
          <StatusBadge tone="dark-gold">Public Website</StatusBadge>
        </div>
        <h1 className="font-heading text-4xl font-bold tracking-tight text-pine sm:text-5xl">
          {brandMetadata.name}
        </h1>
        <p className="font-sans text-lg font-medium text-text-secondary">{brandMetadata.tagline}</p>
      </header>

      <SurfaceCard tone="dark" className="flex flex-col gap-3">
        <h2 className="font-heading text-2xl font-bold text-gold">{brandMetadata.philosophy}</h2>
        <p className="font-sans text-base leading-relaxed text-alabaster">
          Architecture foundation is active. The approved Master Hero V4 and subsequent public
          sections are intentionally deferred to Milestone 03 and later approved increments.
        </p>
      </SurfaceCard>

      <SurfaceCard tone="light" className="flex flex-col gap-4">
        <h2 className="font-heading text-2xl font-bold text-pine">Design System Verification</h2>
        <p className="font-sans text-sm leading-relaxed text-text-secondary">
          Public headings render in self-hosted Philosopher. Navigation, body content, and UI
          controls render in self-hosted Manrope. Only WCAG 2.2 AA-compliant approved colour
          combinations are applied during Milestone 02 pending Decision E5 review.
        </p>
        <FoundationDialogCheck />
      </SurfaceCard>
    </main>
  );
}
