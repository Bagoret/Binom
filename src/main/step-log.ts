import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { follow, followAlone, type OpenMenu, type Outcome } from '../core/menu'
import type { Exclusions } from '../core/privacy'
import { addEvent, type Area, type Step, type TaskEvent } from '../core/steps'
import type { Recordings } from './recordings'
import { COMPARE_LIMIT, SHOT_LIMIT, type Watcher } from './watcher'

export interface StepLogDeps {
  recordings: Recordings
  watcher: Watcher
  now(): number
  exclusions(): Exclusions
  mayTakePictures(): boolean
}

/** How long the end waits for the last picture, in milliseconds. Longer than a picture may take (SHOT_LIMIT), or it would be lost. */
const LAST_PICTURE = Math.max(SHOT_LIMIT, COMPARE_LIMIT) + 500
/** Longer ago, and a click has nothing to do with the menu. In milliseconds */
const MENU_TIME = 60_000

/** Writes the steps of one recording, with their pictures. */
export class StepLog {
  steps: Step[] = []
  private nextId = 1
  /** pictures on their way */
  private readonly shots = new Set<Promise<void>>()

  /** the last click or text that may have opened a menu, and its event */
  private opener: { event: number; menu: OpenMenu } | null = null
  /** one click after the other */
  private reading: Promise<void> = Promise.resolve()
  private isReading = 0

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
    this.look({ ...event, at: this.deps.now() }, number)
    return true
  }

  /** Was this a choice in a menu? That is known only later, and never holds up the next click. */
  private look(event: TaskEvent, number: number): void {
    const step = this.steps.at(-1)
    const { facts } = event
    if (!step || !facts || step.kind === 'password' || event.secureFocus) { this.after(() => { this.opener = null }); return }
    if (event.what === 'click' && ['click', 'choose', 'double', 'type'].includes(step.kind)) this.after(() => this.readClick(step, event, number))
    else if (event.what === 'typing') this.after(() => {
      if (this.opener?.menu.step.id === step.id) this.opener.menu.step = step
      else this.opener = { event: number, menu: { step, facts, first: null, picks: [], options: [] } }
    })
    else if (step.kind === 'key' && (step.key === 'Enter' || step.key === 'Escape')) this.after(() => this.readClick(step, event, number))
    else if (step.kind !== 'key' || !/^(Up|Down|Left|Right)$/.test(step.key ?? '')) this.after(() => { this.opener = null })
  }

  private after(job: () => void | Promise<void>): void {
    this.isReading++
    this.reading = this.reading.then(job).catch(() => { this.opener = null }).finally(() => { this.isReading-- })
  }

  private async readClick(step: Step, event: TaskEvent, number: number): Promise<void> {
    const facts = event.facts!
    const { opener } = this
    let found: Outcome = { is: 'nothing' }
    await Promise.all(this.shots)
    if (opener && opener.menu.step.appId === step.appId && opener.menu.step.id !== step.id && step.at - opener.menu.step.at < MENU_TIME) {
      const now = await this.deps.watcher.compare(opener.event, number)
      if (now) found = follow(opener.menu, step, facts, now)
      if (found.is === 'open') { opener.menu = found.menu; return }
      if (found.is !== 'nothing') this.join(opener.menu.step.id, step, found, facts.size)
    }
    if (found.is === 'nothing' && step.kind !== 'key') {
      const alone = await this.deps.watcher.compare(number, number)
      if (alone) found = followAlone(step, facts, alone)
      if (found.is === 'chosen') this.join(step.id, step, found, facts.size)
    }
    this.opener = found.is === 'nothing' && event.what === 'click' && event.button !== 'right' ? { event: number, menu: { step, facts, first: null, picks: [], options: [] } } : null
  }

  /** Makes one step of all clicks from `first` to `last`, or none if nothing was chosen. */
  private join(first: number, last: Step, found: Outcome, size: { w: number; h: number }): void {
    const [from, to] = [first, last.id].map((id) => this.steps.findIndex((one) => one.id === id)) as [number, number]
    if (from < 0 || to < from) return
    const between = this.steps.slice(from, to + 1)
    if (found.is === 'left') { this.keep(this.steps.filter((one) => !between.includes(one) || one.kind === 'note')); return }
    if (found.is !== 'chosen') return
    const part = ({ x, y, w, h }: Area): Area => ({ x: x / size.w, y: y / size.h, w: w / size.w, h: h / size.h })
    const { element, app, appId, site, address, title, at, scrolled } = between[0]!
    const joined: Step = { ...between[0]!, kind: 'pick', element, app, appId, site, address, title, at, scrolled, key: null, varies: false, menu: found.menu }
    const kept = between.slice(1).filter((one) => one.kind === 'note' || found.keeps.includes(one.id))
    this.keep([...this.steps.slice(0, from), joined, ...kept, ...this.steps.slice(to + 1)], { step: first, from: found.last, marks: found.marks.map(part), close: found.region && part(found.region) })
    this.tidy()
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
    if (this.shots.size === 0 && this.isReading === 0) return
    await Promise.race([this.reading.then(() => Promise.all(this.shots)), new Promise((resolve) => { setTimeout(resolve, LAST_PICTURE).unref() })])
  }

  /** `shown`: a joined step takes the picture of the choice, which shows the open menu. */
  private keep(steps: Step[], shown?: { step: number; from: number; marks: Area[]; close: Area | null }): void {
    this.steps = steps
    this.nextId = Math.max(this.nextId, ...steps.map(({ id }) => id + 1))
    // Pictures come later, so those that are stored stay.
    this.deps.recordings.change(this.id, (one) => {
      const pictures = new Map(one.steps.map(({ id, picture }) => [id, picture]))
      if (shown) {
        const [open, was] = [pictures.get(shown.from), pictures.get(shown.step)]
        if (open) pictures.set(shown.step, { ...open, mark: shown.marks.at(-1) ?? open.mark, ...(shown.close ? { close: shown.close } : {}), also: [...shown.marks.slice(0, -1), ...(was?.mark && shown.from !== shown.step ? [was.mark] : [])] })
      }
      one.steps = steps.map((step) => ({ ...step, picture: pictures.get(step.id) ?? null }))
    })
  }

  /** The pictures of clicks that became part of another step. */
  private tidy(): void {
    const { recordings } = this.deps
    const used = new Set(recordings.get(this.id)?.steps.map(({ picture }) => picture?.file))
    for (const file of readdirSync(recordings.folder(this.id))) if (/^\d+\.jpg$/.test(file) && !used.has(file)) rmSync(join(recordings.folder(this.id), file), { force: true })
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
