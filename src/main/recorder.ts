import { toSample, type Exclusions } from '../core/privacy'
import type { BrowserState } from '../core/api'
import { HOUR, MINUTE, SECOND } from '../core/time'
import { TICK, Tracker } from '../core/tracker'
import type { Sample } from '../core/types'
import type { Probe, Reading } from './probe'
import type { Store } from './store'

export const IDLE_LIMIT = 3 * MINUTE
/** Dialogs and web apps show no page. So a browser counts as not visible only after some readings. */
const MISSES = 3

export type Status = 'off' | 'on' | 'paused'
export type Away = 'idle' | 'locked' | 'asleep' | null

export interface RecorderDeps {
  store: Store
  probe: Probe
  now(): number
  offset(now: number): number
  idleSeconds(): number
  exclusions(): Exclusions
  /** something that a person can see has changed */
  changed(): void
  /** windows of the system that are no work, such as the login window */
  ignored?: string[]
}

export class Recorder {
  status: Status = 'off'
  pausedUntil: number | null = null
  away: Away = null
  current: Sample | null = null
  titles: boolean | null = null
  /** those that were in front since the start */
  browsers: BrowserState[] = []
  /** true if the last readings did not work */
  failing = false

  private readonly tracker: Tracker
  private readonly known = new Set<string>()
  private readonly misses = new Map<string, number>()
  private failures = 0
  private timer: NodeJS.Timeout | null = null
  private round = 0

  constructor(private readonly deps: RecorderDeps) {
    this.tracker = new Tracker(deps.store)
    this.status = deps.store.setting('status') === 'on' ? 'on' : 'off'
    const until = deps.store.setting('pausedUntil')
    if (typeof until === 'number') [this.status, this.pausedUntil] = ['paused', until]
  }

  run(): void {
    const again = async (): Promise<void> => {
      await this.tick().catch(() => this.failed())
      if (this.timer) this.timer = setTimeout(() => void again(), TICK)
    }
    this.timer = setTimeout(() => void again(), 0)
  }

  close(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.round++
    this.deps.probe.close()
  }

  start(): void {
    this.set('on', null)
  }

  stop(): void {
    this.set('off', null)
  }

  pauseForAnHour(): void {
    this.set('paused', this.deps.now() + HOUR)
  }

  /** May show a question of macOS. */
  async askBrowser(appId: string): Promise<void> {
    if (!this.browsers.some((one) => one.appId === appId)) return
    this.note(appId, { access: await this.deps.probe.askBrowser(appId) })
    this.deps.changed()
  }

  /** A reading tells it only for the browser in front. */
  async recheckBrowsers(): Promise<void> {
    for (const { appId, access } of this.browsers) {
      if (access !== 'unsupported') this.note(appId, { access: await this.deps.probe.checkBrowser(appId) })
    }
  }

  private note(appId: string, news: Partial<BrowserState>): void {
    this.browsers = this.browsers.map((one) => (one.appId === appId ? { ...one, ...news } : one))
  }

  private noteBrowser({ window, automation, titles }: Reading): void {
    const { appId, app } = window!
    const old = this.browsers.find((one) => one.appId === appId)
    if (!old) this.browsers = [...this.browsers, { appId, name: app, access: 'open', visible: null }]
    const misses = window!.privateWindow === null && titles ? (this.misses.get(appId) ?? 0) + 1 : 0
    this.misses.set(appId, misses)
    const visible = window!.privateWindow !== null || (misses >= MISSES && !old?.visible ? false : old?.visible ?? null)
    this.note(appId, { access: automation ?? 'unsupported', visible })
  }

  setAway(away: Away): void {
    this.away = away
    this.forgetCurrent()
    this.deps.changed()
  }

  /** Stored rows were removed or changed, so the open one must not be used any more. */
  restart(): void {
    this.forgetCurrent()
    this.known.clear()
  }

  async tick(): Promise<void> {
    const { store, probe, now, offset, idleSeconds, exclusions, changed } = this.deps
    if (this.status === 'paused' && this.pausedUntil !== null && now() >= this.pausedUntil) this.start()
    if (this.status !== 'on' || this.away === 'locked' || this.away === 'asleep') return

    const idle = idleSeconds() * SECOND
    if (idle >= IDLE_LIMIT) {
      if (this.away !== 'idle') {
        this.tracker.idle(now() - idle)
        this.setAway('idle')
      }
      return
    }
    this.away = null

    const round = this.round
    const reading = await probe.read()
    if (round !== this.round) return // stopped, locked or deleted in the meantime
    this.failures = 0
    this.failing = false
    if (this.titles !== reading.titles) {
      // Another permission, so what was seen before says nothing now.
      this.browsers = this.browsers.map((one) => ({ ...one, visible: null }))
      this.misses.clear()
    }
    this.titles = reading.titles
    const { window } = reading
    if (!window || this.deps.ignored?.includes(window.appId)) {
      this.tracker.stop()
      this.current = null
    } else {
      if (window.browser) this.noteBrowser(reading)
      const sample = toSample(window, exclusions())
      if (!sample.hidden && sample.appId && !this.known.has(sample.appId)) {
        store.noteApp(sample.appId, sample.app, window.path)
        this.known.add(sample.appId)
      }
      const at = now()
      this.tracker.tick(at, offset(at), sample)
      this.current = sample
    }
    changed()
  }

  private failed(): void {
    this.tracker.stop()
    this.current = null
    this.failing = ++this.failures >= 3
    this.deps.changed()
  }

  private set(status: Status, pausedUntil: number | null): void {
    this.status = status
    this.pausedUntil = pausedUntil
    this.deps.store.setSetting('status', status)
    this.deps.store.setSetting('pausedUntil', pausedUntil)
    this.forgetCurrent()
    this.deps.changed()
  }

  private forgetCurrent(): void {
    this.round++
    this.tracker.stop()
    this.current = null
  }
}
