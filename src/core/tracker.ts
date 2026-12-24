import { dayOf, midnightBefore, SECOND } from './time'
import type { Sample } from './types'

export const TICK = 2 * SECOND
/** Longer than this between two ticks: the computer slept, or the app hung. */
export const MAX_GAP = 10 * SECOND

export interface SessionSink {
  open(sample: Sample, start: number, end: number, offset: number, day: string): number
  extend(id: number, end: number): void
  /** Nothing was done after this moment: remove what was stored for the time since then. */
  trim(at: number): void
}

const isSame = (a: Sample, b: Sample): boolean =>
  a.hidden === b.hidden && a.appId === b.appId && a.app === b.app && a.title === b.title &&
  a.address === b.address

/** Joins ticks into sessions. Everything is stored at each tick, so a crash loses one tick. */
export class Tracker {
  private current: { id: number; sample: Sample; end: number; offset: number } | null = null

  constructor(private readonly sink: SessionSink) {}

  tick(now: number, offset: number, sample: Sample): void {
    const last = this.current
    const isNear = last !== null && now >= last.end && now - last.end <= MAX_GAP
    if (last && isNear && last.offset === offset) {
      const midnight = midnightBefore(now, offset)
      if (midnight > last.end) {
        this.sink.extend(last.id, midnight)
        this.open(sample, midnight, now, offset)
        return
      }
      this.sink.extend(last.id, now)
      last.end = now
      if (isSame(last.sample, sample)) return
    }
    this.open(sample, now, now, offset)
  }

  /** The last input was at `lastInput`, so the time since then does not count. */
  idle(lastInput: number): void {
    if (!this.current) return
    this.sink.trim(lastInput)
    this.current = null
  }

  stop(): void {
    this.current = null
  }

  private open(sample: Sample, start: number, end: number, offset: number): void {
    const id = this.sink.open(sample, start, end, offset, dayOf(start, offset))
    this.current = { id, sample, end, offset }
  }
}
