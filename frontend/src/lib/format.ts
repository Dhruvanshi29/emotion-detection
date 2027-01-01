/** One date and one price style for the whole app, on the viewer's own locale. */

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** A price or price range with the currency symbol, e.g. $180 or £90–£120. */
export function formatPriceRange(min: number | null, max: number | null, currency: string): string {
  if (min == null && max == null) return '—'
  const lo = min ?? max!
  const hi = max ?? min!
  const money = (n: number) => new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n)
  return lo === hi ? money(lo) : `${money(lo)}–${money(hi)}`
}
