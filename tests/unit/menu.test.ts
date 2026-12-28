import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { follow, followAlone, menuAction, menuCheck, type ClickFacts, type Compared, type Line, type OpenMenu, type Outcome } from '../../src/core/menu'
import { handOver } from '../../src/core/replay'
import { buildSop, sopHtml, sopMarkdown } from '../../src/core/sop-doc'
import { addEvent, closeUp, type Step, type TaskEvent } from '../../src/core/steps'
import { spotlight } from '../../src/main/cover'
import { Recordings } from '../../src/main/recordings'
import { StepLog } from '../../src/main/step-log'
import { Store } from '../../src/main/store'
import type { Watcher } from '../../src/main/watcher'

const step = (id: number, name: string | null, role = 'AXStaticText', more: Partial<Step> = {}): Step => ({
  id, at: id * 1000, kind: 'click', app: 'Google Chrome', appId: 'com.google.Chrome', site: 'shop.example', address: 'https://shop.example/', title: 'Campaigns',
  element: { role, name }, key: null, scrolled: false, note: null, varies: false, picture: null, ...more,
})
const facts = (y: number, more: Partial<ClickFacts> = {}): ClickFacts => ({ value: null, menu: null, point: { x: 250, y }, frame: { x: 220, y: y - 10, w: 120, h: 20 }, size: { w: 900, h: 700 }, ...more })
const line = (text: string, x: number, y: number, told = true, h = 14): Line => ({ text, told, confidence: 1, area: { x, y: y - h / 2, w: text.length * 8, h } })
const seen = (more: Partial<Compared>): Compared => ({
  region: { x: 220, y: 170, w: 240, h: 160 }, inside: true, gone: true, change: 'none', value: null, pictures: true, menu: [],
  before: [line('Campaigns', 220, 80, true, 24), line('Date range', 220, 122), line('Last 7 days', 232, 150)], after: [line('Date range', 220, 122), line('Last month', 232, 150)], ...more,
})
const opened = (name: string | null, more: Partial<ClickFacts> = {}, role?: string): OpenMenu => ({ step: step(1, name, role), facts: facts(150, more), first: null, picks: [], options: [] })
const words = (found: Outcome): string => (found.is === 'chosen' ? menuAction(found.menu) : found.is)

it('takes the text of a plain list as its value, not as its name', () => {
  const found = follow(opened('Last 7 days'), step(2, 'Last month'), facts(290), seen({}))
  expect(words(found)).toBe('change "Date range" from "Last 7 days" to "Last month"')
  expect(found.is === 'chosen' && menuCheck(found.menu)).toBe('Please check: "Date range" was read from the picture.')
})

it('never takes the ticked value of a list for its certain name', () => {
  // German multi-select without markup: the new text of the list was not recognised as belonging to it.
  const before = [line('Länder', 220, 122), line('Österreich', 233, 150)]
  const list = opened('Österreich', { frame: { x: 233, y: 141, w: 72, h: 18 }, point: { x: 280, y: 151 } })
  const run = (lines: Line[]): Outcome => {
    const ticked = follow(list, step(2, '☐ Dänemark'), facts(225), seen({ before: lines, after: [], gone: false, change: 'row' }))
    if (ticked.is !== 'open') throw new Error(ticked.is)
    return follow(ticked.menu, step(3, 'Übernehmen'), facts(294), seen({ before: lines, after: [], change: 'none' }))
  }
  const found = run(before)
  expect(words(found)).toBe('in the list "Länder", click "Dänemark", then "Übernehmen"')
  expect(found.is === 'chosen' && menuCheck(found.menu)).toContain('"Länder"')
  // Read a little differently from the picture than the app tells it
  expect(words(run([before[0]!, line('Osterreich', 233, 150, false)]))).toBe('in the list "Länder", click "Dänemark", then "Übernehmen"')
  expect(words(run(before.slice(1)))).toBe('in the marked list, click "Dänemark", then "Übernehmen"')
})

it('is sure of a name only if a button keeps it after the choice', () => {
  const found = (role: string, after: string): boolean | undefined => {
    const one = follow(opened('More actions', {}, role), step(2, 'Duplicate'), facts(290), seen({ before: [line('More actions', 232, 150)], after: [line(after, 232, 150)] }))
    return one.is === 'chosen' ? one.menu.control?.sure : undefined
  }
  expect([found('AXPopUpButton', 'More actions'), found('AXStaticText', 'More actions'), found('AXPopUpButton', 'Something else')]).toEqual([true, false, false])
})

it('makes no label of a heading or of text that is far away', () => {
  const found = follow(opened('Last 7 days'), step(2, 'Last month'), facts(290), seen({ before: [line('Campaigns', 220, 122, true, 24), line('Reports', 20, 150), line('Last 7 days', 232, 150)] }))
  expect(words(found)).toBe('change the marked list from "Last 7 days" to "Last month"')
})

it('says that it is unclear instead of a wrong name', () => {
  const found = follow(opened(null), step(2, null, 'AXImage'), facts(290, { frame: null }), seen({ menu: [line('15 16 17 18', 232, 290, false)], after: [] }))
  expect(words(found)).toMatch(/^choose an option in the menu/)
  expect(found.is === 'chosen' && menuCheck(found.menu)).toContain('could not be read which option')
})

it('does not join clicks that have nothing to do with a menu', () => {
  expect(follow(opened('Details'), step(2, 'Some text'), facts(290), seen({ gone: false })).is).toBe('nothing')
  expect(follow(opened('Details'), step(2, 'Save', 'AXButton'), facts(600), seen({ region: null, inside: false, gone: false })).is).toBe('nothing')
  expect(follow(opened('Edit'), step(2, 'Name', 'AXTextField'), facts(290), seen({ gone: false, change: 'row' })).is).toBe('nothing')
})

it('drops a menu that was closed again, but keeps a real click that closed it', () => {
  expect(follow(opened('Last 7 days'), step(2, null, 'AXGroup'), facts(600), seen({ inside: false })).is).toBe('left')
  expect(follow(opened('Last 7 days'), step(2, 'Export', 'AXButton'), facts(600), seen({ inside: false })).is).toBe('nothing')
  expect(follow(opened('Last 7 days'), step(2, null, 'AXGroup', { kind: 'key', key: 'Escape' }), facts(150), seen({ inside: false })).is).toBe('left')
})

it('goes from month to month in a calendar without calling that a choice', () => {
  const first = follow(opened('Start date', { value: '3 May' }, 'AXPopUpButton'), step(2, '›', 'AXButton'), facts(200), seen({ gone: false, change: 'more' }))
  expect(first.is).toBe('open')
  if (first.is !== 'open') return
  expect(words(follow(first.menu, step(3, '17'), facts(290), seen({ value: '17 June' })))).toBe('open "Start date", go to "›" and choose "17"')
})

it('names a choice in a menu that opened by the mouse alone only if the control shows it afterwards', () => {
  const now = seen({ region: { x: 220, y: 140, w: 240, h: 150 } })
  expect(words(followAlone(step(1, 'Last month'), facts(290), now))).toBe('change "Date range" from "Last 7 days" to "Last month"')
  expect(followAlone(step(1, 'Rename'), facts(290), now).is).toBe('nothing')
})

it('never uses the text of a large part of a page as a name', () => {
  const event = (h: number): TaskEvent => ({
    what: 'click', at: 1, element: { role: 'AXGroup', name: 'Campaigns Rename Duplicate Move', secure: false }, secureFocus: false, facts: facts(200, { frame: { x: 0, y: 0, w: 600, h } }),
    window: { app: 'Google Chrome', appId: 'com.google.Chrome', path: '', title: 'x', url: 'https://shop.example/', browser: true, privateWindow: false },
  })
  const name = (h: number): string | null => addEvent([], event(h), { excludedApps: [], excludedSites: [] }).steps[0]!.element!.name
  expect([name(400), name(30)]).toEqual([null, 'Campaigns Rename Duplicate Move'])
})

it('makes one step with the picture of the open menu, deletes the other picture, and leaves repeating it to the user', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'binom-'))
  const recordings = new Recordings(new Store(':memory:'), folder)
  const id = recordings.create('', 0)
  const mark = { x: 0.2, y: 0.2, w: 0.1, h: 0.05 }
  let compared: Compared | null = seen({ value: 'Last month' })
  const watcher: Watcher = {
    start: () => Promise.resolve(), stop: () => Promise.resolve(),
    shoot: (_number, path) => { writeFileSync(path, 'jpg'); return Promise.resolve({ width: 900, height: 700, mark }) },
    compare: (open, pick) => Promise.resolve(open === pick ? null : compared),
  }
  const log = new StepLog(id, { recordings, watcher, now: () => 1000, exclusions: () => ({ excludedApps: [], excludedSites: [] }), mayTakePictures: () => true })
  const click = (number: number, name: string, role: string, more: ClickFacts): boolean => log.take({
    what: 'click', at: 1000, element: { role, name, secure: false }, secureFocus: false, button: 'left', count: 1, facts: more,
    window: { app: 'Google Chrome', appId: 'com.google.Chrome', path: '', title: 'Campaigns', url: 'https://shop.example/', browser: true, privateWindow: false },
  }, number)
  click(1, 'Date range', 'AXPopUpButton', facts(150, { value: 'Last 7 days' }))
  click(2, 'Last month', 'AXMenuItem', facts(290, { menu: { options: ['Last 7 days', 'Last month'], path: [] } }))
  await log.settle()
  const kept = recordings.get(id)!
  expect(kept.steps).toHaveLength(1)
  expect(kept.steps[0]).toMatchObject({ id: 1, kind: 'pick', picture: { file: '2.jpg', also: [mark] } })
  expect([1, 2].map((one) => existsSync(join(recordings.folder(id), `${one}.jpg`)))).toEqual([false, true])
  expect(buildSop(kept).steps[0]).toMatchObject({ text: 'In shop.example, change "Date range" from "Last 7 days" to "Last month".', isUnclear: false })
  expect(handOver(kept.steps[0]!, undefined)).not.toBeNull()

  // If the menu cannot be looked at, both clicks stay as they are.
  compared = null
  click(3, 'Status', 'AXPopUpButton', facts(150))
  click(4, 'Paused', 'AXMenuItem', facts(290))
  await log.settle()
  expect(recordings.get(id)!.steps.map(({ kind }) => kind)).toEqual(['pick', 'click', 'choose'])
  rmSync(folder, { recursive: true })
})

it('darkens all but the marked places and never draws on the element itself', () => {
  const [width, height] = [640, 400]
  const pixels = Buffer.alloc(width * height * 4, 200)
  const mark = { x: 0.5, y: 0.5, w: 0.1, h: 0.05 }
  spotlight(pixels, width, height, [mark], [{ x: 0.1, y: 0.1, w: 0.1, h: 0.1 }], 12)
  const at = (x: number, y: number): number => pixels[(Math.round(y * height) * width + Math.round(x * width)) * 4]!
  expect([at(0.55, 0.52), at(0.15, 0.15), at(0.9, 0.9)]).toEqual([200, 200, 144])
  expect(() => { spotlight(pixels, width, height, [{ x: 0, y: 0, w: 1, h: 0.1 }], [], 7) }).not.toThrow()
})

it('puts the place above the picture and a close-up of the menu below it', () => {
  const one = step(1, 'Date range', 'AXPopUpButton')
  const sop = buildSop({ name: '', started: 0, ended: 1, steps: [one], end: null })
  const more = { place: 'Google Chrome · shop.example · Campaigns', hasMenu: true, menu: 'data:menu' }
  const text = sopMarkdown(sop, 'pictures', () => true, () => more)
  expect(text.indexOf('Google Chrome · shop.example')).toBeLessThan(text.indexOf('step-1.jpg'))
  expect(text.indexOf('step-1.jpg')).toBeLessThan(text.indexOf('step-1-menu.jpg'))
  expect(sopHtml(sop, () => 'data:whole', () => more)).toMatch(/shop\.example · Campaigns<\/p><img src="data:whole"[^>]*><img class="m" src="data:menu"/)
  const picture = { file: '1.jpg', width: 900, height: 700, version: 0, mark: { x: 0.3, y: 0.4, w: 0.1, h: 0.05 }, close: { x: 0.25, y: 0.25, w: 0.25, h: 0.25 } }
  expect(closeUp(picture)!.w).toBeCloseTo(0.335)
  expect(closeUp({ ...picture, close: { x: 0, y: 0, w: 1, h: 0.9 } })).toBeNull()
  expect(closeUp({ ...picture, close: undefined } as never)).toBeNull()
})
