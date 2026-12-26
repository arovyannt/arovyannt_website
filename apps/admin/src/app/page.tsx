import { StatusBadge, SurfaceCard, brandMetadata } from '@arovyannt/ui';
import { AdminDialogCheck } from '../components/admin-dialog-check';

export default function AdminHomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col justify-center gap-8 px-6 py-16">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge tone="dark-mint">Foundation Shell · Milestone 02</StatusBadge>
          <StatusBadge tone="dark-gold">Admin &amp; CMS · No-Index</StatusBadge>
        </div>
        <h1 className="font-sans text-3xl font-bold tracking-tight text-pine sm:text-4xl">
          {brandMetadata.name} Admin Console
        </h1>
        <p className="font-sans text-base text-text-secondary">
          Independently deployable admin shell using Manrope exclusively. Authentication, director
          governance, CMS workflows, and audit interfaces are scheduled for Milestones 04–05.
        </p>
      </header>

      <SurfaceCard tone="dark" className="flex flex-col gap-2">
        <h2 className="font-sans text-lg font-semibold text-gold">Environment Boundary</h2>
        <p className="font-sans text-sm leading-relaxed text-alabaster">
          Search indexing is blocked via robots.txt and X-Robots-Tag headers. No database, auth
          provider, or customer data is connected in Milestone 02.
        </p>
      </SurfaceCard>

      <SurfaceCard tone="light" className="flex flex-col gap-4">
        <h2 className="font-sans text-lg font-semibold text-pine">Dialog Standard Verification</h2>
        <p className="font-sans text-sm leading-relaxed text-text-secondary">
          Default browser alert, confirm, and prompt dialogs are prohibited by ESLint and workspace
          rules.
        </p>
        <AdminDialogCheck />
      </SurfaceCard>
    </main>
  );
}
