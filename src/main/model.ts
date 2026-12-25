import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { open, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import type { ModelState } from '../core/api'

export interface ModelFile { name: string; size: number; sha256: string; url: string }

const FROM = 'https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/resolve/8d43d974efc48399cb58957ad49c8b26bf5a109c'
/** Chosen by scripts/models/compare.mjs. Apache 2.0. */
export const MODEL = {
  name: 'Qwen3.5 4B',
  files: [
    { name: 'Qwen3.5-4B-Q4_K_M.gguf', size: 3032091584, sha256: '217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14', url: `${FROM}/Qwen3.5-4B-Q4_K_M.gguf` },
    { name: 'mmproj-Qwen3.5-4B-Q8_0.gguf', size: 366894560, sha256: '5a5ba634d46f9888599963bfc52194eadf099e1efdbee46d71957d911cf62654', url: `${FROM}/mmproj-Qwen3.5-4B-Q8_0.gguf` },
  ] as ModelFile[],
}
const SPARE = 1e9
const SILENCE = 60_000

const sizeOf = (path: string): number => statSync(path, { throwIfNoEntry: false })?.size ?? 0

async function hashOf(path: string, stop: AbortSignal): Promise<string> {
  const hash = createHash('sha256')
  for await (const part of createReadStream(path, { signal: stop })) hash.update(part as Buffer)
  return hash.digest('hex')
}

/** The files of the model. Loading them is the only thing Binom does on the internet, and only after a click. */
export class ModelFiles {
  private loading: AbortController | null = null
  private error: string | null = null
  private isChecking = false

  constructor(private readonly folder: string, private readonly files: ModelFile[], private readonly changed: () => void) {}

  path(index: number): string {
    return join(this.folder, this.files[index]!.name)
  }

  /** A file gets its name only after its checksum was right. */
  get isReady(): boolean {
    return this.files.every(({ size }, i) => sizeOf(this.path(i)) === size)
  }

  state(): ModelState {
    const size = this.files.reduce((sum, one) => sum + one.size, 0)
    const done = this.files.reduce((sum, _one, i) => sum + (sizeOf(this.path(i)) || sizeOf(`${this.path(i)}.part`)), 0)
    return { name: MODEL.name, at: this.isReady ? 'ready' : this.isChecking ? 'checking' : this.loading ? 'loading' : 'none', done: Math.min(done, size), size, error: this.error }
  }

  async load(): Promise<void> {
    if (this.loading || this.isReady) return
    const loading = new AbortController()
    this.loading = loading
    this.error = null
    const timer = setInterval(this.changed, 1000)
    try {
      mkdirSync(this.folder, { recursive: true, mode: 0o700 })
      const { size, done } = this.state()
      const { bavail, bsize } = await statfs(this.folder)
      if (bavail * bsize < size - done + SPARE) throw new Error('There is not enough free space on this computer.')
      this.changed()
      for (const [i, file] of this.files.entries()) if (sizeOf(this.path(i)) !== file.size) await this.loadOne(file, this.path(i), loading)
    } catch (error) {
      if (!loading.signal.aborted || loading.signal.reason === 'silence') {
        this.error = error instanceof Error && error.message.startsWith('T') ? error.message : 'The download stopped. Try again, it goes on where it was.'
      }
    } finally {
      clearInterval(timer)
      this.loading = null
      this.isChecking = false
      this.changed()
    }
  }

  private async loadOne(file: ModelFile, path: string, loading: AbortController): Promise<void> {
    const part = `${path}.part`
    if (sizeOf(part) > file.size) rmSync(part)
    let from = sizeOf(part)
    if (from < file.size) {
      const answer = await fetch(file.url, { headers: from ? { range: `bytes=${from}-` } : {}, signal: loading.signal })
      if (!answer.ok || !answer.body) throw new Error(`status ${answer.status}`)
      if (answer.status !== 206) from = 0
      const target = await open(part, from ? 'a' : 'w', 0o600)
      let silence = setTimeout(() => undefined, 0)
      try {
        for await (const bytes of answer.body) {
          clearTimeout(silence)
          silence = setTimeout(() => loading.abort('silence'), SILENCE)
          from += (bytes as Uint8Array).length
          if (from > file.size) break
          await target.write(bytes as Uint8Array)
        }
      } finally {
        clearTimeout(silence)
        await target.close()
      }
      if (from < file.size) throw new Error('cut off')
    }
    this.isChecking = true
    this.changed()
    const isRight = from === file.size && await hashOf(part, loading.signal) === file.sha256
    this.isChecking = false
    if (!isRight) {
      rmSync(part)
      throw new Error('The file was not the right one, so it was deleted. Try again.')
    }
    renameSync(part, path)
  }

  /** What is there stays, so that it can go on later. */
  cancel(): void {
    this.loading?.abort()
  }

  remove(): void {
    this.cancel()
    this.error = null
    if (existsSync(this.folder)) rmSync(this.folder, { recursive: true, force: true })
    this.changed()
  }
}
