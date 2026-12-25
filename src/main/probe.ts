import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readPage } from '../core/browser'
import type { RawWindow } from '../core/types'

export type Automation = 'granted' | 'denied' | 'open' | 'not running' | 'unsupported'
export interface Reading {
  /** may window titles be read? */
  titles: boolean
  window: RawWindow | null
  /** for the browser in front */
  automation?: Automation
}

export interface Probe {
  read(): Promise<Reading>
  /** Asks macOS whether the address of this browser may be read. May show a question. */
  askBrowser(appId: string): Promise<Automation>
  checkBrowser(appId: string): Promise<Automation>
  close(): void
}

const READ_LIMIT = 4000
const ASK_LIMIT = 120_000 // a person has to answer

/** The helper of native/front-window.m. It starts by itself, and again after a failure. */
export class MacProbe implements Probe {
  private child: ChildProcessWithoutNullStreams | null = null
  private waiting: ((line: string | null) => void) | null = null
  private queue: Promise<unknown> = Promise.resolve()

  private restarted = 0

  /** `mayReadTitles` is what macOS tells Worktrace itself. */
  constructor(private readonly program: string, private readonly mayReadTitles: () => boolean = () => false) {}

  async read(): Promise<Reading> {
    const { seen, ...reading } = (await this.send('read', READ_LIMIT)) as Reading & { seen?: { title: string; url: string } | null }
    if (seen && reading.window) reading.window = { ...reading.window, ...readPage(reading.window.appId, seen.title, seen.url) }
    // A program can miss that it was allowed something while it ran. A new one knows.
    if (!reading.titles && this.mayReadTitles() && Date.now() - this.restarted > 60_000) {
      this.restarted = Date.now()
      this.close()
    }
    return reading
  }

  async icon(path: string): Promise<string | null> {
    if (/[\r\n]/.test(path)) return null
    const { icon } = (await this.send(`icon ${path}`, READ_LIMIT)) as { icon: string | null }
    return icon && `data:image/png;base64,${icon}`
  }

  /** Asked by a new process each time, because a running one does not notice when this was allowed. */
  mayTakePictures(ask = false): Promise<boolean> {
    return new Promise((resolve) => {
      const child = spawn(this.program, [], { env: {} })
      let text = ''
      child.stdout.on('data', (data: Buffer) => { text += data.toString() })
      child.on('error', () => resolve(false))
      child.on('close', () => resolve(/"screen":(true|1)/.test(text)))
      child.stdin.on('error', () => undefined)
      child.stdin.end(ask ? 'ask-screen\n' : 'screen\n')
    })
  }

  async askBrowser(appId: string): Promise<Automation> {
    return ((await this.send(`ask ${appId}`, ASK_LIMIT)) as { automation: Automation }).automation
  }

  async checkBrowser(appId: string): Promise<Automation> {
    return ((await this.send(`check ${appId}`, READ_LIMIT)) as { automation: Automation }).automation
  }

  close(): void {
    this.child?.kill()
    this.child = null
  }

  /** One question at a time, because the answers carry no number. */
  private send(command: string, limit: number): Promise<unknown> {
    const answer = this.queue.then(() => this.exchange(command, limit))
    this.queue = answer.catch(() => undefined)
    return answer
  }

  private exchange(command: string, limit: number): Promise<unknown> {
    const child = this.child ?? this.start()
    return new Promise((resolve, reject) => {
      const done = (line: string | null): void => {
        clearTimeout(timer)
        this.waiting = null
        if (line === null) reject(new Error('The helper for the active window ended.'))
        else try { resolve(JSON.parse(line)) } catch (error) { reject(error as Error) }
      }
      const timer = setTimeout(() => {
        this.close()
        done(null)
      }, limit)
      this.waiting = done
      child.stdin.write(`${command}\n`)
    })
  }

  private start(): ChildProcessWithoutNullStreams {
    const child = spawn(this.program, [], { env: {} })
    const ended = (): void => {
      if (this.child !== child) return // an old one, a new one may be answering already
      this.child = null
      this.waiting?.(null)
    }
    child.on('error', ended)
    child.on('exit', ended)
    child.stdin.on('error', () => undefined) // "exit" tells it
    child.stderr.resume()
    createInterface({ input: child.stdout }).on('line', (line) => { if (this.child === child) this.waiting?.(line) })
    this.child = child
    return child
  }
}

const BROWSER = /chrom|edge|brave|vivaldi|opera|firefox|comet|^arc\b|iexplore|librewolf|waterfox|^zen\b|tor.?browser|epiphany|falkon|konqueror|browser/i
/** A second net for browsers that are not in the list above. */
const PRIVATE_TITLE = /\b(incognito|inprivate|private browsing|private window)\b/i

export const isBrowserProgram = (program: string, title: string): boolean =>
  BROWSER.test(program) || PRIVATE_TITLE.test(title)

/**
 * For Windows and Linux with X11. They give titles without a permission, but no address,
 * and do not say which windows are private. So browsers count as an app only.
 */
export class OtherProbe implements Probe {
  async read(): Promise<Reading> {
    const { activeWindow } = await import('get-windows')
    const found = await activeWindow()
    if (!found) return { titles: true, window: null }
    const { name, path } = found.owner
    const program = path.split(/[\\/]/).at(-1) || name
    return {
      titles: true,
      window: {
        app: name, appId: program.toLowerCase(), path, title: found.title, url: null,
        browser: isBrowserProgram(program, found.title) || isBrowserProgram(name, found.title), privateWindow: null,
      },
    }
  }

  askBrowser = (): Promise<Automation> => Promise.resolve('unsupported')
  checkBrowser = this.askBrowser
  close = (): void => undefined
}
