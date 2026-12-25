import { rmSync } from 'node:fs'
import { join } from 'node:path'
import type { TaskState } from '../core/api'
import type { Exclusions } from '../core/privacy'
import type { Recording } from '../core/sop-doc'
import { addEvent, type Step, type TaskEvent } from '../core/steps'
import type { Recordings } from './recordings'
import { SHOT_LIMIT, type Watcher } from './watcher'

export interface TaskRecorderDeps {
  recordings: Recordings
  watcher: Watcher
  now(): number
  exclusions(): Exclusions
  mayTakePictures(): boolean
  /** the window in front, after all privacy rules */
  front(): Promise<Recording['end']>
  changed(): void
}

/** How long Stop waits for the last picture, in milliseconds. Longer than a picture may take (SHOT_LIMIT), or it would be lost. */
const LAST_PICTURE = SHOT_LIMIT + 500

/** Records one task, step by step, until the user stops it. */
export class TaskRecorder {
  /** why the last recording ended by itself */
  problem: string | null = null
  private running: { id: number; name: string; steps: Step[]; nextId: number; since: number | null; before: number } | null = null

  /** pictures on their way */
  private readonly shots = new Set<Promise<void>>()

  constructor(private readonly deps: TaskRecorderDeps) {}

  state(): TaskState | null {
    const { running } = this
    return running && {
      id: running.id, name: running.name, steps: running.steps.length, isPaused: running.since === null, elapsed: this.elapsed(),
    }
  }

  private elapsed(): number {
    const { since, before } = this.running!
    return before + (since === null ? 0 : this.deps.now() - since)
  }

  async start(given: string): Promise<number> {
    if (this.running) return this.running.id
    this.problem = null
    const name = given.replace(/\s+/g, ' ').trim()
    await this.deps.watcher.start((event, number) => this.take(event, number), (reason) => { this.problem = reason; void this.finish(null) })
    const now = this.deps.now()
    const id = this.deps.recordings.create(name, now)
    this.running = { id, name, steps: [], nextId: 1, since: now, before: 0 }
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
    const last = this.running.steps.at(-1)
    this.keep([...this.running.steps, {
      id: this.running.nextId, at: this.deps.now(), kind: 'note', app: last?.app ?? '', appId: last?.appId ?? '', site: last?.site ?? null, address: null, title: last?.title ?? null,
      element: null, key: null, scrolled: false, note, varies: false, picture: null,
    }])
  }

  /** The id for the review, or null if nothing was recorded. */
  async stop(): Promise<number | null> {
    if (!this.running) return null
    this.running.before = this.elapsed()
    this.running.since = null // nothing more is taken
    const end = await this.deps.front().catch(() => null)
    await Promise.race([Promise.all(this.shots), new Promise((resolve) => { setTimeout(resolve, LAST_PICTURE).unref() })])
    return this.finish(end)
  }

  private finish(end: Recording['end']): number | null {
    const { running } = this
    if (!running) return null
    this.running = null
    this.deps.watcher.stop()
    const { recordings } = this.deps
    if (running.steps.length === 0) recordings.remove(running.id)
    else recordings.change(running.id, (one) => { one.state = 'review'; one.ended = Math.max(this.deps.now(), one.started); one.end = end })
    this.deps.changed()
    return running.steps.length === 0 ? null : running.id
  }

  private take(event: TaskEvent, number: number): void {
    const { running } = this
    if (!running || running.since === null) return
    const { steps, picture } = addEvent(running.steps, event, this.deps.exclusions(), running.nextId)
    if (steps === running.steps) return
    if (picture !== null && this.deps.mayTakePictures()) {
      const shot = this.shoot(running.id, picture, number).catch(() => undefined).finally(() => this.shots.delete(shot))
      this.shots.add(shot)
    }
    this.keep(steps)
  }

  private keep(steps: Step[]): void {
    const running = this.running!
    running.steps = steps
    running.nextId = Math.max(running.nextId, ...steps.map(({ id }) => id + 1))
    // Pictures come later, so those that are stored stay.
    this.deps.recordings.change(running.id, (one) => {
      const pictures = new Map(one.steps.map(({ id, picture }) => [id, picture]))
      one.steps = steps.map((step) => ({ ...step, picture: pictures.get(step.id) ?? null }))
    })
    this.deps.changed()
  }

  private async shoot(id: number, step: number, number: number): Promise<void> {
    const { recordings, watcher } = this.deps
    const file = `${step}.jpg`
    const path = join(recordings.folder(id), file)
    const shot = await watcher.shoot(number, path)
    let isKept = false
    if (shot) {
      recordings.change(id, (one) => {
        const owner = one.steps.find((each) => each.id === step)
        // It became a password step in the meantime, or it is gone.
        if (!owner || owner.kind === 'password' || owner.kind === 'hidden' || owner.kind === 'unclear') return
        owner.picture = { ...shot, file, version: 0 }
        isKept = true
      })
    }
    if (!isKept) rmSync(path, { force: true })
  }
}
