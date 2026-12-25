import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Reading } from '../../src/main/probe'
import { Recorder } from '../../src/main/recorder'
import { Store } from '../../src/main/store'
import { MONDAY } from './build'

let folder: string
let store: Store
let recorder: Recorder
let now: number
let idle: number
let front: () => Promise<Reading>
const word: Reading = { titles: true, window: { app: 'Word', appId: 'w', path: '/w', title: 'Offer', url: null, browser: false, privateWindow: null } }

const make = (): Recorder => new Recorder({
  store, now: () => now, offset: () => 0, idleSeconds: () => idle, exclusions: () => ({ excludedApps: ['Diary'], excludedSites: [] }),
  changed: () => undefined, ignored: ['login'],
  probe: { read: () => front(), askBrowser: () => Promise.resolve('granted'), checkBrowser: () => Promise.resolve('granted'), close: () => undefined },
})
const ticks = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i++) { await recorder.tick().catch(() => (recorder as unknown as { failed(): void }).failed()); now += 2000 }
}
const seconds = (): number[] => store.sessions('2026-03-02').map(({ start, end }) => (end - start) / 1000)

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'worktrace-'))
  store = new Store(folder)
  ;[now, idle, front] = [MONDAY, 0, () => Promise.resolve(word)]
  recorder = make()
})
afterEach(() => { store.close(); rmSync(folder, { recursive: true }) })

describe('Recorder', () => {
  it('records nothing before Start and after Pause', async () => {
    await ticks(5)
    expect(seconds()).toEqual([])
    recorder.start()
    await ticks(6)
    recorder.stop()
    await ticks(6)
    expect(seconds()).toEqual([10])
  })
  it('stores each tick, so a crash loses at most one', async () => {
    recorder.start()
    await ticks(6)
    recorder = make() // the old one ended without a word
    expect(recorder.status).toBe('on')
    now += 60_000
    await ticks(3)
    expect(seconds()).toEqual([10, 4])
  })
  it('takes the idle time off again', async () => {
    recorder.start()
    await ticks(100)
    idle = 180
    await ticks(3)
    expect(recorder.away).toBe('idle')
    expect(seconds()).toEqual([20])
    idle = 0
    await ticks(3)
    expect(recorder.away).toBeNull()
    expect(seconds()).toEqual([20, 4])
  })
  it('stops for lock and sleep, also if an answer was on its way', async () => {
    recorder.start()
    await ticks(3)
    let answer!: (reading: Reading) => void
    front = () => new Promise((resolve) => { answer = resolve })
    const tick = recorder.tick()
    recorder.setAway('locked')
    answer(word)
    await tick
    await ticks(5)
    expect(seconds()).toEqual([4])
  })
  it('starts again after the hour of a pause', async () => {
    recorder.pauseForAnHour()
    await ticks(3)
    expect(seconds()).toEqual([])
    now += 3600_000
    await ticks(3)
    expect(recorder.status).toBe('on')
    expect(seconds()).toEqual([4])
  })
  it('goes on after a failure of the helper and says so', async () => {
    recorder.start()
    front = () => Promise.reject(new Error('gone'))
    await ticks(3)
    expect(recorder.failing).toBe(true)
    front = () => Promise.resolve(word)
    await ticks(3)
    expect(recorder.failing).toBe(false)
    expect(seconds()).toEqual([4])
  })
  it('writes no name of an excluded app anywhere', async () => {
    recorder.start()
    front = () => Promise.resolve({ titles: true, window: { ...word.window!, app: 'Diary', appId: 'd' } })
    await ticks(3)
    expect(store.sessions('2026-03-02')[0]).toMatchObject({ app: 'Hidden', title: null })
    expect(store.apps()).toEqual([])
  })
  it('keeps each used browser with what can be seen of it', async () => {
    recorder.start()
    const chrome = { app: 'Chrome', appId: 'c', path: '/c', title: null, url: null, browser: true, privateWindow: null }
    front = () => Promise.resolve({ titles: false, automation: 'open', window: chrome })
    await ticks(2)
    front = () => Promise.resolve({ titles: false, automation: 'denied', window: { ...chrome, app: 'Brave', appId: 'b' } })
    await ticks(2)
    expect(recorder.browsers).toEqual([
      { appId: 'c', name: 'Chrome', access: 'open', visible: null }, { appId: 'b', name: 'Brave', access: 'denied', visible: null },
    ])
    // Accessibility is on now, but shows no page of this browser.
    front = () => Promise.resolve({ titles: true, automation: 'open', window: chrome })
    await ticks(3)
    expect(recorder.browsers[0]!.visible).toBe(false)
    front = () => Promise.resolve({ titles: true, automation: 'open', window: { ...chrome, title: 'Orders', url: 'https://shop.example/orders', privateWindow: false } })
    await ticks(1)
    expect(recorder.browsers[0]!.visible).toBe(true)
    // One odd window does not take it back.
    front = () => Promise.resolve({ titles: true, automation: 'open', window: chrome })
    await ticks(5)
    expect(recorder.browsers[0]!.visible).toBe(true)
  })
  it('asks for one named browser', async () => {
    recorder.start()
    front = () => Promise.resolve({ titles: false, automation: 'open', window: { app: 'Chrome', appId: 'c', path: '/c', title: null, url: null, browser: true, privateWindow: null } })
    await ticks(1)
    await recorder.askBrowser('unknown')
    expect(recorder.browsers[0]!.access).toBe('open')
    await recorder.askBrowser('c')
    expect(recorder.browsers[0]!.access).toBe('granted')
  })
  it('ignores the login window', async () => {
    recorder.start()
    front = () => Promise.resolve({ titles: true, window: { ...word.window!, appId: 'login' } })
    await ticks(3)
    expect(seconds()).toEqual([])
  })
})
