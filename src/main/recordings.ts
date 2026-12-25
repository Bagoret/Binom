import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { RecordingRow, RecordingState } from '../core/api'
import { buildSop, readSop, type Recording, type Sop } from '../core/sop-doc'
import { deleteStep } from '../core/steps'
import type { Store } from './store'

export interface StoredRecording extends Recording {
  id: number
  state: RecordingState
  sop: Sop | null
}

/** Recorded tasks: the steps in the database, the pictures in one folder for each task. */
export class Recordings {
  private readonly root: string

  constructor(private readonly store: Store, folder: string) {
    this.root = join(folder, 'recordings')
    // A crash can have cut one off. Its steps are there.
    for (const { id, state, steps } of this.list()) {
      if (state !== 'recording') continue
      if (steps === 0) this.remove(id)
      else this.change(id, (one) => { one.state = 'review'; one.ended = Math.max(one.started, one.steps.at(-1)!.at) })
    }
  }

  folder(id: number): string {
    return join(this.root, String(id))
  }

  create(name: string, started: number): number {
    const id = this.store.addRecording(JSON.stringify({ name, started, ended: started, steps: [], end: null, state: 'recording', sop: null }))
    mkdirSync(this.folder(id), { recursive: true, mode: 0o700 })
    return id
  }

  get(id: number): StoredRecording | null {
    const text = this.store.recording(id)
    return text === null ? null : { ...(JSON.parse(text) as Omit<StoredRecording, 'id'>), id }
  }

  list(): RecordingRow[] {
    return this.store.recordingIds().map((id) => this.get(id)!).map(({ id, name, started, ended, state, steps, sop }) => ({
      id, title: sop?.title ?? (name || 'Recorded task'), started, ended, state, steps: sop?.steps.length ?? steps.length,
      apps: [...new Map(steps.filter(({ appId }) => appId).map(({ app, appId }) => [appId, { app, appId }])).values()].slice(0, 4),
    }))
  }

  change(id: number, work: (one: StoredRecording) => void): boolean {
    const one = this.get(id)
    if (!one) return false
    work(one)
    const { id: _id, ...rest } = one
    this.store.saveRecording(id, JSON.stringify(rest))
    return true
  }

  removeStep(id: number, step: number): void {
    this.removePictures(id, step)
    this.change(id, (one) => {
      one.steps = deleteStep(one.steps, step)
      if (one.sop) one.sop.steps = one.sop.steps.filter((written) => written.id !== step)
    })
  }

  /** Of one step, or all of them. */
  removePictures(id: number, step: number | null): void {
    this.change(id, (one) => {
      for (const each of one.steps) {
        if (!each.picture || (step !== null && each.id !== step)) continue
        rmSync(join(this.folder(id), each.picture.file), { force: true })
        each.picture = null
      }
    })
  }

  picturePath(id: number, step: number): string | null {
    const file = this.get(id)?.steps.find((one) => one.id === step)?.picture?.file
    return file ? join(this.folder(id), file) : null
  }

  picture(id: number, step: number): Buffer | null {
    const path = this.picturePath(id, step)
    return path && existsSync(path) ? readFileSync(path) : null
  }

  /** The SOP from facts. It replaces an earlier one. */
  writeFacts(id: number): void {
    this.change(id, (one) => { one.sop = buildSop(one); one.state = 'draft' })
  }

  saveSop(id: number, given: unknown): boolean {
    const old = this.get(id)?.sop
    const sop = old ? readSop(given, old) : null
    return !!sop && this.change(id, (one) => { one.sop = sop; one.state = sop.isApproved ? 'approved' : 'draft' })
  }

  remove(id: number): void {
    rmSync(this.folder(id), { recursive: true, force: true })
    this.store.deleteRecording(id)
  }

  removeAll(): void {
    for (const id of this.store.recordingIds()) this.remove(id)
    rmSync(this.root, { recursive: true, force: true })
  }
}
