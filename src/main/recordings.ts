import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { compareRuns, isAlike, signsOf, type Sign } from '../core/alike'
import type { Found, RecordingRow, RecordingState, SeenRow } from '../core/api'
import { isWorthKeeping } from '../core/pieces'
import { isAppExcluded, isSiteExcluded, type Exclusions } from '../core/privacy'
import { applyRuns, buildSop, readSop, type Recording, type Sop } from '../core/sop-doc'
import { deleteStep } from '../core/steps'
import { factsOnly } from '../core/story'
import type { Store } from './store'

export interface StoredRecording extends Recording, Found {
  id: number
  state: RecordingState
  sop: Sop | null
}

/** What the lists need, so that not every recording is read for them. */
interface Info { row: RecordingRow; auto: boolean; looked: SeenRow['looked']; did: string; from: string | null; signs: Sign[]; pictures: number }

/** Recorded tasks: the steps in the database, the pictures in one folder for each task. */
export class Recordings {
  private readonly root: string
  private readonly infos = new Map<number, Info>()

  constructor(private readonly store: Store, folder: string) {
    this.root = join(folder, 'recordings')
    for (const id of store.recordingIds()) this.index(this.get(id)!)
    // A crash can have cut one off. Its steps are there.
    for (const { id, state, steps } of this.list()) {
      if (state !== 'recording') continue
      const auto = this.infos.get(id)!.auto
      if (steps === 0 || (auto && !isWorthKeeping(this.get(id)!.steps))) this.remove(id)
      else this.change(id, (one) => { one.state = auto ? 'seen' : 'review'; one.ended = Math.max(one.started, one.steps.at(-1)!.at) })
    }
  }

  folder(id: number): string {
    return join(this.root, String(id))
  }

  /** `auto`: Binom noticed it, nobody pressed a button */
  create(name: string, started: number, auto = false): number {
    const id = this.store.addRecording(JSON.stringify({ name, started, ended: started, steps: [], end: null, state: 'recording', sop: null, ...(auto ? { auto, looked: 'waiting' } : {}) }))
    this.index(this.get(id)!)
    mkdirSync(this.folder(id), { recursive: true, mode: 0o700 })
    return id
  }

  get(id: number): StoredRecording | null {
    const text = this.store.recording(id)
    return text === null ? null : { ...(JSON.parse(text) as Omit<StoredRecording, 'id'>), id }
  }

  private index({ id, name, started, ended, state, steps, sop, auto, looked, story }: StoredRecording): void {
    this.infos.set(id, {
      row: {
        id, title: sop?.title ?? (name || (story?.did ?? 'Recorded task')), started, ended, state, steps: sop?.steps.length ?? steps.length,
        apps: [...new Map(steps.filter(({ appId }) => appId).map(({ app, appId }) => [appId, { app, appId }])).values()].slice(0, 4),
      },
      auto: auto === true, looked: looked ?? 'done', did: story?.did ?? factsOnly(steps), from: story?.from ?? null, signs: signsOf(steps), pictures: steps.filter(({ picture }) => picture).length,
    })
  }

  /** The newest first. */
  list(): RecordingRow[] {
    return [...this.infos.values()].map(({ row }) => row).sort((a, b) => b.started - a.started || b.id - a.id)
  }

  /** What Binom noticed by itself in a stretch of time. */
  seen(from: number, to: number): SeenRow[] {
    return [...this.infos.values()].filter(({ auto, row }) => auto && row.state !== 'recording' && row.started >= from && row.started < to)
      .map(({ row, did, from: model, looked }) => ({ ...row, did, from: model, looked, times: this.family(row.id).length }))
      .sort((a, b) => b.started - a.started)
  }

  /** All recordings of the same task, with this one. */
  family(id: number): number[] {
    const own = this.infos.get(id)
    if (!own) return []
    return [...this.infos].filter(([other, { signs, row }]) => other === id || (row.state !== 'recording' && isAlike(own.signs, signs))).map(([other]) => other)
  }

  /** Those that the local AI has not looked at yet, the newest first. */
  waiting(): number[] {
    return [...this.infos].filter(([, { auto, looked, row }]) => auto && looked === 'waiting' && row.state === 'seen').map(([id]) => id).sort((a, b) => b - a)
  }

  lookAgain(): void {
    for (const [id, { looked, row }] of [...this.infos]) if (looked === 'failed' && row.state === 'seen') this.change(id, (one) => { one.looked = 'waiting' })
  }

  /** Noticed tasks that nobody made an SOP of. */
  private loose(): [number, Info][] {
    return [...this.infos].filter(([, { auto, row }]) => auto && row.state === 'seen')
  }

  /** Old ones go, then old pictures, then the oldest pictures until the rest fits. */
  tidy(oldest: number, oldestPicture: number, limit: number): void {
    for (const [id, { row }] of this.loose()) if (row.ended < oldest) this.remove(id)
    let size = 0
    for (const [id, { row, pictures }] of this.loose().sort((a, b) => b[1].row.ended - a[1].row.ended)) {
      if (pictures === 0) continue
      const own = this.get(id)!.steps.reduce((sum, { picture }) => sum + (picture ? statSync(join(this.folder(id), picture.file), { throwIfNoEntry: false })?.size ?? 0 : 0), 0)
      size += own
      if (row.ended < oldestPicture || size > limit) this.removePictures(id, null)
    }
  }

  removeSeenSince(from: number): void {
    for (const [id, { row }] of this.loose()) if (row.ended >= from) this.remove(id)
  }

  /** An app or site was excluded later. */
  removeSeenWith({ excludedApps, excludedSites }: Exclusions): void {
    for (const [id] of this.loose()) {
      if (this.get(id)!.steps.some(({ app, appId, site }) => isAppExcluded(app, appId, excludedApps) || (site !== null && isSiteExcluded(site, excludedSites)))) this.remove(id)
    }
  }

  change(id: number, work: (one: StoredRecording) => void): boolean {
    const one = this.get(id)
    if (!one) return false
    work(one)
    const { id: _id, ...rest } = one
    this.store.saveRecording(id, JSON.stringify(rest))
    this.index(one)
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
    const others = this.family(id).filter((each) => each !== id).map((each) => this.get(each)!.steps)
    this.change(id, (one) => {
      one.sop = applyRuns(buildSop(one), compareRuns(one.steps, others))
      // Names that the local AI has read in the pictures already
      for (const step of one.sop.steps) if (step.isUnclear) step.guess = one.notes?.[step.id]?.name ?? null
      one.state = 'draft'
    })
  }

  saveSop(id: number, given: unknown): boolean {
    const old = this.get(id)?.sop
    const sop = old ? readSop(given, old) : null
    return !!sop && this.change(id, (one) => { one.sop = sop; one.state = sop.isApproved ? 'approved' : 'draft' })
  }

  remove(id: number): void {
    rmSync(this.folder(id), { recursive: true, force: true })
    this.store.deleteRecording(id)
    this.infos.delete(id)
  }

  removeAll(): void {
    for (const id of this.store.recordingIds()) this.remove(id)
    rmSync(this.root, { recursive: true, force: true })
  }
}
