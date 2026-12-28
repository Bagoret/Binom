import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readPage } from '../core/browser'
import type { Compared } from '../core/menu'
import type { Picture, TaskEvent } from '../core/steps'

export type Shot = Omit<Picture, 'file' | 'version'>

/** Tells what the user does while a task is recorded. */
export interface Watcher {
  /** `number` names the event for `shoot`. `onEnd` is called when it stops by itself. */
  start(onEvent: (event: TaskEvent, number: number) => void, onEnd: (reason: string) => void): Promise<void>
  /** a picture of the window of that event, stored at `path` */
  shoot(number: number, path: string): Promise<Shot | null>
  /** the window at two clicks and after the second one. The same click twice only looks at what closed */
  compare(open: number, pick: number): Promise<Compared | null>
  /** resolves when it has let go of the other apps */
  stop(): Promise<void>
}

type Line = { ready: true } | { error: string } | { shot: number; picture: Shot | null } | { compared: number; result: Compared | null } |
  (Omit<TaskEvent, 'at'> & { event: number; seen: { title: string; url: string } | null })

const START_LIMIT = 5000
/** the longest that one picture may take, in milliseconds */
export const SHOT_LIMIT = 4000
/** the longest that looking at a menu may take: it waits until the page is quiet, then reads */
export const COMPARE_LIMIT = 6000

/** The helper of native/task-watcher.m. It runs only while a task is recorded. */
export class MacWatcher implements Watcher {
  private child: ChildProcessWithoutNullStreams | null = null
  private ending: Promise<void> = Promise.resolve()
  private readonly shots = new Map<number, (shot: Shot | null) => void>()
  private readonly compares = new Map<number, (result: Compared | null) => void>()
  private nextCompare = 1

  constructor(private readonly program: string) {}

  async start(onEvent: (event: TaskEvent, number: number) => void, onEnd: (reason: string) => void): Promise<void> {
    await this.stop() // the end of an old one would undo what the new one needs
    const child = spawn(this.program, [], { env: {} })
    this.child = child
    child.stdin.on('error', () => undefined)
    child.stderr.resume()
    await new Promise<void>((resolve, reject) => {
      let isReady = false
      let reason = 'The helper for recording ended.'
      const timer = setTimeout(() => { reason = 'The helper for recording did not start.'; child.kill() }, START_LIMIT)
      const ended = (): void => {
        clearTimeout(timer)
        for (const done of this.shots.values()) done(null)
        this.shots.clear()
        for (const done of this.compares.values()) done(null)
        this.compares.clear()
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
        else if ('shot' in line) { this.shots.get(line.shot)?.(line.picture); this.shots.delete(line.shot) }
        else if ('compared' in line) { this.compares.get(line.compared)?.(line.result); this.compares.delete(line.compared) }
        else {
          const { event, seen, window, ...rest } = line
          const isTold = window.privateWindow !== null // by the browser itself
          onEvent({ ...rest, at: Date.now(), window: seen && !isTold ? { ...window, ...readPage(window.appId, seen.title, seen.url) } : window }, event)
        }
      })
    })
  }

  shoot(number: number, path: string): Promise<Shot | null> {
    const { child } = this
    if (!child || /[\r\n]/.test(path)) return Promise.resolve(null)
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.shots.delete(number); resolve(null) }, SHOT_LIMIT)
      this.shots.set(number, (shot) => { clearTimeout(timer); resolve(shot) })
      child.stdin.write(`shoot ${number} ${path}\n`)
    })
  }

  compare(open: number, pick: number): Promise<Compared | null> {
    const { child } = this
    if (!child) return Promise.resolve(null)
    const number = this.nextCompare++
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.compares.delete(number); resolve(null) }, COMPARE_LIMIT)
      this.compares.set(number, (result) => { clearTimeout(timer); resolve(result) })
      child.stdin.write(`compare ${number} ${open} ${pick}\n`)
    })
  }

  /** The end of its input lets the helper put back what it changed in other apps. */
  stop(): Promise<void> {
    const { child } = this
    this.child = null
    if (child) {
      this.ending = new Promise((resolve) => { child.once('close', () => resolve()).once('error', () => resolve()) })
      child.stdin.end()
      setTimeout(() => child.kill(), 2000).unref()
    }
    return this.ending
  }
}
