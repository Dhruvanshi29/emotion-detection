/** Stands in for a page that is still loading. */
export function PageSkeleton() {
  return <div className="page-skeleton" role="status" aria-label="Loading page"><div className="skeleton skeleton--title" /><div className="skeleton skeleton--copy" /><div className="skeleton-grid"><div className="skeleton skeleton--card" /><div className="skeleton skeleton--card" /></div></div>
}

/** Stands in for part of a page: a list, a chat, a few cards. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid gap-3">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-16" />)}
    </div>
  )
}
