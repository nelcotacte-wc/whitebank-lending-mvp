import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/** One placeholder block. Decorative: the region that holds it says "Loading…". */
export function Skeleton({ className }: { readonly className?: string }) {
  return <span aria-hidden="true" className={cn('block animate-pulse rounded-sm bg-secondary motion-reduce:animate-none', className)} />;
}

function LoadingRegion({ children, label, className }: { readonly children: ReactNode; readonly label: string; readonly className?: string }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className={cn('flex flex-col gap-5', className)}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** A stand-in for PageHeader with the same box: a 20 px context line, a 6 px gap, an H1 line of 1.15 and an optional action slot. */
function HeaderStub({ action }: { readonly action?: ReactNode }) {
  return (
    <div data-skeleton="header" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-40" />
          </div>
          <div className="flex h-[1.869rem] items-center sm:h-[2.444rem]">
            <Skeleton className="h-6 w-32 sm:h-8" />
          </div>
        </div>
        {action ?? null}
      </div>
    </div>
  );
}

export interface SkeletonShapeProps {
  /** Placeholder rows or cards; the default fills a first screen. */
  readonly rows?: number;
  readonly label?: string;
}

/** The case list while it loads: a heading stub and rows shaped like case rows (artboard 6.09). */
export function CaseListSkeleton({ rows = 6, label = 'Loading…' }: SkeletonShapeProps) {
  return (
    <LoadingRegion label={label}>
      <HeaderStub action={<Skeleton className="h-11 w-40 rounded-md bg-muted" />} />
      <div data-skeleton="tabs" className="flex gap-6 border-b border-border pb-3">
        <Skeleton className="h-3.5 w-20" />
        <Skeleton className="h-3.5 w-32 bg-muted" />
      </div>
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-secondary px-5 py-[18px] first:border-t-0">
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3.5 w-full max-w-44 flex-1 bg-muted" />
            <Skeleton className="h-3.5 w-28 bg-muted" />
            <Skeleton className="h-6 w-24 rounded-full bg-muted" />
            <Skeleton className="h-3.5 min-w-40 flex-1 bg-muted" />
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}

/** The case page while it loads (artboard 6.10): the case header, the four-tab bar, the progress row, the outcome banner, then the two-area grid (main cards, Next step rail). */
export function CasePageSkeleton({ label = 'Loading…' }: Pick<SkeletonShapeProps, 'label'>) {
  return (
    <LoadingRegion label={label} className="gap-4">
      <div data-skeleton="case-header" className="flex flex-col gap-2">
        <Skeleton className="h-3.5 w-32" />
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-6.5 w-30 rounded-full bg-muted" />
        </div>
        <Skeleton className="h-7.5 w-60 max-w-4/5" />
      </div>
      <div data-skeleton="case-tabs" className="flex gap-6 border-b border-border pb-3">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-3.5 w-16 bg-muted first:bg-secondary" />
        ))}
      </div>
      <div data-skeleton="case-progress" className="flex items-center gap-2">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-2 min-w-0 flex-1 rounded-full bg-muted" />
        ))}
      </div>
      <div data-skeleton="case-banner" className="h-35 rounded-lg border border-border bg-muted" />
      <div data-skeleton="case-grid" className="flex flex-row-reverse flex-wrap gap-5">
        <div className="h-70 flex-[0_1_22.5rem] rounded-lg border border-border bg-card" />
        <div className="flex min-w-0 flex-[1_1_27.5rem] flex-col gap-4">
          <div className="h-32 rounded-lg border border-border bg-card" />
          <div className="h-32 rounded-lg border border-border bg-card" />
        </div>
      </div>
    </LoadingRegion>
  );
}

/** The simulated services page while it loads: the header stub, the section heading and the real two-column grid of cards (artboard 2.01). */
export function ServicesSkeleton({ rows = 5, label = 'Loading…' }: SkeletonShapeProps) {
  return (
    <LoadingRegion label={label} className="gap-6">
      <HeaderStub />
      <div className="flex w-full flex-col gap-4">
        <div className="flex h-[1.5625rem] items-center">
          <Skeleton className="h-4 w-40" />
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: rows }, (_, index) => (
            <div key={index} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3.5 w-full bg-muted" />
              <Skeleton className="h-3.5 w-2/3 bg-muted" />
              <Skeleton className="h-6 w-24 rounded-full bg-muted" />
            </div>
          ))}
        </div>
      </div>
    </LoadingRegion>
  );
}

/** A read-only admin page while it loads (Users and roles, Credit policy): the header stub and `panels` cards of lines. */
export function ReadOnlyPageSkeleton({ rows = 3, label = 'Loading…' }: SkeletonShapeProps) {
  return (
    <LoadingRegion label={label} className="gap-6">
      <HeaderStub action={<Skeleton className="h-7 w-24 rounded-full bg-muted" />} />
      <div className="flex flex-col gap-4">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-3.5 w-full bg-muted" />
            <Skeleton className="h-3.5 w-2/3 bg-muted" />
          </div>
        ))}
      </div>
    </LoadingRegion>
  );
}
