import { chmodSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { isAppExcluded, isSiteExcluded, type Exclusions } from '../core/privacy'
import { DAY } from '../core/time'
import type { SessionSink } from '../core/tracker'
import { isCategory, type Category, type Edits, type Lesson, type Sample, type Session } from '../core/types'

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, start INTEGER NOT NULL, end INTEGER NOT NULL,
  offset INTEGER NOT NULL, day TEXT NOT NULL, app TEXT NOT NULL, app_id TEXT NOT NULL,
  title TEXT, address TEXT, site TEXT, hidden INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_day ON sessions (day);
CREATE TABLE IF NOT EXISTS edits (
  session INTEGER NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  kind TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (session, kind)
) STRICT;
CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT, anchor TEXT NOT NULL, words TEXT NOT NULL,
  name TEXT, category TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS apps (app_id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS recordings (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL) STRICT;
`
const VERSION = 2
/** A copy from before a new version of the database, in case something went wrong. */
/** the database inside the data folder */
export const FILE = 'binom.sqlite'
const COPY = 'binom-before-update.sqlite'
const COPY_KEPT = 14 * DAY

type EditKind = 'name' | 'category' | 'ai' | 'cut' | 'join'
type Row = Record<string, unknown>

const toSession = (row: Row): Session => ({
  id: row.id as number, start: row.start as number, end: row.end as number,
  offset: row.offset as number, day: row.day as string, app: row.app as string,
  appId: row.app_id as string, title: row.title as string | null,
  address: row.address as string | null, site: row.site as string | null, hidden: row.hidden === 1,
})

/** All that Binom keeps. One file, which only this user can read. */
export class Store implements SessionSink {
  private readonly db: DatabaseSync
  private readonly copy: string

  constructor(folder: string) {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    chmodSync(folder, 0o700)
    const file = join(folder, FILE)
    this.db = new DatabaseSync(file)
    chmodSync(file, 0o600) // SQLite gives its side files the same rights
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON')
    const version = this.db.prepare('PRAGMA user_version').get()?.user_version as number
    if (version > VERSION) {
      this.db.close()
      throw new Error('This data was written by a newer Binom.')
    }
    this.copy = join(folder, COPY)
    if (version > 0 && version < VERSION) {
      this.dropCopy()
      this.db.prepare('VACUUM INTO ?').run(this.copy)
      chmodSync(this.copy, 0o600)
    } else if ((statSync(this.copy, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) < Date.now() - COPY_KEPT) this.dropCopy()
    this.db.exec(`${SCHEMA} PRAGMA user_version = ${VERSION}`)
  }

  close(): void {
    this.db.close()
  }

  private run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...values).lastInsertRowid)
  }

  private together(work: () => void): void {
    this.db.exec('BEGIN')
    try {
      work()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  // Sessions

  open(one: Sample, start: number, end: number, offset: number, day: string): number {
    return this.run(
      'INSERT INTO sessions (start, end, offset, day, app, app_id, title, address, site, hidden) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      start, end, offset, day, one.app, one.appId, one.title, one.address, one.site, one.hidden ? 1 : 0)
  }

  extend(id: number, end: number): void {
    this.run('UPDATE sessions SET end = ? WHERE id = ?', end, id)
  }

  trim(at: number): void {
    this.together(() => {
      this.run('DELETE FROM sessions WHERE start >= ?', at)
      this.run('UPDATE sessions SET end = ? WHERE end > ?', at, at)
    })
  }

  sessions(fromDay: string, toDay = fromDay): Session[] {
    return this.db.prepare('SELECT * FROM sessions WHERE day BETWEEN ? AND ? AND end > start ORDER BY start, id')
      .all(fromDay, toDay).map(toSession)
  }

  firstDay(): string | null {
    return (this.db.prepare('SELECT min(day) AS day FROM sessions').get()?.day as string | null) ?? null
  }

  // Apps: names and icons

  noteApp(appId: string, name: string, path: string): void {
    this.run('INSERT INTO apps VALUES (?, ?, ?) ON CONFLICT (app_id) DO UPDATE SET name = excluded.name, path = excluded.path', appId, name, path)
  }

  appPath(appId: string): string | null {
    return (this.db.prepare('SELECT path FROM apps WHERE app_id = ?').get(appId)?.path as string | undefined) ?? null
  }

  apps(): { appId: string; name: string }[] {
    return this.db.prepare('SELECT app_id, name FROM apps ORDER BY name COLLATE NOCASE').all()
      .map((row) => ({ appId: row.app_id as string, name: row.name as string }))
  }

  // Corrections

  edits(): Edits {
    const edits: Edits = {
      names: new Map(), categories: new Map(), aiNames: new Map(), cuts: new Set(), joins: new Set(),
      lessons: this.db.prepare('SELECT * FROM lessons ORDER BY id DESC').all().map((row): Lesson => ({
        anchor: row.anchor as string, words: JSON.parse(row.words as string) as string[],
        name: row.name as string | null, category: isCategory(row.category) ? row.category : null,
      })),
    }
    for (const row of this.db.prepare('SELECT * FROM edits').all()) {
      const [session, value] = [row.session as number, row.value as string]
      switch (row.kind as EditKind) {
        case 'name': edits.names.set(session, value); break
        case 'category': if (isCategory(value)) edits.categories.set(session, value); break
        case 'ai': edits.aiNames.set(session, JSON.parse(value) as { name: string; category: Category }); break
        case 'cut': edits.cuts.add(session); break
        case 'join': edits.joins.add(session); break
      }
    }
    return edits
  }

  /** The last correction of a block counts, so older ones on its other sessions go. */
  setForBlock(kind: 'name' | 'category', sessions: number[], value: string, lesson: Lesson | null): void {
    this.together(() => {
      for (const id of sessions) this.run('DELETE FROM edits WHERE session = ? AND kind = ?', id, kind)
      this.run('INSERT INTO edits VALUES (?, ?, ?)', sessions[0]!, kind, value)
      if (!lesson) return
      const words = JSON.stringify(lesson.words)
      this.run(`DELETE FROM lessons WHERE anchor = ? AND words = ? AND ${kind} IS NOT NULL`, lesson.anchor, words)
      this.run('INSERT INTO lessons (anchor, words, name, category) VALUES (?, ?, ?, ?)', lesson.anchor, words, lesson.name, lesson.category)
    })
  }

  setAiName(session: number, name: string, category: Category): void {
    this.run("INSERT OR REPLACE INTO edits VALUES (?, 'ai', ?)", session, JSON.stringify({ name, category }))
  }

  setBorder(session: number, kind: 'cut' | 'join'): void {
    this.together(() => {
      this.run("DELETE FROM edits WHERE session = ? AND kind IN ('cut', 'join')", session)
      this.run("INSERT INTO edits VALUES (?, ?, '')", session, kind)
    })
  }

  // Deleting

  deleteSince(from: number): void {
    this.trim(from)
    this.shrink()
  }

  /** Whole days, so that the oldest day is never half there. */
  deleteBefore(day: string): void {
    this.run('DELETE FROM sessions WHERE day < ?', day)
  }

  deleteEverything(): void {
    this.together(() => {
      for (const table of ['edits', 'sessions', 'lessons', 'apps']) this.db.exec(`DELETE FROM ${table}`)
    })
    this.shrink()
  }

  /** Takes names and addresses out of what is stored already. */
  hideExcluded({ excludedApps, excludedSites }: Exclusions): void {
    const kinds = this.db.prepare('SELECT DISTINCT app, app_id, site FROM sessions WHERE hidden = 0').all()
    this.together(() => {
      for (const { app, app_id: appId, site } of kinds as { app: string; app_id: string; site: string | null }[]) {
        const out = isAppExcluded(app, appId, excludedApps) || (site !== null && isSiteExcluded(site, excludedSites))
        if (!out) continue
        this.run(`DELETE FROM edits WHERE kind IN ('name', 'ai') AND session IN
          (SELECT id FROM sessions WHERE app = ? AND app_id = ? AND site IS ?)`, app, appId, site)
        this.run(`UPDATE sessions SET app = 'Hidden', app_id = '', title = NULL, address = NULL, site = NULL, hidden = 1
          WHERE app = ? AND app_id = ? AND site IS ?`, app, appId, site)
      }
    })
    this.shrink()
  }

  private dropCopy(): void {
    rmSync(this.copy, { force: true })
  }

  /** Deleted text must also leave the file, its log and the copy. */
  private shrink(): void {
    this.dropCopy()
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE)')
  }

  // Recorded tasks. What they hold is known in recordings.ts

  addRecording(data: string): number {
    return this.run('INSERT INTO recordings (data) VALUES (?)', data)
  }

  saveRecording(id: number, data: string): void {
    this.run('UPDATE recordings SET data = ? WHERE id = ?', data, id)
  }

  recording(id: number): string | null {
    return (this.db.prepare('SELECT data FROM recordings WHERE id = ?').get(id)?.data as string | undefined) ?? null
  }

  recordingIds(): number[] {
    return this.db.prepare('SELECT id FROM recordings ORDER BY id DESC').all().map(({ id }) => id as number)
  }

  deleteRecording(id: number): void {
    this.run('DELETE FROM recordings WHERE id = ?', id)
  }

  // Settings

  setting(key: string): unknown {
    const value = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value
    return typeof value === 'string' ? JSON.parse(value) : undefined
  }

  setSetting(key: string, value: unknown): void {
    this.run('INSERT OR REPLACE INTO settings VALUES (?, ?)', key, JSON.stringify(value))
  }
}

export const PICTURE_DAYS = [1, 7, 30] as const
export const DAYS_KEPT = [30, 90, 0] as const // 0 is forever
export const oldestKept = (now: number, days: number): number => now - days * DAY
