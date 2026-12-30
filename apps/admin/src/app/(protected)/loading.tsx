export default function AdminLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex min-h-[60dvh] w-full flex-col gap-6 bg-alabaster px-4 py-6 sm:px-6 lg:px-8"
    >
      <span className="sr-only">Loading admin console…</span>

      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        {/* Heading skeleton */}
        <div className="flex flex-col gap-2 border-b border-border-subtle pb-4">
          <div className="h-3 w-28 rounded-sm bg-tint motion-safe:animate-pulse" />
          <div className="h-7 w-64 rounded-sm bg-tint motion-safe:animate-pulse" />
          <div className="h-4 w-96 max-w-full rounded-sm bg-tint/80 motion-safe:animate-pulse" />
        </div>

        {/* Summary cards skeleton */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="flex flex-col gap-3 rounded-sm border border-border-subtle bg-surface-white p-5"
            >
              <div className="h-3 w-24 rounded-sm bg-tint motion-safe:animate-pulse" />
              <div className="h-8 w-16 rounded-sm bg-pine/10 motion-safe:animate-pulse" />
              <div className="h-3 w-32 rounded-sm bg-tint/80 motion-safe:animate-pulse" />
            </div>
          ))}
        </div>

        {/* Primary panel skeleton */}
        <div className="flex flex-col gap-4 rounded-sm border border-border-subtle bg-surface-white p-6">
          <div className="flex items-center justify-between gap-4 border-b border-border-subtle pb-3">
            <div className="h-5 w-44 rounded-sm bg-tint motion-safe:animate-pulse" />
            <div className="h-8 w-28 rounded-sm bg-tint/80 motion-safe:animate-pulse" />
          </div>
          <div className="flex flex-col gap-3">
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-10 w-full rounded-sm bg-alabaster motion-safe:animate-pulse"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
