import { isWorthKeeping, PAUSE, startsNew } from '../core/pieces'
import { toSample } from '../core/privacy'
import type { Recording } from '../core/sop-doc'
import type { TaskEvent } from '../core/steps'
import { MINUTE, SECOND } from '../core/time'
import type { Sample } from '../core/types'
import { StepLog, type StepLogDeps } from './step-log'

export interface FollowerDeps extends StepLogDeps {
  changed(): void
}

/** Follows normal work step by step and cuts it into tasks. It uses the same steps and rules as a recorded task. */
export class Follower {
  /** why it is not looking although it should */
  problem: string | null = null
  isLooking = false
  private wants = false
  private retryAt = 0
  private piece: { log: StepLog; end: Recording['end'] } | null = null
  private work: Promise<void> = Promise.resolve()

  constructor(private readonly deps: FollowerDeps) {}

  /** steps of the task at hand */
  get steps(): number {
    return this.piece?.log.steps.length ?? 0
  }

  /** May be called at any time with the same answer. Resolves when the watcher runs, or has let go. */
  follow(on: boolean): Promise<void> {
    if (on !== this.wants && !(on && this.deps.now() < this.retryAt)) {
      this.wants = on
      this.work = this.work.then(() => (on ? this.begin() : this.finish()))
    }
    return this.work
  }

  private async begin(): Promise<void> {
    if (!this.wants || this.isLooking) return
    try {
      await this.deps.watcher.start((event, number) => this.take(event, number), (reason) => this.failed(reason))
      this.isLooking = true
      this.problem = null
    } catch (error) {
      this.failed(error instanceof Error ? error.message : 'The helper did not start.')
    }
    this.deps.changed()
  }

  private async finish(): Promise<void> {
    if (this.wants) return
    await this.close()
    if (this.isLooking) await this.deps.watcher.stop()
    this.isLooking = false
    this.deps.changed()
  }

  private failed(reason: string): void {
    this.problem = reason
    this.isLooking = false
    this.wants = false
    this.retryAt = this.deps.now() + 10 * SECOND
    void this.close()
  }

  private take(event: TaskEvent, number: number): void {
    if (!this.wants) return
    const now = this.deps.now()
    const { appId, site, hidden } = toSample(event.window, this.deps.exclusions())
    if (this.piece && startsNew(this.piece.log.steps, { at: now, appId, site, hidden })) void this.close()
    this.piece ??= { log: new StepLog(this.deps.recordings.create('', now, true), this.deps), end: null }
    if (this.piece.log.take(event, number)) this.deps.changed()
  }

  /** Called at each reading of the daily log, with the window in front. */
  tick(front: Sample | null): void {
    const last = this.piece?.log.steps.at(-1)
    if (!this.piece || !last) return
    const gap = this.deps.now() - last.at
    if (gap >= PAUSE) void this.close()
    // What came up after the last step is its result.
    else if (front && !front.hidden && front.title && front.appId === last.appId && gap <= MINUTE) this.piece.end = { app: front.app, site: front.site, title: front.title }
  }

  private async close(): Promise<void> {
    const { piece } = this
    if (!piece) return
    this.piece = null
    await piece.log.settle()
    const { recordings } = this.deps
    const { id, steps } = piece.log
    if (!isWorthKeeping(steps)) recordings.remove(id)
    else recordings.change(id, (one) => { one.state = 'seen'; one.ended = Math.max(one.started, steps.at(-1)!.at); one.end = piece.end })
    this.deps.changed()
  }
}
