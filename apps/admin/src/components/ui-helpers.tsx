import type { ReactNode } from 'react';

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col justify-between gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-end">
      <div className="flex flex-col gap-1">
        {eyebrow ? (
          <p className="font-sans text-xs font-semibold uppercase tracking-[0.16em] text-text-secondary">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="font-sans text-2xl font-bold tracking-tight text-pine sm:text-3xl">
          {title}
        </h1>
        <p className="max-w-2xl font-sans text-sm leading-relaxed text-text-secondary">
          {description}
        </p>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>
      ) : null}
    </header>
  );
}

export function SectionCard({
  title,
  description,
  action,
  children,
  className = '',
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`min-w-0 rounded-md border border-border-subtle bg-surface-white p-5 sm:p-6 ${className}`}
    >
      <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-sans text-base font-semibold text-pine">{title}</h2>
          {description ? (
            <p className="mt-0.5 font-sans text-xs leading-relaxed text-text-secondary">
              {description}
            </p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function NoticeBanner({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'success' | 'error';
  children: ReactNode;
}) {
  const styles =
    tone === 'success'
      ? 'border-sage bg-pine text-alabaster'
      : tone === 'error'
        ? 'border-pine bg-tint text-pine font-medium'
        : 'border-border-gold bg-alabaster text-pine';

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={`rounded-sm border px-4 py-3 font-sans text-sm ${styles}`}
    >
      {children}
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-sm border border-dashed border-border-subtle bg-alabaster px-6 py-8 text-center">
      <p className="font-sans text-sm font-semibold text-pine">{title}</p>
      <p className="mt-1 font-sans text-xs text-text-secondary">{description}</p>
    </div>
  );
}

export function ResponsiveTable({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="w-full overflow-x-auto rounded-sm border border-border-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
    >
      {children}
    </div>
  );
}

export function formatUtcDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}
