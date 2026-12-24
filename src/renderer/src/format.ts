import { addDays } from '../../core/time'
import type { Category, NameSource } from '../../core/types'

const date = (day: string): Date => new Date(`${day}T12:00:00Z`)
const format = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(date(day))

export function dayName(day: string, today: string): string {
  if (day === today) return 'Today'
  if (day === addDays(today, -1)) return 'Yesterday'
  return format(day, { weekday: 'long' })
}
export const longDate = (day: string): string => format(day, { weekday: 'long', day: 'numeric', month: 'long' })
export const plainDate = (day: string): string => format(day, { day: 'numeric', month: 'long', year: 'numeric' })
export const shortDate = (day: string): string => format(day, { weekday: 'short', day: 'numeric', month: 'short' })
export const weekText = (from: string): string =>
  `${format(from, { day: 'numeric', month: 'short' })} to ${format(addDays(from, 6), { day: 'numeric', month: 'short' })}`

export const colour = (category: Category): string => `var(--cat-${category.toLowerCase().replaceAll(' ', '-')})`

export const SOURCES: Record<NameSource, string> = {
  you: 'You set this.', remembered: 'Taken from your earlier correction.',
  ai: 'Suggested by local AI.', rule: 'Worked out from titles and sites.',
}
export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`
