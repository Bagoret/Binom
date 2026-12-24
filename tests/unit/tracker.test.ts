import { beforeEach, describe, expect, it } from 'vitest'
import { HIDDEN } from '../../src/core/privacy'
import { dayOf, SECOND } from '../../src/core/time'
import { Tracker, type SessionSink } from '../../src/core/tracker'
import type { Sample } from '../../src/core/types'

const sample = (app: string, title: string | null = null): Sample =>
  ({ app, appId: app, title, address: null, site: null, hidden: false })
const T = Date.parse('2026-03-02T09:00:00Z')

interface Row { app: string; start: number; end: number; day: string }
class Rows implements SessionSink {
  rows: Row[] = []
  open(one: Sample, start: number, end: number, _offset: number, day: string): number {
    return this.rows.push({ app: one.app, start, end, day }) - 1
  }
  extend(id: number, end: number): void { this.rows[id]!.end = end }
  trim(at: number): void {
    this.rows = this.rows.filter((row) => row.start < at)
    for (const row of this.rows) row.end = Math.min(row.end, at)
  }
}

let sink: Rows
let tracker: Tracker
beforeEach(() => { sink = new Rows(); tracker = new Tracker(sink) })
const run = (from: number, seconds: number, one: Sample, offset = 0): void => {
  for (let s = 0; s <= seconds; s += 2) tracker.tick(from + s * SECOND, offset, one)
}
const spans = (): [string, number, number][] =>
  sink.rows.map((row) => [row.app, (row.start - T) / SECOND, (row.end - T) / SECOND])

describe('Tracker', () => {
  it('joins the same window into one session', () => {
    run(T, 20, sample('A'))
    expect(spans()).toEqual([['A', 0, 20]])
  })
  it('starts a new one when the app or the title changes, without a hole', () => {
    run(T, 10, sample('A'))
    run(T + 12 * SECOND, 4, sample('A', 'other'))
    run(T + 18 * SECOND, 4, sample('B'))
    expect(spans()).toEqual([['A', 0, 12], ['A', 12, 18], ['B', 18, 22]])
  })
  it('does not count the time of a sleep', () => {
    run(T, 10, sample('A'))
    run(T + 3600 * SECOND, 4, sample('A'))
    expect(spans()).toEqual([['A', 0, 10], ['A', 3600, 3604]])
  })
  it('ends at the last input when nobody is there, also if titles kept changing', () => {
    run(T, 60, sample('A'))
    run(T + 62 * SECOND, 178, sample('A', 'blinking title'))
    tracker.idle(T + 60 * SECOND)
    tracker.idle(T + 60 * SECOND)
    run(T + 500 * SECOND, 2, sample('A'))
    expect(spans()).toEqual([['A', 0, 60], ['A', 500, 502]])
  })
  it('starts again after a stop', () => {
    run(T, 4, sample('A'))
    tracker.stop()
    run(T + 6 * SECOND, 4, sample('A'))
    expect(spans()).toEqual([['A', 0, 4], ['A', 6, 10]])
  })
  it('splits at the local midnight', () => {
    const midnight = Date.parse('2026-03-02T23:00:00Z') // in Berlin
    run(midnight - 5 * SECOND, 10, sample('A'), 60)
    expect(sink.rows.map(({ day, start, end }) => [day, start - midnight, end - midnight])).toEqual([
      ['2026-03-02', -5000, 0], ['2026-03-03', 0, 5000],
    ])
  })
  it('starts a new session in another time zone, and each keeps its own day', () => {
    const late = Date.parse('2026-03-02T23:30:00Z')
    run(late, 4, sample('A'), 0)
    run(late + 6 * SECOND, 4, sample('A'), 60)
    expect(sink.rows.map(({ day }) => day)).toEqual(['2026-03-02', '2026-03-03'])
  })
  it('survives a clock that is set back', () => {
    run(T, 10, sample('A'))
    run(T - 600 * SECOND, 4, sample('A'))
    expect(sink.rows.every(({ start, end }) => end >= start)).toBe(true)
  })
  it('keeps hidden time apart', () => {
    run(T, 4, sample('A'))
    run(T + 6 * SECOND, 4, HIDDEN)
    expect(spans().map(([app]) => app)).toEqual(['A', 'Hidden'])
  })
  it('names the day in the time zone of the session', () => {
    expect(dayOf(Date.parse('2026-03-02T23:30:00Z'), 60)).toBe('2026-03-03')
    expect(dayOf(Date.parse('2026-03-02T01:30:00Z'), -300)).toBe('2026-03-01')
  })
})
