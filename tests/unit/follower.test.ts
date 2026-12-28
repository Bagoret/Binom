import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Picture, TaskEvent } from '../../src/core/steps'
import { HOUR, MINUTE, SECOND } from '../../src/core/time'
import { Follower } from '../../src/main/follower'
import type { LocalAi, Question } from '../../src/main/local-ai'
import { Looker } from '../../src/main/looker'
import { Recordings } from '../../src/main/recordings'
import { Store } from '../../src/main/store'
import type { Watcher } from '../../src/main/watcher'

const window = (site: string, title = 'Orders') => ({ app: 'Google Chrome', appId: 'c', path: '/c', title, url: `https://${site}/x`, browser: true, privateWindow: false as boolean | null })
const click = (name: string | null, site = 'shop.example', more: Partial<TaskEvent> = {}): TaskEvent => ({ what: 'click', at: 1, window: window(site), element: { role: 'AXButton', name, secure: false }, secureFocus: false, ...more })

class FakeWatcher implements Watcher {
  send!: (event: TaskEvent, number: number) => void
  end!: (reason: string) => void
  runs = 0
  isRunning = false
  shotTime = 0
  start(onEvent: (event: TaskEvent, number: number) => void, onEnd: (reason: string) => void): Promise<void> {
    ;[this.send, this.end, this.isRunning] = [onEvent, onEnd, true]
    this.runs++
    return Promise.resolve()
  }
  compare(): Promise<null> { return Promise.resolve(null) }
  async shoot(_number: number, path: string): Promise<Omit<Picture, 'file' | 'version'> | null> {
    if (this.shotTime) await new Promise((resolve) => { setTimeout(resolve, this.shotTime) })
    writeFileSync(path, 'x'.repeat(1000))
    return { width: 10, height: 10, mark: null }
  }
  stop(): Promise<void> { this.isRunning = false; return Promise.resolve() }
}
let folder: string
let store: Store
let recordings: Recordings
let watcher: FakeWatcher
let follower: Follower
let now: number
let rules = { excludedApps: [] as string[], excludedSites: [] as string[] }
const settle = (ms = 10): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })
const work = async (...events: TaskEvent[]): Promise<void> => { for (const event of events) { now += 5 * SECOND; watcher.send(event, 1) } await settle() }
const seen = () => recordings.seen(0, 1e15)

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'binom-'))
  store = new Store(folder)
  recordings = new Recordings(store, folder)
  watcher = new FakeWatcher()
  now = 1e12
  rules = { excludedApps: [], excludedSites: [] }
  follower = new Follower({ recordings, watcher, now: () => now, exclusions: () => rules, mayTakePictures: () => true, changed: () => undefined })
  await follower.follow(true)
})
afterEach(() => { store.close(); rmSync(folder, { recursive: true }) })

const ORDER = [click('New order'), click('Gift'), click('Save order')]
const MAIL = [click('Reply', 'mail.example'), click('Text', 'mail.example'), click('Send', 'mail.example')]

it('cuts normal work into tasks, with steps and pictures', async () => {
  await work(...ORDER, ...MAIL)
  expect(seen().map(({ steps, looked, did }) => [steps, looked, did])).toEqual([[3, 'waiting', 'Worked in shop.example']])
  await follower.follow(false)
  expect(seen()).toHaveLength(2)
  expect(watcher.isRunning).toBe(false)
  expect(recordings.get(seen()[0]!.id)!.steps.every(({ picture }) => picture)).toBe(true)
})
it('ends a task after five minutes, and keeps what came up last as its result', async () => {
  await work(...ORDER)
  now += 3 * SECOND
  follower.tick({ app: 'Google Chrome', appId: 'c', title: 'Order saved', address: null, site: 'shop.example', hidden: false })
  now += 5 * MINUTE
  follower.tick(null)
  await settle()
  expect(recordings.get(seen()[0]!.id)!.end).toEqual({ app: 'Google Chrome', site: 'shop.example', title: 'Order saved' })
})
it('drops short bits, and takes nothing while it is off', async () => {
  await work(click('A'))
  await follower.follow(false)
  await work(...ORDER)
  expect(recordings.list()).toEqual([])
})
it('waits for the last picture when it is turned off', async () => {
  watcher.shotTime = 50
  await work(...ORDER)
  await follower.follow(false)
  expect(recordings.get(seen()[0]!.id)!.steps.at(-1)!.picture).not.toBeNull()
})
it('takes no names or pictures of excluded sites, private windows and passwords', async () => {
  rules.excludedSites = ['bank.example']
  await work(...ORDER, click('Transfer', 'bank.example'), click('X', 'y.example', { window: { ...window('y.example'), privateWindow: true } }), click('Secret', 'shop.example', { element: { role: 'AXTextField', name: 'Password', secure: true } }))
  await follower.follow(false)
  const { steps, id } = recordings.get(seen()[0]!.id)!
  expect(JSON.stringify(steps)).not.toMatch(/bank|Transfer|y\.example/)
  expect(steps.filter(({ picture }) => picture)).toHaveLength(3)
  expect(existsSync(join(recordings.folder(id), '4.jpg'))).toBe(false)
})
it('starts again by itself when the helper ends', async () => {
  await work(...ORDER)
  watcher.end('The helper for recording ended.')
  await settle()
  expect(follower).toMatchObject({ isLooking: false, problem: 'The helper for recording ended.' })
  await follower.follow(true)
  expect(watcher.runs).toBe(1) // not at once
  now += 11 * SECOND
  await follower.follow(true)
  expect(follower).toMatchObject({ isLooking: true, problem: null })
  expect(seen()).toHaveLength(1)
})
it('keeps a task that a crash cut off, and shows only made SOPs in their list', async () => {
  await work(...ORDER)
  const again = new Recordings(store, folder)
  expect(again.seen(0, 1e15)).toMatchObject([{ state: 'seen', looked: 'waiting', steps: 3 }])
  again.writeFacts(again.waiting()[0]!)
  expect(again.list()).toMatchObject([{ state: 'draft' }])
  expect(again.waiting()).toEqual([])
})
it('finds the same task again, and the SOP says what is not always done', async () => {
  await work(...ORDER, ...MAIL, click('New order'), click('Save order'), ...MAIL)
  await follower.follow(false)
  const orders = seen().filter(({ apps, did }) => apps.length && did.includes('shop'))
  expect(orders.map(({ times }) => times)).toEqual([2, 2])
  recordings.writeFacts(orders[1]!.id)
  expect(recordings.get(orders[1]!.id)!.sop!.steps.map(({ note }) => note)).toEqual(['', 'Not always needed: done in 1 of 2 recordings.', ''])
})
it('deletes old tasks, old pictures and too many pictures, but nothing of an SOP', async () => {
  await work(...ORDER, ...MAIL, ...ORDER)
  await follower.follow(false)
  const [last, mail, first] = seen().map(({ id }) => id) as [number, number, number]
  recordings.writeFacts(mail)
  const pictures = (id: number): number => recordings.get(id)!.steps.filter(({ picture }) => picture).length
  recordings.tidy(0, 0, 4000)
  expect([last, mail, first].map(pictures)).toEqual([3, 3, 0])
  recordings.tidy(0, now + 1, 1e9)
  expect([last, mail].map(pictures)).toEqual([0, 3])
  recordings.tidy(now + HOUR, 0, 1e9)
  expect(seen().map(({ id }) => id)).toEqual([mail])
})
it('deletes what is excluded later, and the last hour', async () => {
  await work(...ORDER, ...MAIL)
  await follower.follow(false)
  recordings.removeSeenWith({ excludedApps: [], excludedSites: ['mail.example'] })
  expect(seen()).toHaveLength(1)
  recordings.removeSeenSince(now - HOUR)
  expect(seen()).toEqual([])
})

// The local AI

let asked: Question[]
let mayGoOn: boolean
let isReady: boolean
let answer: (question: Question) => string
const looker = (): Looker => new Looker(recordings, { name: 'Small', get isReady() { return isReady }, ask: (question) => { asked.push(question); return Promise.resolve(answer(question)) } } satisfies LocalAi,
  () => Buffer.from('jpeg'), () => Promise.resolve(mayGoOn), () => undefined)
beforeEach(() => {
  ;[asked, mayGoOn, isReady] = [[], true, true]
  answer = ({ jpeg }) => (jpeg ? '{"name":"Print","shows":"A list of orders"}' : '{"did":"Entered an order in the shop.","goal":"","result":"","unsure":null}')
})
it('looks at key pictures, then tells the story', async () => {
  await work(click('New order'), click(null), click('Save order'))
  await follower.follow(false)
  await looker().run()
  expect(asked.map(({ jpeg }) => !!jpeg)).toEqual([true, true, true, false])
  expect(seen()).toMatchObject([{ did: 'Entered an order in the shop', from: 'Small', looked: 'done' }])
  // The guess from the picture goes into the SOP, still marked as a guess.
  recordings.writeFacts(seen()[0]!.id)
  expect(recordings.get(seen()[0]!.id)!.sop!.steps[1]).toMatchObject({ isUnclear: true, guess: 'Print' })
})
it('rests between two questions when the user is back, and goes on where it was', async () => {
  await work(...ORDER)
  await follower.follow(false)
  const one = looker()
  answer = ({ jpeg }) => { mayGoOn = false; return jpeg ? '{"name":null,"shows":"x"}' : '{"did":"Did it"}' }
  await one.run()
  expect(asked).toHaveLength(1)
  one.now() // asked for it, so it does not wait
  await settle()
  expect(asked).toHaveLength(3)
  expect(seen()).toMatchObject([{ did: 'Did it' }])
})
it('gives up after two bad answers, and tries again only when asked', async () => {
  await work(...ORDER)
  await follower.follow(false)
  answer = ({ jpeg }) => (jpeg ? '{}' : 'Sure!')
  const one = looker()
  await one.run()
  expect(seen()).toMatchObject([{ looked: 'failed', did: 'Worked in shop.example' }])
  expect(asked).toHaveLength(4)
  answer = () => '{"did":"Entered an order"}'
  one.now()
  await settle()
  expect(seen()).toMatchObject([{ looked: 'done' }])
})
it('leaves alone what was deleted while it looked', async () => {
  await work(...ORDER)
  await follower.follow(false)
  answer = () => { recordings.removeAll(); return '{}' }
  await looker().run()
  expect(recordings.list()).toEqual([])
})
