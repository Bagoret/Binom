import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { ReplayLine } from '../core/api'

/** What was done for which SOP, by whom. Without the texts that were written. Stays on this computer. */
export class ReplayLog {
  constructor(private readonly path: string) {}

  add(line: ReplayLine): void {
    appendFileSync(this.path, `${JSON.stringify(line)}\n`, { mode: 0o600 })
  }

  private all(): ReplayLine[] {
    if (!existsSync(this.path)) return []
    return readFileSync(this.path, 'utf8').split('\n').flatMap((text) => { try { return [JSON.parse(text) as ReplayLine] } catch { return [] } })
  }

  /** The last run of an SOP. */
  last(id: number): ReplayLine[] {
    const own = this.all().filter((line) => line.id === id)
    return own.filter(({ run }) => run === own.at(-1)!.run)
  }

  private keep(isKept: (line: ReplayLine) => boolean): void {
    const all = this.all()
    const kept = all.filter(isKept)
    if (kept.length < all.length) writeFileSync(this.path, kept.map((line) => `${JSON.stringify(line)}\n`).join(''), { mode: 0o600 })
  }
  deleteBefore(oldest: number): void { this.keep(({ at }) => at >= oldest) }
  deleteOf(id: number): void { this.keep((line) => line.id !== id) }
  clear(): void { rmSync(this.path, { force: true }) }
}
