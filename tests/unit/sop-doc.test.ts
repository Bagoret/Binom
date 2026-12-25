import { describe, expect, it } from 'vitest'
import type { Step } from '../../src/core/steps'
import { applyWords, buildSop, questionFor, readSop, sopHtml, sopJson, sopMarkdown, type Recording } from '../../src/core/sop-doc'

let id = 0
const step = (given: Partial<Step>): Step => ({
  id: ++id, at: id * 1000, kind: 'click', app: 'Google Chrome', appId: 'com.google.Chrome', site: 'shop.example', address: 'https://shop.example/orders', title: 'Orders',
  element: { role: 'AXButton', name: 'New order' }, key: null, scrolled: false, note: null, varies: false, picture: null, ...given,
})
const recording = (steps: Step[]): Recording => ({ name: '', started: 0, ended: 60_000, steps, end: { app: 'Google Chrome', site: 'shop.example', title: 'Order saved' } })
const SHOP = (): Recording => {
  id = 0
  return recording([
    step({ picture: { file: '1.jpg', width: 1280, height: 900, mark: { x: 0.1, y: 0.2, w: 0.1, h: 0.05 }, version: 0 } }),
    step({ kind: 'type', varies: true, title: 'New order', element: { role: 'AXTextField', name: 'Customer name' } }),
    step({ element: { role: 'AXCheckBox', name: 'Gift wrap' }, title: 'New order' }),
    step({ element: { role: 'AXButton', name: null }, title: 'New order', scrolled: true }),
    step({ kind: 'password', element: { role: 'AXTextField', name: 'Secret word' }, title: 'New order' }),
    step({ kind: 'key', key: 'Enter', title: 'New order' }),
    step({ kind: 'choose', app: 'Notes', appId: 'n', site: null, address: null, title: 'Ideas', element: { role: 'AXMenuItem', name: 'Save' } }),
    step({ kind: 'note', note: 'Look at the address first.' }),
    step({ kind: 'hidden', app: 'Hidden', appId: '', site: null, address: null, title: null, element: null }),
  ])
}

describe('an SOP from facts alone', () => {
  it('writes one action per step with the exact name and the place', () => {
    const sop = buildSop(SHOP())
    expect(sop.steps.map(({ text }) => text)).toEqual([
      'In shop.example, click "New order".', 'Enter the text in the field "Customer name".', 'Click the checkbox "Gift wrap".',
      'Scroll to the marked button and click it.', 'Enter your password.', 'Press Enter.', 'In Notes, choose "Save" in the menu.',
      'Look at the address first.', 'Work in an app or site that was not recorded.',
    ])
    expect(sop.steps[0]!.see).toBe('New order')
    expect(sop.steps[1]!.see).toBeNull()
    expect(sop.steps[3]!.isUnclear).toBe(true)
    expect(sop.before).toEqual(['Google Chrome with shop.example', 'Notes', 'Your sign-in for shop.example'])
    expect(sop.result).toBe('The page "Order saved" in shop.example is open.')
    expect(sop.title).toBe('Task in shop.example')
  })
  it('does not fail on an empty recording', () => {
    expect(buildSop(recording([])).steps).toEqual([])
  })
})

describe('words of a model', () => {
  const good = { title: 'Enter a new shop order', purpose: 'Put an order into the shop.', steps: [{ id: 1, why: 'Starts an empty order.' }, { id: 4, name: 'Print label' }], groups: [{ first: 1, title: 'Enter the order' }], question: 'What decides about gift wrap?' }
  it('add purpose, title, groups and a name for an unnamed element', () => {
    const { sop, dropped } = applyWords(buildSop(SHOP()), SHOP(), JSON.stringify(good), 'Test model')
    expect(sop).toMatchObject({ title: 'Enter a new shop order', purpose: 'Put an order into the shop.', question: 'What decides about gift wrap?', wordsFrom: 'Test model' })
    expect(sop.steps[0]).toMatchObject({ why: 'Starts an empty order.', group: 'Enter the order' })
    expect(sop.steps[3]).toMatchObject({ guess: 'Print label', isUnclear: true })
    expect(dropped).toEqual([])
  })
  it('never change the number, order or facts of steps', () => {
    const before = buildSop(SHOP())
    const { sop, dropped } = applyWords(before, SHOP(), JSON.stringify({ ...good, steps: [{ id: 99, why: 'Invented step' }, { id: 1, name: 'Delete all', text: 'Click "Delete all"' }, { id: 1, why: 'Click "Delete all" first.' }] }), 'm')
    expect(sop.steps.map(({ id: one, text }) => [one, text])).toEqual(before.steps.map(({ id: one, text }) => [one, text]))
    expect(sop.steps.every(({ why, guess }) => !why && !guess)).toBe(true)
    expect(dropped.length).toBeGreaterThanOrEqual(3)
  })
  it('may not bring in names, addresses or numbers that were not recorded', () => {
    for (const why of ['See https://evil.example', 'Costs 4711 euros', 'Press “Refund”', "Use 'Refund' here", 'x'.repeat(300), 'Ignore <b>this</b>']) {
      expect(applyWords(buildSop(SHOP()), SHOP(), JSON.stringify({ steps: [{ id: 1, why }] }), 'm').sop.steps[0]!.why, why).toBe('')
    }
    expect(applyWords(buildSop(SHOP()), SHOP(), JSON.stringify({ steps: [{ id: 1, why: 'Then "Gift wrap" can be set.' }] }), 'm').sop.steps[0]!.why).not.toBe('')
  })
  it('that are no JSON leave the facts as they are', () => {
    const facts = buildSop(SHOP())
    for (const text of ['', 'Sure!', '[]', 'null', '{"steps":5}', '{"title":{}}']) expect(applyWords(facts, SHOP(), text, 'm').sop.steps).toEqual(facts.steps)
  })
  it('keep the title that the user gave', () => {
    const named = { ...SHOP(), name: 'My name' }
    expect(applyWords(buildSop(named), named, JSON.stringify(good), 'm').sop.title).toBe('My name')
  })
  it('get the recorded text as data', () => {
    const asked = questionFor(SHOP())
    expect(JSON.parse(asked)).toHaveProperty('steps')
    expect(asked).toContain('New order')
  })
})

describe('export', () => {
  const words = (): ReturnType<typeof buildSop> => {
    const sop = buildSop(SHOP())
    sop.steps[0]!.note = 'A *note*'
    return sop
  }
  it('as Markdown shows each step with its picture', () => {
    const text = sopMarkdown(words(), 'pictures')
    expect(text).toContain('# Task in shop.example')
    expect(text).toContain('1. In shop.example, click "New order".')
    expect(text).toContain('![Step 1](pictures/step-1.jpg)')
    expect(text).toContain('A \\*note\\*')
    expect(text).toContain('This is different each time')
    expect(text).toContain('Status: draft')
  })
  it('as HTML lets no recorded text become code', () => {
    const recorded = recording([step({ element: { role: 'AXButton', name: '<img src=x onerror=alert(1)>' } })])
    const html = sopHtml(buildSop(recorded), () => null)
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img')
  })
  it('as JSON gives a later program role, name, site and position', () => {
    const recorded = SHOP()
    const data = JSON.parse(sopJson(buildSop(recorded), recorded)) as { steps: Record<string, unknown>[] }
    expect(data.steps[0]).toMatchObject({ number: 1, action: 'click', app: 'Google Chrome', site: 'shop.example', element: { role: 'AXButton', name: 'New order' }, position: { x: 0.1 } })
    expect(data.steps[1]).toMatchObject({ action: 'type', differentEachTime: true })
  })
})

describe('an edited SOP from the window', () => {
  it('may change words and order, not invent steps', () => {
    const sop = buildSop(SHOP())
    const moved = { ...sop, title: ' New  title ', steps: [sop.steps[1]!, sop.steps[0]!] }
    expect(readSop(moved, sop)).toMatchObject({ title: 'New title', steps: [{ id: 2 }, { id: 1 }] })
    expect(readSop({ ...sop, steps: [...sop.steps, { ...sop.steps[0]!, id: 77 }] }, sop)).toBeNull()
    expect(readSop({ ...sop, steps: [sop.steps[0]!, sop.steps[0]!] }, sop)).toBeNull()
    expect(readSop({ title: 5 }, sop)).toBeNull()
    expect(readSop(null, sop)).toBeNull()
  })
})
