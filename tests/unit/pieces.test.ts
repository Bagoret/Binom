import { expect, it } from 'vitest'
import { compareRuns, isAlike, signsOf } from '../../src/core/alike'
import { isFinal, isWorthKeeping, startsNew, STEP_LIMIT } from '../../src/core/pieces'
import type { Step } from '../../src/core/steps'
import { SECOND } from '../../src/core/time'

const step = (id: number, name: string | null, more: Partial<Step> = {}): Step => ({
  id, at: id * 5 * SECOND, kind: 'click', app: 'Chrome', appId: 'c', site: 'shop.example', address: null, title: 'Orders',
  element: { role: 'AXButton', name }, key: null, scrolled: false, note: null, varies: false, picture: null, ...more,
})
const key = (id: number, name: string): Step => step(id, null, { kind: 'key', key: name, element: null })
const next = (steps: Step[], seconds: number, site = 'shop.example', hidden = false) => ({ at: steps.at(-1)!.at + seconds * SECOND, appId: 'c', site, hidden })

it('knows the actions that end a piece of work, in three languages', () => {
  for (const name of ['Save', 'Save order', 'Send', 'Submit form', 'Speichern', 'Jetzt senden', 'Änderungen veröffentlichen', 'Enregistrer', 'Export CSV', 'Place order']) expect(isFinal(step(1, name)), name).toBe(true)
  for (const name of ['Saved items', 'Sender', 'New order', 'Customers', 'Printers', null]) expect(isFinal(step(1, name)), String(name)).toBe(false)
  expect(isFinal(key(1, 'Cmd+S'))).toBe(true)
  expect(isFinal(key(1, 'Cmd+C'))).toBe(false)
  expect(isFinal(step(1, 'Save', { kind: 'type' }))).toBe(false) // a field with that name
})
it('starts a new task after a long pause, and never without a first step', () => {
  const steps = [step(1, 'A'), step(2, 'B')]
  expect(startsNew([], { at: 0, appId: 'c', site: null, hidden: false })).toBe(false)
  expect(startsNew(steps, next(steps, 299))).toBe(false)
  expect(startsNew(steps, next(steps, 300))).toBe(true)
})
it('starts a new task when work was finished and something else begins', () => {
  const steps = [step(1, 'New order'), step(2, 'Save order'), step(3, 'Print')]
  expect(startsNew(steps, next(steps, 5))).toBe(false) // still at it
  expect(startsNew(steps, next(steps, 5, 'mail.example'))).toBe(true)
  expect(startsNew(steps, next(steps, 70))).toBe(true) // the next order
})
it('keeps work together that moves between two places', () => {
  const steps = [step(1, 'Costs'), step(2, 'B2', { site: 'sheets.example' })]
  expect(startsNew(steps, next(steps, 100))).toBe(false) // back to a place of this task
  expect(startsNew(steps, next(steps, 10, 'ads.example'))).toBe(false)
  expect(startsNew(steps, next(steps, 100, 'ads.example'))).toBe(true)
  expect(startsNew(steps, next(steps, 100, 'x', true))).toBe(false) // a hidden app says nothing
})
it('cuts an endless one', () => {
  const steps = Array.from({ length: STEP_LIMIT }, (_, i) => step(i + 1, `B${i}`))
  expect(startsNew(steps, next(steps, 1))).toBe(true)
})
it('drops what is too short to be a task', () => {
  expect(isWorthKeeping([step(1, 'A'), step(2, 'B')])).toBe(false)
  expect(isWorthKeeping([step(1, 'Message', { kind: 'type' }), step(2, 'Send')])).toBe(true)
  expect(isWorthKeeping([step(1, 'A'), step(2, 'B'), step(3, 'C')])).toBe(true)
  expect(isWorthKeeping([step(1, null, { kind: 'hidden' }), step(2, 'A'), step(3, null, { kind: 'unclear' })])).toBe(false)
})

const order = (customer: string, gift: boolean): Step[] => [
  step(1, 'New order'), step(2, 'Name', { kind: 'type', varies: true }), step(3, customer, { element: { role: 'AXRow', name: customer } }),
  ...(gift ? [step(4, 'Gift wrap', { element: { role: 'AXCheckBox', name: 'Gift wrap' } })] : []), step(5, 'Save order'),
]
it('finds the same work again by its steps, whatever the titles say', () => {
  const [a, b] = [order('Anna', true), order('Ben', false).map((one) => ({ ...one, title: 'Something else' }))]
  expect(isAlike(signsOf(a), signsOf(b))).toBe(true)
  const mail = [step(1, 'Reply', { site: 'mail.example' }), step(2, 'Message', { site: 'mail.example', kind: 'type' }), step(3, 'Send', { site: 'mail.example' })]
  expect(isAlike(signsOf(a), signsOf(mail))).toBe(false)
  // The same kinds of clicks on other things are not the same work.
  expect(isAlike(signsOf([step(1, 'A'), step(2, 'B'), step(3, 'C')]), signsOf([step(1, 'D'), step(2, 'E'), step(3, 'F')]))).toBe(false)
})
it('says what is always the same and what changes', () => {
  const found = compareRuns(order('Anna', true), [order('Ben', false), order('Cleo', true)])
  expect(found.get(1)).toEqual({ seen: 3, of: 3, changes: false })
  expect(found.get(3)).toEqual({ seen: 3, of: 3, changes: true })
  expect(found.get(4)).toEqual({ seen: 2, of: 3, changes: false })
})
