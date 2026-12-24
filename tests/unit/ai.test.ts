import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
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
let server: Server
let asked: string[]
let answer: string
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'worktrace-'))
  store = new Store(folder)
  journal = new Journal(store)
  asked = []
  server = createServer((request, response) => {
    let body = ''
    request.on('data', (part) => { body += part })
    request.on('end', () => {
      if (request.url === '/api/tags') return response.end('{"models":[{"name":"embed-x"},{"name":"small"}]}')
      asked.push(body)
      return response.end(JSON.stringify({ message: { content: answer } }))
    })
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
})
afterEach(() => { server.close(); store.close(); rmSync(folder, { recursive: true }) })
const ai = (): AiNames => new AiNames(store, journal, `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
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
it('says plainly that nothing runs', async () => {
  expect(await new AiNames(store, journal, 'http://127.0.0.1:1').status()).toMatchObject({ available: false })
})
it('checks each answer', () => {
  expect(readAnswer('{"name":"Weekly report","category":"Admin"}')).toEqual({ name: 'Weekly report', category: 'Admin' })
  for (const bad of ['{"name":"x","category":"Admin"}', '{"name":"Weekly report","category":"Fun"}', '[]', 'null',
    `{"name":"${'word '.repeat(20)}","category":"Admin"}`]) expect(readAnswer(bad)).toBeNull()
})
