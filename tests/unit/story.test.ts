import { expect, it } from 'vitest'
import { applyRuns, buildSop, type Recording } from '../../src/core/sop-doc'
import type { Picture, Step } from '../../src/core/steps'
import { factsOnly, keySteps, languageOf, readNote, readStory, storyQuestion } from '../../src/core/story'

const picture: Picture = { file: 'x.jpg', width: 1, height: 1, mark: null, version: 0 }
const step = (id: number, name: string | null, more: Partial<Step> = {}): Step => ({
  id, at: id, kind: 'click', app: 'Chrome', appId: 'c', site: 'shop.example', address: null, title: 'Orders', element: { role: 'AXButton', name }, key: null, scrolled: false, note: null, varies: false, picture, ...more,
})
const recording = (steps: Step[]): Recording => ({ name: '', started: 0, ended: 9, steps, end: null })

it('looks at few pictures: elements without a name, the first, the last, and new pages', () => {
  const steps = [step(1, 'A'), step(2, 'B'), step(3, 'C', { title: 'New order' }), step(4, 'D', { title: 'New order' }), step(5, null, { title: 'New order' }), step(6, 'F', { title: 'New order' }), step(7, 'G', { picture: null })]
  expect(keySteps(steps).map(({ id }) => id)).toEqual([1, 3, 5, 6])
  const many = Array.from({ length: 20 }, (_, i) => step(i + 1, null))
  expect(keySteps(many)).toHaveLength(5)
})
it('takes a note about a picture only in the right form', () => {
  expect(readNote('{"name":"Print","shows":"The order was saved"}')).toEqual({ name: 'Print', shows: 'The order was saved' })
  expect(readNote('{"name":"<b>","shows":7}')).toEqual({ name: null, shows: null })
  expect(readNote('nonsense')).toBeNull()
})
it('tells the story only with what was recorded', () => {
  const one = recording([step(1, 'New order'), step(2, 'Save order')])
  const read = (story: object) => readStory(JSON.stringify(story), one, 'Small')
  expect(read({ did: 'Entered a new order in the shop.', goal: 'To record a sale.', result: 'The order was saved.', unsure: 'Which customer was it?' }))
    .toEqual({ did: 'Entered a new order in the shop', goal: 'To record a sale.', result: 'The order was saved.', unsure: 'Which customer was it?', from: 'Small' })
  // An order number that nobody recorded, and a quoted button that is not there
  expect(read({ did: 'Entered an order', goal: 'For order 1043.', result: 'Clicked "Delete".', unsure: null })).toMatchObject({ did: 'Entered an order', goal: '', result: '' })
  expect(read({ goal: 'No sentence' })).toBeNull()
  expect(readStory('{', one, 'Small')).toBeNull()
})
it('hands the model the steps and what the pictures showed', () => {
  const one = recording([step(1, 'New order'), step(2, null)])
  expect(JSON.parse(storyQuestion(one, { 2: { name: 'Print', shows: 'A saved order' } }))).toMatchObject({ steps: [{ id: 1, element: 'New order' }, { id: 2, element: null, looksLike: 'Print', pictureShows: 'A saved order' }] })
})
it('tells the model the language of the work', () => {
  expect(languageOf([step(1, 'Neue Rechnung', { title: 'Rechnungen' }), step(2, 'Speichern', { title: 'Rechnungen' })])).toBe('German')
  expect(languageOf([step(1, 'Nouvelle facture'), step(2, 'Envoyer')])).toBe('French')
  expect(languageOf([step(1, 'New order'), step(2, 'Save'), step(3, 'Müller')])).toBe('English')
})
it('has a plain sentence without a model', () => {
  expect(factsOnly([step(1, 'A'), step(2, 'B', { site: null, app: 'Numbers', appId: 'n' })])).toBe('Worked in shop.example and Numbers')
  expect(factsOnly([step(1, null, { kind: 'hidden' })])).toBe('Recorded task')
})
it('marks in the SOP what changes and what is not always done', () => {
  const one = recording([step(1, 'Anna'), step(2, 'Gift'), step(3, 'Save')])
  const sop = applyRuns(buildSop(one), new Map([[1, { seen: 3, of: 3, changes: true }], [2, { seen: 2, of: 3, changes: false }], [3, { seen: 3, of: 3, changes: false }]]))
  expect(sop.steps.map(({ varies, note }) => [varies, note])).toEqual([[true, ''], [null, 'Not always needed: done in 2 of 3 recordings.'], [null, '']])
})
