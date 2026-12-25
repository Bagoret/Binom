import type { TaskState } from '../core/api'
import type { Recording } from '../core/sop-doc'
import { StepLog, type StepLogDeps } from './step-log'

export interface TaskRecorderDeps extends StepLogDeps {
  /** the window in front, after all privacy rules */
  front(): Promise<Recording['end']>
  changed(): void
}

/** Records one task, step by step, until the user stops it. */
export class TaskRecorder {
  /** why the last recording ended by itself */
  problem: string | null = null
  private running: { name: string; log: StepLog; since: number | null; before: number } | null = null

  constructor(private readonly deps: TaskRecorderDeps) {}

  state(): TaskState | null {
    const { running } = this
    return running && { id: running.log.id, name: running.name, steps: running.log.steps.length, isPaused: running.since === null, elapsed: this.elapsed() }
  }

  private elapsed(): number {
    const { since, before } = this.running!
    return before + (since === null ? 0 : this.deps.now() - since)
  }

  async start(given: string): Promise<number> {
    if (this.running) return this.running.log.id
    this.problem = null
    const name = given.replace(/\s+/g, ' ').trim()
    await this.deps.watcher.start((event, number) => {
      if (this.running && this.running.since !== null && this.running.log.take(event, number)) this.deps.changed()
    }, (reason) => { this.problem = reason; void this.finish(null) })
    const now = this.deps.now()
    const id = this.deps.recordings.create(name, now)
    this.running = { name, log: new StepLog(id, this.deps), since: now, before: 0 }
    this.deps.changed()
    return id
  }

  pause(isPaused: boolean): void {
    if (!this.running) return
    this.running.before = this.elapsed()
    this.running.since = isPaused ? null : this.deps.now()
    this.deps.changed()
  }

  note(given: string): void {
    const note = given.replace(/\s+/g, ' ').trim().slice(0, 500)
    if (!this.running || !note) return
    this.running.log.note(note)
    this.deps.changed()
  }

  /** The id for the review, or null if nothing was recorded. */
  async stop(): Promise<number | null> {
    if (!this.running) return null
    this.running.before = this.elapsed()
    this.running.since = null // nothing more is taken
    const end = await this.deps.front().catch(() => null)
    await this.running?.log.settle()
    return this.finish(end)
  }

  private finish(end: Recording['end']): number | null {
    if (!this.running) return null
    const { id, steps } = this.running.log
    this.running = null
    void this.deps.watcher.stop()
    const { recordings } = this.deps
    if (steps.length === 0) recordings.remove(id)
    else recordings.change(id, (one) => { one.state = 'review'; one.ended = Math.max(this.deps.now(), one.started); one.end = end })
    this.deps.changed()
    return steps.length === 0 ? null : id
  }
}
