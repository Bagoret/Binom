import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { handOver, movesOf, wrongPlace } from '../../src/core/replay'
import { buildSop } from '../../src/core/sop-doc'
import type { Step } from '../../src/core/steps'
import type { Sample } from '../../src/core/types'
import { ReplayLog } from '../../src/main/replay-log'
import { MOVE_LIMIT, Replayer, type Done, type Hands, type LogLine, type Target } from '../../src/main/replayer'

const step = (id: number, name: string | null, more: Partial<Step> = {}): Step => ({
  id, at: id, kind: 'click', app: 'Google Chrome', appId: 'c', site: 'shop.example', address: 'https://shop.example/orders', title: 'Orders',
  element: { role: 'AXButton', name }, key: null, scrolled: false, note: null, varies: false, picture: null, ...more,
})
const page = (title: string, more: Partial<Sample> = {}): Sample => ({ app: 'Google Chrome', appId: 'c', title, address: 'https://shop.example/other', site: 'shop.example', hidden: false, ...more })

describe('what Binom may do itself', () => {
  it.each(['Save', 'Send', 'Delete order', 'Pay now', 'Sign', 'Place order', 'Log in', 'Accept all', 'OK', 'Rechnungslöschung', 'Zahlungspflichtig bestellen', 'Jetzt kaufen', 'Änderungen speichern', 'Überweisung', 'Envoyer', 'Valider', 'SAVE', 'Print label'])('leaves "%s" to the user', (name) => {
    expect(handOver(step(1, name), undefined)).toMatch(/yours to do/)
  })
  it.each(['New order', 'Campaigns', 'Neue Rechnung', 'Next', 'Design', 'Kunden'])('may press "%s"', (name) => {
    expect(handOver(step(1, name), undefined)).toBeNull()
  })
  it('never enters passwords, presses keys, or guesses', () => {
    for (const more of [{ kind: 'password' }, { kind: 'key', key: 'Enter' }, { kind: 'hidden' }, { kind: 'unclear' }, { kind: 'right' }, { kind: 'double' }, { kind: 'choose' }, { element: { role: 'AXPopUpButton', name: 'Colour' } }] as Partial<Step>[]) {
      expect(handOver(step(1, 'Name', more), 'text')).not.toBeNull()
    }
    expect(handOver(step(1, null), undefined)).toMatch(/no name/)
  })
  it('writes only a text that the user gave', () => {
    const field = step(1, 'Customer', { kind: 'type', element: { role: 'AXTextField', name: 'Customer' } })
    expect(handOver(field, undefined)).toMatch(/no text/)
    expect(handOver(field, 'Größe Ä')).toBeNull()
  })
})
describe('the right place', () => {
  it('needs the same app, site and page, but other numbers are fine', () => {
    const one = step(1, 'Edit', { title: 'Order 1042', address: 'https://shop.example/orders/1042' })
    expect(wrongPlace(one, page('Order 1077'))).toBeNull()
    expect(wrongPlace(one, page('Edited', { address: 'https://shop.example/orders/9' }))).toBeNull()
    expect(wrongPlace(one, page('Products'))).toMatch(/Another page/)
    expect(wrongPlace(one, page('Order 1042', { site: 'evil.example' }))).toMatch(/evil.example/)
    expect(wrongPlace(one, page('Order 1042', { site: null, title: null, address: null }))).toMatch(/unknown page/)
    expect(wrongPlace(one, page('Order 1042', { appId: 'mail', app: 'Mail' }))).toMatch(/Mail is in front/)
    expect(wrongPlace(one, page('', { hidden: true }))).toMatch(/to the front/)
    expect(wrongPlace(one, null)).toMatch(/to the front/)
  })
})

class FakeHands implements Hands {
  did: (Target & { text?: string })[] = []
  answer: Done = { ok: true }
  touched = 0
  isRunning = false
  onEnd!: (reason: string) => void
  during: () => void = () => undefined
  start(onEnd: (reason: string) => void): Promise<void> { this.onEnd = onEnd; this.isRunning = true; return Promise.resolve() }
  press(target: Target): Promise<Done> { this.did.push(target); this.during(); return Promise.resolve(this.answer) }
  write(target: Target, text: string): Promise<Done> { this.did.push({ ...target, text }); this.during(); return Promise.resolve(this.answer) }
  touches(): Promise<number> { return Promise.resolve(this.touched) }
  stop(): Promise<void> { this.isRunning = false; return Promise.resolve() }
}
let hands: FakeHands
let front: Sample | null
let log: LogLine[]
let one: Replayer
const STEPS = [step(1, 'New order'), step(2, 'Customer', { kind: 'type', title: 'New order', element: { role: 'AXTextField', name: 'Customer' } }), step(3, 'Save', { title: 'New order' })]
const start = (steps = STEPS, values: Record<number, string> = { 2: 'Jörg Müller' }): Promise<void> => {
  const recording = { name: 'Order', started: 0, ended: 1, steps, end: null }
  return one.start(7, 'Order', movesOf(buildSop(recording), recording, values), values)
}
beforeEach(() => {
  ;[hands, front, log] = [new FakeHands(), page('Orders'), []]
  one = new Replayer({ hands, front: () => Promise.resolve(front), now: () => 5, log: (line) => log.push(line), changed: () => undefined, wait: () => Promise.resolve() })
})

describe('repeating an SOP', () => {
  it('does nothing without a click on each step, and leaves Save to the user', async () => {
    await start()
    expect(hands.did).toEqual([])
    expect(one.state()).toMatchObject({ at: 1, of: 3, phase: 'ask', text: 'In shop.example, click "New order".' })
    hands.during = () => { front = page('New order') }
    await one.doIt()
    expect(one.state()).toMatchObject({ at: 2, phase: 'ask' })
    await one.doIt()
    expect(hands.did).toEqual([{ appId: 'c', role: 'AXButton', name: 'New order' }, { appId: 'c', role: 'AXTextField', name: 'Customer', text: 'Jörg Müller' }])
    expect(one.state()).toMatchObject({ at: 3, phase: 'yours', message: expect.stringContaining('yours to do') as string })
    await one.doIt() // has no effect
    expect(hands.did).toHaveLength(2)
    one.did()
    expect(one.state()).toMatchObject({ phase: 'done' })
    expect(hands.isRunning).toBe(false)
    expect(log.map(({ by }) => by)).toEqual(['binom', 'binom', 'user'])
    expect(JSON.stringify(log)).not.toContain('Müller')
  })
  it('does nothing on another page, and can try again there', async () => {
    await start()
    front = page('Products')
    for (let i = 0; i < 4; i++) await one.doIt()
    expect(hands.did).toEqual([])
    expect(one.state()).toMatchObject({ phase: 'ask', mayTry: true, message: expect.stringContaining('Another page') as string })
  })
  it('does nothing when the user is at the mouse', async () => {
    await start()
    let calls = 0
    hands.touches = () => Promise.resolve(calls++)
    await one.doIt()
    expect(hands.did).toEqual([])
    expect(one.state()).toMatchObject({ phase: 'ask' })
  })
  it.each([['none', /does not find/], ['many', /more than one/], ['unsure', /too big/], ['secure', /password/], ['failed', /did not react/], ['off', /greyed/]] as const)('hands back when the element is not clear: %s', async (why, message) => {
    await start()
    hands.answer = { ok: false, why }
    await one.doIt()
    expect(one.state()).toMatchObject({ at: 1, phase: 'yours', message: expect.stringMatching(message) as string })
    await one.doIt()
    expect(hands.did).toHaveLength(1)
  })
  it('hands back when the expected page does not come up', async () => {
    await start()
    await one.doIt()
    expect(one.state()).toMatchObject({ at: 1, phase: 'yours', message: expect.stringContaining('did not come up') as string })
  })
  it('stops at once, also in the middle of a step', async () => {
    await start()
    hands.during = () => one.stop()
    await one.doIt()
    expect(one.state()).toMatchObject({ at: 1, phase: 'stopped' })
    one.did()
    await one.doIt()
    expect(hands.did).toHaveLength(1)
    expect(hands.isRunning).toBe(false)
  })
  it('is busy until the helper has let go of the other apps', async () => {
    await start()
    let letGo!: () => void
    hands.stop = () => new Promise((resolve) => { letGo = resolve })
    one.stop()
    expect([one.isRunning, one.isBusy]).toEqual([false, true])
    await expect(start()).rejects.toThrow('Another SOP')
    letGo()
    await new Promise((resolve) => { setTimeout(resolve, 1) })
    expect(one.isBusy).toBe(false)
  })
  it('stops when the helper ends', async () => {
    await start()
    hands.onEnd('The helper ended.')
    expect(one.state()).toMatchObject({ phase: 'stopped', message: 'The helper ended.' })
  })
  it('runs one at a time, and none that is empty or too long', async () => {
    await expect(start([])).rejects.toThrow('no steps')
    await expect(start(Array.from({ length: MOVE_LIMIT + 1 }, (_, i) => step(i + 1, 'Next')))).rejects.toThrow('more than')
    await start()
    await expect(start()).rejects.toThrow('Another SOP')
  })
})

it('keeps a log that only the user can read, and deletes it with its SOP', () => {
  const folder = mkdtempSync(join(tmpdir(), 'binom-'))
  const file = new ReplayLog(join(folder, 'replays.jsonl'))
  const line = (id: number, run: number, at = run) => ({ id, run, at, step: 1, text: 'Click', by: 'binom' as const, result: 'done' })
  expect(file.last(1)).toEqual([])
  for (const one of [line(1, 10), line(1, 20), line(1, 20, 21), line(2, 30)]) file.add(one)
  expect(statSync(join(folder, 'replays.jsonl')).mode & 0o777).toBe(0o600)
  expect(file.last(1)).toHaveLength(2)
  file.deleteBefore(21)
  expect(file.last(1)).toHaveLength(1)
  file.deleteOf(1)
  expect([file.last(1), file.last(2)].map(({ length }) => length)).toEqual([0, 1])
  file.clear()
  expect(file.last(2)).toEqual([])
  rmSync(folder, { recursive: true })
})
