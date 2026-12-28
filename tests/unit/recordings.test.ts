import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Picture, TaskEvent } from '../../src/core/steps'
import { cover } from '../../src/main/cover'
import { Recordings } from '../../src/main/recordings'
import { Store } from '../../src/main/store'
import { TaskRecorder } from '../../src/main/task-recorder'
import type { Watcher } from '../../src/main/watcher'

const shop = { app: 'Google Chrome', appId: 'com.google.Chrome', path: '/c', title: 'Orders', url: 'https://shop.example/orders', browser: true, privateWindow: false }
const click = (name: string, given: Partial<TaskEvent> = {}): TaskEvent => ({ what: 'click', at: 1, window: shop, element: { role: 'AXButton', name, secure: false }, secureFocus: false, ...given })

class FakeWatcher implements Watcher {
  send!: (event: TaskEvent, number: number) => void
  end!: (reason: string) => void
  shots: string[] = []
  isRunning = false
  start(onEvent: (event: TaskEvent, number: number) => void, onEnd: (reason: string) => void): Promise<void> {
    ;[this.send, this.end, this.isRunning] = [onEvent, onEnd, true]
    return Promise.resolve()
  }
  compare(): Promise<null> { return Promise.resolve(null) }
  shoot(_number: number, path: string): Promise<Omit<Picture, 'file' | 'version'> | null> {
    this.shots.push(path)
    writeFileSync(path, 'picture')
    return Promise.resolve({ width: 10, height: 10, mark: null })
  }
  stop(): Promise<void> { this.isRunning = false; return Promise.resolve() }
}

let folder: string
let store: Store
let recordings: Recordings
let watcher: FakeWatcher
let recorder: TaskRecorder
let now = 1000
let pictures = true
const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 5) })
const files = (id: number): string[] => (existsSync(recordings.folder(id)) ? readdirSync(recordings.folder(id)) : [])

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'binom-'))
  store = new Store(folder)
  recordings = new Recordings(store, folder)
  watcher = new FakeWatcher()
  ;[now, pictures] = [1000, true]
  recorder = new TaskRecorder({
    recordings, watcher, now: () => now, exclusions: () => ({ excludedApps: [], excludedSites: ['bank.example'] }), mayTakePictures: () => pictures,
    front: () => Promise.resolve({ app: 'Google Chrome', site: 'shop.example', title: 'Saved' }), changed: () => undefined,
  })
})
afterEach(() => { store.close(); rmSync(folder, { recursive: true }) })

describe('recording a task', () => {
  it('stores each step at once and ends in a review', async () => {
    const id = await recorder.start(' My task ')
    watcher.send(click('New'), 1)
    watcher.send(click('Save'), 2)
    await settle()
    expect(recordings.get(id)!.steps.map(({ element, picture }) => [element?.name, picture?.file])).toEqual([['New', '1.jpg'], ['Save', '2.jpg']])
    expect(statSync(recordings.folder(id)).mode & 0o777).toBe(0o700)
    now = 61_000
    await recorder.stop()
    expect(recordings.get(id)).toMatchObject({ name: 'My task', state: 'review', ended: 61_000, end: { title: 'Saved' } })
    expect(watcher.isRunning).toBe(false)
    expect(recorder.state()).toBeNull()
  })
  it('takes no picture of excluded sites, and none without the permission', async () => {
    const id = await recorder.start('')
    watcher.send(click('Pay', { window: { ...shop, url: 'https://bank.example/pay' } }), 1)
    pictures = false
    watcher.send(click('New'), 2)
    await settle()
    expect(watcher.shots).toEqual([])
    expect(JSON.stringify(recordings.get(id))).not.toMatch(/bank|Pay/)
  })
  it('records nothing in a pause, and time stands still', async () => {
    const id = await recorder.start('')
    now += 5000
    recorder.pause(true)
    now += 60_000
    watcher.send(click('Private'), 1)
    expect(recorder.state()).toMatchObject({ isPaused: true, elapsed: 5000, steps: 0 })
    recorder.pause(false)
    now += 1000
    recorder.note('  Check the address ')
    expect(recorder.state()).toMatchObject({ isPaused: false, elapsed: 6000, steps: 1 })
    expect(recordings.get(id)!.steps[0]).toMatchObject({ kind: 'note', note: 'Check the address' })
  })
  it('leaves nothing behind when no step was recorded', async () => {
    await recorder.start('')
    expect(await recorder.stop()).toBeNull()
    expect(recordings.list()).toEqual([])
  })
  it('deletes a picture whose step was gone when it came', async () => {
    const id = await recorder.start('')
    let done!: () => void
    watcher.shoot = (_number, path) => new Promise((resolve) => { done = () => { writeFileSync(path, 'x'); resolve({ width: 1, height: 1, mark: null }) } })
    watcher.send(click('New'), 1)
    recordings.change(id, (one) => { one.steps = [] })
    done()
    await settle()
    expect(files(id)).toEqual([])
  })
  it('keeps the first picture of a step when a second one fails', async () => {
    const id = await recorder.start('')
    const field = { role: 'AXTextField', name: 'Customer', secure: false }
    watcher.send(click('', { element: field }), 1)
    await settle()
    watcher.shoot = () => Promise.resolve(null)
    watcher.send(click('', { what: 'typing', element: field }), 2)
    await settle()
    expect(recordings.get(id)!.steps).toMatchObject([{ kind: 'type', picture: { file: '1.jpg' } }])
    expect(files(id)).toEqual(['1.jpg'])
  })
  it('waits for the last picture when stopped right after a click', async () => {
    const id = await recorder.start('')
    let done!: () => void
    watcher.shoot = (_number, path) => new Promise((resolve) => {
      done = () => { if (watcher.isRunning) writeFileSync(path, 'x'); resolve(watcher.isRunning ? { width: 1, height: 1, mark: null } : null) }
    })
    watcher.send(click('Save'), 1)
    const stopped = recorder.stop()
    watcher.send(click('Too late'), 2)
    await settle()
    done()
    expect(await stopped).toBe(id)
    expect(recordings.get(id)!.steps).toHaveLength(1)
    expect(recordings.get(id)!.steps[0]!.picture).toMatchObject({ file: '1.jpg' })
  })
  it('keeps the steps when the helper ends, and says why', async () => {
    const id = await recorder.start('')
    watcher.send(click('New'), 1)
    watcher.end('Accessibility is off')
    await settle()
    expect(recorder.state()).toBeNull()
    expect(recordings.get(id)!.state).toBe('review')
    expect(recorder.problem).toBe('Accessibility is off')
  })
  it('turns a recording that a crash cut off into a review', async () => {
    const id = await recorder.start('')
    watcher.send(click('New'), 1)
    await settle()
    recordings = new Recordings(store, folder)
    expect(recordings.get(id)!.state).toBe('review')
  })
})

describe('stored recordings', () => {
  const make = async (): Promise<number> => {
    const id = await recorder.start('')
    watcher.send(click('New'), 1)
    watcher.send(click('Save'), 2)
    await settle()
    await recorder.stop()
    return id
  }
  it('lose a picture with its step, and the folder with the recording', async () => {
    const id = await make()
    recordings.removeStep(id, 1)
    expect(files(id)).toEqual(['2.jpg'])
    recordings.removePictures(id, 2)
    expect(files(id)).toEqual([])
    expect(recordings.get(id)!.steps[0]!.picture).toBeNull()
    recordings.remove(id)
    expect(existsSync(recordings.folder(id))).toBe(false)
  })
  it('keep an SOP in step with its recording', async () => {
    const id = await make()
    recordings.writeFacts(id)
    expect(recordings.get(id)).toMatchObject({ state: 'draft', sop: { steps: [{ id: 1 }, { id: 2 }] } })
    const sop = recordings.get(id)!.sop!
    expect(recordings.saveSop(id, { ...sop, title: 'Better', isApproved: true })).toBe(true)
    expect(recordings.list()[0]).toMatchObject({ title: 'Better', state: 'approved', steps: 2 })
    expect(recordings.saveSop(id, { title: 1 })).toBe(false)
  })
  it('all go with "Delete everything"', async () => {
    const id = await make()
    recordings.removeAll()
    expect(existsSync(recordings.folder(id))).toBe(false)
    expect(recordings.list()).toEqual([])
  })
})

describe('moving older data forward', () => {
  it('keeps all rows and saves a copy first, which goes with the data', () => {
    const old = mkdtempSync(join(tmpdir(), 'binom-'))
    const db = new DatabaseSync(join(old, 'binom.sqlite'))
    db.exec(`CREATE TABLE sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, start INTEGER NOT NULL, end INTEGER NOT NULL, offset INTEGER NOT NULL, day TEXT NOT NULL,
      app TEXT NOT NULL, app_id TEXT NOT NULL, title TEXT, address TEXT, site TEXT, hidden INTEGER NOT NULL) STRICT;
      INSERT INTO sessions VALUES (1, 1000, 2000, 0, '2026-03-02', 'Word', 'w', 'Offer', NULL, NULL, 0); PRAGMA user_version = 1`)
    db.close()
    const next = new Store(old)
    expect(next.sessions('2026-03-02')).toHaveLength(1)
    const copy = readdirSync(old).find((file) => file.includes('before'))!
    expect(statSync(join(old, copy)).mode & 0o777).toBe(0o600)
    next.close()
    const again = new Store(old)
    expect(readdirSync(old).filter((file) => file.includes('before'))).toHaveLength(1)
    again.deleteEverything()
    expect(readdirSync(old).some((file) => file.includes('before'))).toBe(false)
    again.close()
    rmSync(old, { recursive: true })
  })
})

it('covers an area so that nothing of it is left', () => {
  const [width, height] = [40, 20]
  const pixels = Buffer.alloc(width * height * 4)
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7919) % 256
  const before = Buffer.from(pixels)
  cover(pixels, width, height, { x: 0.25, y: 0, w: 0.5, h: 0.5 })
  const at = (buffer: Buffer, x: number, y: number): number => buffer.readUInt32LE((y * width + x) * 4)
  const inside = new Set<number>()
  for (let y = 0; y < 10; y++) for (let x = 10; x < 30; x++) inside.add(at(pixels, x, y))
  expect(inside.size).toBe(1)
  expect(at(pixels, 9, 0)).toBe(at(before, 9, 0))
  expect(at(pixels, 10, 10)).toBe(at(before, 10, 10))
  // Out of the picture must not break anything.
  expect(() => { cover(pixels, width, height, { x: 0.9, y: 0.9, w: 5, h: 5 }) }).not.toThrow()
})
