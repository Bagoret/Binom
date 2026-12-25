import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** The app was called Worktrace until December 2026. */
export const OLD_NAME = 'Worktrace'
const OLD_FILE = 'worktrace.sqlite'

function rowCounts(db: DatabaseSync): string {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
  return tables.map(({ name }) => `${String(name)} ${String(db.prepare(`SELECT count(*) AS n FROM "${String(name)}"`).get()!.n)}`).join(', ')
}

/** Copies the data of the app under its old name, once, if there is none yet. The old folder is only read. */
export function takeOldData(oldFolder: string, folder: string, file: string): boolean {
  const [from, to] = [join(oldFolder, OLD_FILE), join(folder, file)]
  if (existsSync(to) || !existsSync(from)) return false
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const part = `${to}.part`
  rmSync(part, { force: true })
  const old = new DatabaseSync(from, { readOnly: true })
  try {
    old.prepare('VACUUM INTO ?').run(part)
    chmodSync(part, 0o600)
    const copy = new DatabaseSync(part, { readOnly: true })
    const [before, after] = [rowCounts(old), rowCounts(copy)]
    copy.close()
    if (before !== after) throw new Error(`The data of ${OLD_NAME} could not be copied completely. Nothing was changed.`)
    renameSync(part, to)
    return true
  } finally {
    old.close()
    rmSync(part, { force: true })
  }
}
