import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { HOUR } from '../../src/core/time'
import { AiNames, readAnswer } from '../../src/main/ai'
import { Journal } from '../../src/main/journal'
import { Store } from '../../src/main/store'
import { MONDAY, sessions } from './build'

let folder: string
let store: Store
let journal: Journal
let asked: string[]
let answer: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'binom-'))
  store = new Store(folder)
  journal = new Journal(store)
  asked = []
})
afterEach(() => { store.close(); rmSync(folder, { recursive: true }) })
const ai = (mayGoOn = true): AiNames => new AiNames(store, journal, { name: 'x', isReady: true, ask: ({ user }) => { asked.push(user); return Promise.resolve(answer) } }, () => mayGoOn)
const fill = (): void => {
  for (const one of sessions([[10, 'Word', 'Offer Lindner'], [20, 'Hidden'], [10, 'Figma', 'Poster']])) {
    store.open(one, one.start, one.end, one.offset, one.day)
  }
}

it('names finished blocks and asks nothing about hidden time', async () => {
  fill()
  answer = '{"name":"Offer for Lindner","category":"Admin"}'
  expect(await ai().improve('2026-03-02', MONDAY + 5 * HOUR)).toBe(2)
  expect(asked).toHaveLength(2)
  expect(asked.join()).not.toContain('Hidden')
  expect(journal.day('2026-03-02').blocks[0]).toMatchObject({ name: 'Offer for Lindner', nameFrom: 'ai', category: 'Admin' })
})
it('leaves blocks alone that can still grow', async () => {
  fill()
  answer = '{"name":"Offer for Lindner","category":"Admin"}'
  expect(await ai().improve('2026-03-02', MONDAY + HOUR / 2)).toBe(1)
})
it('keeps the name of the rule after a bad answer', async () => {
  fill()
  answer = 'Sure! Here is a name'
  expect(await ai().improve('2026-03-02', MONDAY + 5 * HOUR)).toBe(0)
  expect(journal.day('2026-03-02').blocks[0]).toMatchObject({ name: 'Offer Lindner', nameFrom: 'rule' })
})
it('stops when the computer is used again or runs on its battery', async () => {
  fill()
  answer = '{"name":"Offer for Lindner","category":"Admin"}'
  expect(await ai(false).improve('2026-03-02', MONDAY + 5 * HOUR)).toBe(0)
  expect(asked).toEqual([])
})
it('checks each answer', () => {
  expect(readAnswer('{"name":"Weekly report","category":"Admin"}')).toEqual({ name: 'Weekly report', category: 'Admin' })
  for (const bad of ['{"name":"x","category":"Admin"}', '{"name":"Weekly report","category":"Fun"}', '[]', 'null',
    `{"name":"${'word '.repeat(20)}","category":"Admin"}`]) expect(readAnswer(bad)).toBeNull()
})
