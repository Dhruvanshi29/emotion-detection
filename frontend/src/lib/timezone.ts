export const myTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/** Every zone the browser knows, always including the one already in use. */
export function timeZones(current: string): string[] {
  return [...new Set([current, myTimeZone, 'UTC', ...Intl.supportedValuesOf('timeZone')].filter(Boolean))].sort()
}

/** Minutes a zone is ahead of UTC at a given moment. */
function offset(zone: string, at: Date): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    }).formatToParts(at).map((part) => [part.type, Number(part.value)]),
  )
  const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
  return Math.round((local - at.getTime()) / 60_000)
}

const WEEK = 7 * 1440

/**
 * Move a minute of the week (Monday 00:00 is 0) from one zone to another.
 * Uses today's clocks, so it is right for this week.
 */
export function convertWeekMinute(minute: number, from: string, to: string, at = new Date()): number {
  return (((minute + offset(to, at) - offset(from, at)) % WEEK) + WEEK) % WEEK
}

/** True when the browser understands this zone name. */
export function isTimeZone(zone: string | null): zone is string {
  try {
    return !!zone && !!new Intl.DateTimeFormat('en-US', { timeZone: zone })
  } catch {
    return false
  }
}

/** The date and time on a zone's clock now, as 2027-01-31T09:30. */
export function nowIn(zone: string): string {
  return new Date().toLocaleString('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' }).replace(' ', 'T')
}
