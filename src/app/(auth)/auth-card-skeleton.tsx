export function AuthCardSkeleton() {
  return (
    <div className="card flex w-[400px] max-w-[calc(100vw-32px)] flex-col gap-3 px-10 py-8" aria-busy="true" aria-label="Loading">
      <div className="mx-auto h-6 w-40 animate-pulse rounded-full bg-[var(--fill-3)]" />
      <div className="mx-auto mb-4 h-4 w-56 animate-pulse rounded-full bg-[var(--fill-2)]" />
      <div className="h-10 animate-pulse rounded-full bg-[var(--fill-2)]" />
      <div className="h-10 animate-pulse rounded-full bg-[var(--fill-2)]" />
      <div className="h-10 animate-pulse rounded-full bg-[var(--fill-4)]" />
    </div>
  );
}
