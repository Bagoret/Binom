import { rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Exclusions } from '../core/privacy'
import { addEvent, type Step, type TaskEvent } from '../core/steps'
import type { Recordings } from './recordings'
import { SHOT_LIMIT, type Watcher } from './watcher'

export interface StepLogDeps {
  recordings: Recordings
  watcher: Watcher
  now(): number
  exclusions(): Exclusions
  mayTakePictures(): boolean
}

/** How long the end waits for the last picture, in milliseconds. Longer than a picture may take (SHOT_LIMIT), or it would be lost. */
const LAST_PICTURE = SHOT_LIMIT + 500

/** Writes the steps of one recording, with their pictures. */
export class StepLog {
  steps: Step[] = []
  private nextId = 1
  /** pictures on their way */
  private readonly shots = new Set<Promise<void>>()

  constructor(readonly id: number, private readonly deps: StepLogDeps) {}

  /** false if the event adds nothing */
  take(event: TaskEvent, number: number): boolean {
    const { steps, picture } = addEvent(this.steps, { ...event, at: this.deps.now() }, this.deps.exclusions(), this.nextId)
    if (steps === this.steps) return false
    if (picture !== null && this.deps.mayTakePictures()) {
      const shot = this.shoot(picture, number).catch(() => undefined).finally(() => this.shots.delete(shot))
      this.shots.add(shot)
    }
    this.keep(steps)
    return true
  }

  note(note: string): void {
    const last = this.steps.at(-1)
    this.keep([...this.steps, {
      id: this.nextId, at: this.deps.now(), kind: 'note', app: last?.app ?? '', appId: last?.appId ?? '', site: last?.site ?? null, address: null, title: last?.title ?? null,
      element: null, key: null, scrolled: false, note, varies: false, picture: null,
    }])
  }

  /** Waits for the last pictures. */
  async settle(): Promise<void> {
    if (this.shots.size === 0) return
    await Promise.race([Promise.all(this.shots), new Promise((resolve) => { setTimeout(resolve, LAST_PICTURE).unref() })])
  }

  private keep(steps: Step[]): void {
    this.steps = steps
    this.nextId = Math.max(this.nextId, ...steps.map(({ id }) => id + 1))
    // Pictures come later, so those that are stored stay.
    this.deps.recordings.change(this.id, (one) => {
      const pictures = new Map(one.steps.map(({ id, picture }) => [id, picture]))
      one.steps = steps.map((step) => ({ ...step, picture: pictures.get(step.id) ?? null }))
    })
  }

  private async shoot(step: number, number: number): Promise<void> {
    const { recordings, watcher } = this.deps
    const file = `${step}.jpg`
    const path = join(recordings.folder(this.id), file)
    const shot = await watcher.shoot(number, path)
    let isKept = false
    if (shot) {
      recordings.change(this.id, (one) => {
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
