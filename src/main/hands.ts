import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Done, Hands, Target } from './replayer'

type Why = Exclude<Done, { ok: true }>['why']
type Line = { ready: true } | { error: string } | { id: number; why: Why | null } | { id: number; touches: number }
const LIMIT = 15_000

/** The helper of native/hands.m. It runs only while an SOP is repeated. */
export class MacHands implements Hands {
  private child: ChildProcessWithoutNullStreams | null = null
  private readonly open = new Map<number, (line: Line | null) => void>()
  private lastId = 0
  private ending: Promise<void> = Promise.resolve()

  constructor(private readonly program: string) {}

  async start(onEnd: (reason: string) => void): Promise<void> {
    await this.stop()
    const child = spawn(this.program, [], { env: {} })
    this.child = child
    child.stdin.on('error', () => undefined)
    child.stderr.resume()
    await new Promise<void>((resolve, reject) => {
      let isReady = false
      let reason = 'The helper that presses buttons ended.'
      const timer = setTimeout(() => { reason = 'The helper that presses buttons did not start.'; child.kill() }, 5000)
      const ended = (): void => {
        clearTimeout(timer)
        if (this.child === child) this.fail()
        if (!isReady) reject(new Error(reason))
        else if (this.child === child) { this.child = null; onEnd(reason) }
      }
      child.on('error', ended)
      child.on('exit', ended)
      createInterface({ input: child.stdout }).on('line', (text) => {
        if (this.child !== child) return
        const line = JSON.parse(text) as Line
        if ('ready' in line) { isReady = true; clearTimeout(timer); resolve() }
        else if ('error' in line) reason = line.error
        else { this.open.get(line.id)?.(line); this.open.delete(line.id) }
      })
    })
  }

  private fail(): void {
    for (const done of this.open.values()) done(null)
    this.open.clear()
  }

  private send(what: object): Promise<Line | null> {
    const { child } = this
    if (!child) return Promise.resolve(null)
    const id = ++this.lastId
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.open.delete(id); resolve(null) }, LIMIT)
      this.open.set(id, (line) => { clearTimeout(timer); resolve(line) })
      child.stdin.write(`${JSON.stringify({ id, ...what })}\n`)
    })
  }

  private async act(what: object): Promise<Done> {
    const line = await this.send(what)
    if (!line || !('why' in line)) return { ok: false, why: 'failed' }
    return line.why === null ? { ok: true } : { ok: false, why: line.why }
  }
  press(target: Target): Promise<Done> { return this.act({ do: 'press', ...target }) }
  write(target: Target, text: string): Promise<Done> { return this.act({ do: 'write', ...target, text }) }

  async touches(): Promise<number> {
    const line = await this.send({ do: 'touches' })
    if (!line || !('touches' in line)) throw new Error('The helper that presses buttons does not answer.')
    return line.touches
  }

  /** The end of its input lets the helper put back what it changed in other apps. */
  stop(): Promise<void> {
    const { child } = this
    this.child = null
    this.fail()
    if (child) {
      this.ending = new Promise((resolve) => { child.once('close', () => resolve()).once('error', () => resolve()) })
      child.stdin.end()
      setTimeout(() => child.kill(), 2000).unref()
    }
    return this.ending
  }
}
