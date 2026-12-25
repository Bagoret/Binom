import type { ReplayLine, ReplayState } from '../core/api'
import { isExpected, wrongPlace, type Move } from '../core/replay'
import type { Sample } from '../core/types'

export interface Target { appId: string; role: string; name: string }
export type Done = { ok: true } | { ok: false; why: 'none' | 'many' | 'unsure' | 'off' | 'secure' | 'failed' }

/** Presses and writes through Accessibility. It has no way to click at a point. */
export interface Hands {
  start(onEnd: (reason: string) => void): Promise<void>
  /** Finds exactly one element and presses it, or does nothing. */
  press(target: Target): Promise<Done>
  /** Writes, then reads back what stands there. */
  write(target: Target, text: string): Promise<Done>
  /** How often the user clicked or pressed a key since the start. */
  touches(): Promise<number>
  stop(): Promise<void>
}

type Phase = ReplayState['phase']
export type LogLine = Omit<ReplayLine, 'id' | 'run'>

export interface ReplayerDeps {
  hands: Hands
  front(): Promise<Sample | null>
  now(): number
  log(line: LogLine): void
  changed(): void
  wait(ms: number): Promise<void>
}

export const MOVE_LIMIT = 60
const TRIES = 2
const WHY: Record<Exclude<Done, { ok: true }>['why'], string> = {
  none: 'Binom does not find it on this page.', many: 'There is more than one with this name, so Binom cannot be sure.', unsure: 'This window is too big to search it completely, so Binom cannot be sure.',
  off: 'It is greyed out right now.', secure: 'Binom never writes into password fields.', failed: 'It did not react as expected. Look at it before you go on.',
}

/** Repeats an approved SOP. Nothing happens without the user's click on each step. */
export class Replayer {
  private run: { id: number; title: string; moves: Move[]; values: Record<number, string>; at: number; phase: Phase; message: string | null; tries: number } | null = null

  /** The helper is still putting back what it changed. Nothing else may read pages until then. */
  private isLettingGo = false

  constructor(private readonly deps: ReplayerDeps) {}

  get isBusy(): boolean {
    return this.isRunning || this.isLettingGo
  }

  state(): ReplayState | null {
    const { run } = this
    if (!run) return null
    const { id, title, moves, at, phase, message, tries } = run
    return { id, title, at: Math.min(at + 1, moves.length), of: moves.length, text: moves[at]?.text ?? '', phase, message, mayTry: phase === 'ask' && tries < TRIES }
  }

  async start(id: number, title: string, moves: Move[], values: Record<number, string>): Promise<void> {
    if (this.isBusy) throw new Error('Another SOP is running.')
    if (moves.length === 0) throw new Error('This SOP has no steps.')
    if (moves.length > MOVE_LIMIT) throw new Error(`This SOP has more than ${MOVE_LIMIT} steps.`)
    await this.deps.hands.start((reason) => this.stop(reason))
    this.run = { id, title, moves, values, at: -1, phase: 'ask', message: null, tries: 0 }
    this.next()
  }

  get isRunning(): boolean {
    return !!this.run && this.run.phase !== 'done' && this.run.phase !== 'stopped'
  }

  /** "Do it" */
  async doIt(): Promise<void> {
    const { run, deps } = this
    const move = run?.moves[run.at]
    if (!run || !move || run.phase !== 'ask' || run.tries >= TRIES) return
    run.phase = 'doing'
    run.message = null
    deps.changed()
    const isOver = (): boolean => this.run !== run || run.phase !== 'doing'
    try {
      const before = await deps.hands.touches()
      const wrong = wrongPlace(move.step, await deps.front())
      if (isOver()) return
      if (wrong) return this.ask(wrong) // nothing was done, so this is no try
      if (await deps.hands.touches() !== before) return this.ask('You used the mouse or keyboard, so Binom did nothing.')
      if (isOver()) return
      run.tries++
      const { appId, element } = move.step
      const target = { appId, role: element!.role, name: element!.name! }
      const done = move.step.kind === 'type' ? await deps.hands.write(target, run.values[move.step.id]!) : await deps.hands.press(target)
      if (isOver()) return
      if (!done.ok) return this.handBack(WHY[done.why])
      if (move.see !== null && !(await this.comesUp(move.see, isOver))) {
        if (!isOver()) this.handBack(`Binom did it, but "${move.see}" did not come up. Check the page before you go on.`)
        return
      }
      if (isOver()) return
      this.note('binom', move.see === null ? 'done' : 'done, the expected page came up')
      this.next()
    } catch (error) {
      if (!isOver()) this.handBack(error instanceof Error ? error.message : 'It did not work.')
    }
  }

  private async comesUp(see: string, isOver: () => boolean): Promise<boolean> {
    for (let i = 0; i < 20 && !isOver(); i++) {
      if (isExpected(see, await this.deps.front())) return true
      await this.deps.wait(300)
    }
    return false
  }

  /** "I did it" */
  did(): void {
    if (this.run?.phase !== 'ask' && this.run?.phase !== 'yours') return
    this.note('user', 'done by the user')
    this.next()
  }

  stop(reason = 'Stopped by you.'): void {
    if (!this.isRunning) return
    this.note(null, reason)
    this.end('stopped', reason)
  }

  close(): void {
    this.stop()
    this.run = null
    this.deps.changed()
  }

  private ask(message: string): void {
    this.run!.phase = 'ask'
    this.run!.message = message
    this.note(null, message)
    this.deps.changed()
  }

  private handBack(message: string): void {
    this.run!.phase = 'yours'
    this.run!.message = message
    this.note(null, message)
    this.deps.changed()
  }

  private next(): void {
    const run = this.run!
    run.at++
    run.tries = 0
    const move = run.moves[run.at]
    if (!move) return this.end('done', null)
    run.phase = move.handOver ? 'yours' : 'ask'
    run.message = move.handOver
    this.deps.changed()
  }

  private end(phase: 'done' | 'stopped', message: string | null): void {
    this.run!.phase = phase
    this.run!.message = message
    this.isLettingGo = true
    void this.deps.hands.stop().catch(() => undefined).then(() => { this.isLettingGo = false; this.deps.changed() })
    this.deps.changed()
  }

  /** Never the text that was written. */
  private note(by: LogLine['by'], result: string): void {
    const { at, moves } = this.run!
    this.deps.log({ at: this.deps.now(), step: at + 1, text: moves[at]?.text ?? '', by, result })
  }
}
