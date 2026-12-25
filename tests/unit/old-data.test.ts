import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { takeOldData } from '../../src/main/old-data'
import { FILE, Store } from '../../src/main/store'

let root: string
let old: DatabaseSync
const oldFolder = (): string => join(root, 'old')
const folder = (): string => join(root, 'new')

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'binom-'))
  new Store(oldFolder()).close()
  // As the old app left it: its file name, version 1, no recordings, and rows still in the log.
  const { renameSync } = await import('node:fs')
  renameSync(join(oldFolder(), FILE), join(oldFolder(), 'worktrace.sqlite'))
  old = new DatabaseSync(join(oldFolder(), 'worktrace.sqlite'))
  old.exec(`DROP TABLE recordings; PRAGMA user_version = 1; PRAGMA journal_mode = WAL;
    INSERT INTO sessions (start, end, offset, day, app, app_id, title, address, site, hidden) VALUES (1000, 2000, 0, '2026-03-02', 'Word', 'w', 'Offer', NULL, NULL, 0);
    INSERT INTO settings VALUES ('welcomed', 'true')`)
})
afterEach(() => { old.close(); rmSync(root, { recursive: true }) })

it('copies the data of the old name while the old app may still have it open, and only reads there', () => {
  const before = readFileSync(join(oldFolder(), 'worktrace.sqlite'))
  expect(takeOldData(oldFolder(), folder(), FILE)).toBe(true)
  expect(statSync(join(folder(), FILE)).mode & 0o777).toBe(0o600)
  const store = new Store(folder())
  expect(store.sessions('2026-03-02')).toMatchObject([{ title: 'Offer' }])
  expect(store.setting('welcomed')).toBe(true)
  store.close()
  expect(readFileSync(join(oldFolder(), 'worktrace.sqlite')).equals(before)).toBe(true)
  expect(old.prepare('SELECT count(*) AS n FROM sessions').get()!.n).toBe(1)
})
it('never touches data that is there already', () => {
  const store = new Store(folder())
  expect(takeOldData(oldFolder(), folder(), FILE)).toBe(false)
  expect(store.sessions('2026-03-02')).toEqual([])
  store.close()
})
it('does nothing without old data, and leaves no half copy when the old file is broken', async () => {
  expect(takeOldData(join(root, 'none'), folder(), FILE)).toBe(false)
  expect(existsSync(folder())).toBe(false)
  const { mkdirSync, writeFileSync } = await import('node:fs')
  mkdirSync(join(root, 'broken'))
  writeFileSync(join(root, 'broken/worktrace.sqlite'), 'not a database, only some text that is long enough')
  expect(() => takeOldData(join(root, 'broken'), folder(), FILE)).toThrow()
  expect(readdirSync(folder())).toEqual([])
})
