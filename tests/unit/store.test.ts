import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DAY, HOUR, MINUTE } from '../../src/core/time'
import { Journal } from '../../src/main/journal'
import { readSettings } from '../../src/main/settings'
import { Store } from '../../src/main/store'
import { MONDAY, sessions } from './build'

let folder: string
let store: Store
let journal: Journal
beforeEach(() => {
  folder = join(mkdtempSync(join(tmpdir(), 'binom-')), 'data')
  store = new Store(folder)
  journal = new Journal(store)
})
afterEach(() => {
  try { store.close() } catch { /* closed by the test */ }
  rmSync(join(folder, '..'), { recursive: true })
})
const fill = (parts: Parameters<typeof sessions>[0], start = MONDAY): number[] =>
  sessions(parts, start).map((one) => store.open(one, one.start, one.end, one.offset, one.day))
const TODAY = '2026-03-02'
const inFiles = (text: string): boolean => readdirSync(folder).some((file) => readFileSync(join(folder, file)).includes(text))

describe('Store', () => {
  it('keeps sessions after a restart, in files for this user only', () => {
    fill([[10, 'Word', 'Offer Lindner'], [5, 'Chrome', 'x', 'https://example.com/a?b']])
    const before = store.sessions(TODAY)
    if (process.platform !== 'win32') { // there the folder of the user is private already
      for (const file of readdirSync(folder)) expect(statSync(join(folder, file)).mode & 0o077, file).toBe(0)
      expect(statSync(folder).mode & 0o077).toBe(0)
    }
    store.close()
    store = new Store(folder)
    expect(store.sessions(TODAY)).toEqual(before)
    expect(before[1]).toMatchObject({ address: 'https://example.com/a', site: 'example.com' })
  })
  it('refuses data of a newer version', async () => {
    store.close()
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(join(folder, 'binom.sqlite'))
    db.exec('PRAGMA user_version = 99')
    db.close()
    expect(() => new Store(folder)).toThrow('newer')
  })
  it('deletes the last hour, also in the middle of a session, and from the file', () => {
    fill([[50, 'Word', 'Keep Lindner'], [40, 'Word', 'Topsecret Alpha'], [30, 'Word', 'Topsecret Beta']])
    store.deleteSince(MONDAY + 2 * HOUR - HOUR)
    expect(store.sessions(TODAY).map(({ title, end }) => [title, (end - MONDAY) / MINUTE])).toEqual([['Keep Lindner', 50], ['Topsecret Alpha', 60]])
    expect(inFiles('Topsecret Beta')).toBe(false)
  })
  it('deletes everything, from the file too', () => {
    const [id] = fill([[50, 'Word', 'Topsecret Alpha']])
    journal.rename(id!, TODAY, 'Topsecret name')
    store.noteApp('a', 'Topsecret app', '/x')
    store.deleteEverything()
    expect(store.sessions('2000-01-01', '2100-01-01')).toEqual([])
    expect(store.edits().lessons).toEqual([])
    expect(inFiles('Topsecret')).toBe(false)
  })
  it('deletes old days with their corrections', () => {
    const [id] = fill([[50, 'Word', 'Old']], MONDAY - 40 * DAY)
    fill([[50, 'Word', 'New']])
    store.setBorder(id!, 'cut')
    store.deleteBefore('2026-02-01')
    expect(store.firstDay()).toBe(TODAY)
    expect(store.edits().cuts.size).toBe(0)
  })
  it('takes names out of old sessions when an app or site is excluded later', () => {
    fill([[5, 'Diary', 'Topsecret'], [5, 'Chrome', 'Topsecret account', 'https://my.bank.example/x'], [5, 'Word', 'Offer']])
    store.hideExcluded({ excludedApps: ['test.diary'], excludedSites: ['bank.example'] })
    expect(store.sessions(TODAY).map(({ app, hidden, title }) => [app, hidden, title]))
      .toEqual([['Hidden', true, null], ['Hidden', true, null], ['Word', false, 'Offer']])
    expect(inFiles('Topsecret')).toBe(false)
  })
})

describe('Journal', () => {
  it('keeps corrections when the day goes on, and applies them to similar work', () => {
    const [id] = fill([[10, 'Word', 'Offer Lindner']])
    journal.rename(id!, TODAY, 'Offers')
    journal.recategorize(id!, TODAY, 'Admin')
    fill([[10, 'Word', 'Offer Lindner'], [30, '-'], [10, 'Figma', 'Poster']], MONDAY + 10 * MINUTE)
    fill([[10, 'Word', 'Offer Lindner']], MONDAY + DAY)
    expect(journal.day(TODAY).blocks.map(({ name, nameFrom, category }) => [name, nameFrom, category]))
      .toEqual([['Offers', 'you', 'Admin'], ['Poster', 'rule', 'Design']])
    expect(journal.day('2026-03-03').blocks[0]).toMatchObject({ name: 'Offers', nameFrom: 'remembered', category: 'Admin', categoryFrom: 'remembered' })
  })
  it('lets the last correction win', () => {
    const [id] = fill([[10, 'Word', 'Offer Lindner']])
    journal.rename(id!, TODAY, 'One')
    journal.rename(id!, TODAY, 'Two')
    expect(journal.day(TODAY).blocks[0]!.name).toBe('Two')
    expect(store.edits().lessons).toHaveLength(1)
  })
  it('merges into the block above and keeps its name', () => {
    const [, second] = fill([[10, 'Word', 'Offer Lindner'], [10, 'Figma', 'Poster']])
    journal.rename(second!, TODAY, 'Lower name')
    journal.mergeUp(second!, TODAY)
    expect(journal.day(TODAY).blocks.map(({ name }) => name)).toEqual(['Offer Lindner'])
  })
  it('splits at a session', () => {
    const ids = fill([[10, 'Word', 'Offer Lindner'], [10, 'Word', 'Offer Lindner two']])
    expect(journal.day(TODAY).blocks).toHaveLength(1)
    journal.split(ids[1]!)
    expect(journal.day(TODAY).blocks).toHaveLength(2)
    expect(journal.block(ids[1]!, TODAY)).toMatchObject({ id: ids[1], canMerge: true })
    expect(journal.block(999, TODAY)).toBeNull()
  })
})

describe('settings', () => {
  it('takes only what it knows', () => {
    expect(readSettings({ keepDays: 7, excludedSites: ['https://A.example/x', 'no'], excludedApps: [' x ', 3, ''], aiNames: 'yes', other: 1 }))
      .toEqual({ keepDays: 90, excludedSites: ['a.example'], excludedApps: ['x'], aiNames: false, openAtLogin: false, understand: false, keepPictures: 7 })
    expect(readSettings(null).keepDays).toBe(90)
    expect(readSettings({ keepDays: 0 }).keepDays).toBe(0)
  })
})
