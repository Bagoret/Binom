import { describe, expect, it } from 'vitest'
import { addEvent, deleteStep, type Step, type TaskEvent } from '../../src/core/steps'

const RULES = { excludedApps: ['Diary'], excludedSites: ['bank.example'] }
const chrome = { app: 'Google Chrome', appId: 'com.google.Chrome', path: '/c', title: 'Orders', url: 'https://shop.example/orders?token=1', browser: true, privateWindow: false as boolean | null }
const notes = { app: 'Notes', appId: 'com.apple.Notes', path: '/n', title: 'Ideas', url: null, browser: false, privateWindow: null }
const button = (name: string | null) => ({ role: 'AXButton', name, secure: false })
const field = (name: string) => ({ role: 'AXTextField', name, secure: false })
let at = 0
const event = (given: Partial<TaskEvent>): TaskEvent => ({ what: 'click', at: ++at, window: chrome, element: button('Save'), secureFocus: false, ...given })
const run = (...events: Partial<TaskEvent>[]): { steps: Step[]; pictures: number[] } => {
  let steps: Step[] = []
  const pictures: number[] = []
  for (const one of events) {
    const next = addEvent(steps, event(one), RULES)
    steps = next.steps
    if (next.picture !== null) pictures.push(next.picture)
  }
  return { steps, pictures }
}

describe('steps of a recorded task', () => {
  it('takes app, page and element name from the event', () => {
    expect(run({}).steps[0]).toMatchObject({ id: 1, kind: 'click', app: 'Google Chrome', site: 'shop.example', address: 'https://shop.example/orders', title: 'Orders', element: { role: 'AXButton', name: 'Save' } })
  })
  it('turns a click into a field and typing into one step, and keeps the picture from before the text', () => {
    const { steps, pictures } = run({ element: field('Customer') }, { what: 'typing', element: field('Customer') }, { what: 'typing', element: field('Customer') })
    expect(steps).toHaveLength(1)
    expect(steps[0]).toMatchObject({ kind: 'type', element: { name: 'Customer' }, varies: true })
    expect(pictures).toEqual([1])
  })
  it('joins Tab into the next field', () => {
    const { steps } = run({ what: 'typing', element: field('Name') }, { what: 'key', key: 'Tab', element: field('Name') }, { what: 'typing', element: field('Town') }, { what: 'key', key: 'Enter', element: field('Town') })
    expect(steps.map(({ kind, element, key }) => key ?? `${kind} ${element?.name}`)).toEqual(['type Name', 'type Town', 'Enter'])
  })
  it('joins a double click', () => {
    expect(run({ count: 1 }, { count: 2 }, { count: 3 }).steps.map(({ kind }) => kind)).toEqual(['double'])
    // Two quick clicks on two things are two steps.
    expect(run({ count: 1 }, { count: 2, element: button('Other') }).steps).toHaveLength(2)
  })
  it('keeps two single clicks on the same thing', () => {
    expect(run({ count: 1 }, { count: 1 }).steps).toHaveLength(2)
  })
  it('knows right clicks and choices in menus', () => {
    expect(run({ button: 'right' }, { element: { role: 'AXMenuItem', name: 'Copy', secure: false } }).steps.map(({ kind }) => kind)).toEqual(['right', 'choose'])
  })
  it('takes no picture and no name of a password field, and none while one has the focus', () => {
    const { steps, pictures } = run({ element: { role: 'AXTextField', name: 'Secret', secure: true }, secureFocus: true },
      { what: 'typing', element: { role: 'AXTextField', name: 'Secret', secure: true }, secureFocus: true }, { element: button('Sign in'), secureFocus: true })
    expect(steps.map(({ kind }) => kind)).toEqual(['password', 'click'])
    expect(pictures).toEqual([])
  })
  it('keeps nothing of excluded apps, excluded sites, password managers and private windows', () => {
    const { steps, pictures } = run({ window: { ...notes, app: 'Diary' } }, { window: { ...chrome, url: 'https://my.bank.example/x' } },
      { window: { ...notes, app: '1Password' } }, { window: { ...chrome, privateWindow: true } })
    expect(steps).toHaveLength(1)
    expect(steps[0]).toMatchObject({ kind: 'hidden', app: 'Hidden', appId: '', title: null, site: null, element: null })
    expect(pictures).toEqual([])
  })
  it('keeps only the app of a browser window that could be private', () => {
    const { steps, pictures } = run({ window: { ...chrome, app: 'Safari', privateWindow: null } }, { what: 'typing', window: { ...chrome, app: 'Safari', privateWindow: null } })
    expect(steps).toHaveLength(1)
    expect(steps[0]).toMatchObject({ kind: 'unclear', app: 'Safari', title: null, address: null, element: null })
    expect(pictures).toEqual([])
  })
  it('never holds a typed character, whatever the event carries', () => {
    const { steps } = run({ what: 'typing', element: field('Name'), key: 'hunter2' })
    expect(JSON.stringify(steps)).not.toContain('hunter2')
    expect(run({ what: 'key', key: 'a' }).steps).toEqual([])
    expect(run({ what: 'key', key: 'Cmd+S' }).steps[0]!.key).toBe('Cmd+S')
  })
  it('gives each step a number that is never used again', () => {
    const { steps } = run({}, { element: button('B') }, { element: button('C') })
    const left = deleteStep(steps, 3)
    expect(left.map(({ id }) => id)).toEqual([1, 2])
    expect(addEvent(left, event({ element: button('D') }), RULES, 4).steps.at(-1)!.id).toBe(4)
  })
})
