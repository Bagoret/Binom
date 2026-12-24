export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** Minutes east of UTC at this moment, as this computer has it. */
export const offsetAt = (ms: number): number => -new Date(ms).getTimezoneOffset()

export const dayOf = (ms: number, offset: number): string =>
  new Date(ms + offset * MINUTE).toISOString().slice(0, 10)

/** The last local midnight at or before this moment. */
export const midnightBefore = (ms: number, offset: number): number =>
  Math.floor((ms + offset * MINUTE) / DAY) * DAY - offset * MINUTE

export const addDays = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10)

/** Monday of the week of this day. */
export const weekStart = (day: string): string =>
  addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))

export const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && addDays(value, 0) === value

export const clock = (ms: number, offset: number): string =>
  new Date(ms + offset * MINUTE).toISOString().slice(11, 16)

export function duration(ms: number): string {
  if (ms < MINUTE) return ms > 0 ? 'under 1 min' : '0 min'
  const minutes = Math.round(ms / MINUTE)
  const hours = Math.floor(minutes / 60)
  if (hours === 0) return `${minutes} min`
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`
}
