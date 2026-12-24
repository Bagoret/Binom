import { useState } from 'react'
import type { RangeView } from '../../core/api'
import { addDays, weekStart } from '../../core/time'
import { api, useQuery, useShared } from './api'
import { dayName, longDate, weekText } from './format'

export type Span = 'day' | 'week'

export function useRange(): {
  span: Span; setSpan(span: Span): void; from: string; go(day: string): void; title: string; subtitle: string
  today: string; data: RangeView | null; failed: boolean
} {
  const { state, version } = useShared()
  const [span, setSpan] = useState<Span>('week')
  const [chosen, setChosen] = useState<string | null>(null)
  const day = chosen ?? state.today
  const thisWeek = weekStart(state.today)
  const from = span === 'week' ? weekStart(day) : day
  const to = span === 'week' ? addDays(from, 6) : day
  const { data, failed } = useQuery(() => api.range(from, to), `${from} ${to} ${version}`)
  return {
    span, setSpan, from, go: (next) => setChosen(next >= state.today ? null : next), today: span === 'week' ? thisWeek : state.today,
    title: span === 'week' ? (from === thisWeek ? 'This week' : 'Week') : dayName(day, state.today),
    subtitle: span === 'week' ? weekText(from) : longDate(day),
    data: data?.from === from && data.to === to ? data : null, failed,
  }
}
