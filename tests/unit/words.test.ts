import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Step } from '../../src/core/steps'
import type { LocalAi, Question } from '../../src/main/local-ai'
import { Recordings } from '../../src/main/recordings'
import { Store } from '../../src/main/store'
import { WordWriter } from '../../src/main/words'

const step = (id: number, name: string | null): Step => ({ id, at: id, kind: 'click', app: 'Chrome', appId: 'c', site: 'shop.example', address: null, title: 'Orders', element: { role: 'AXButton', name }, key: null, scrolled: false, note: null, varies: false, picture: null })
let folder: string
let store: Store
let recordings: Recordings
let id: number
let asked: Question[]
let answers: (string | (() => string))[]
const ai: LocalAi = { name: 'Small', isReady: true, ask: (question) => { asked.push(question); const next = answers.shift()!; return Promise.resolve(typeof next === 'function' ? next() : next) } }
const writer = (): WordWriter => new WordWriter(recordings, ai, () => Buffer.from('jpeg'), () => undefined)
const TEXT = JSON.stringify({ title: 'Print an order', purpose: 'Get the label.', question: 'Which printer?', steps: [{ id: 1, why: 'Opens it.' }, { id: 2, why: 'A guess about a guess.' }, { id: 9, why: 'Made up.' }], groups: [{ first: 1, title: 'Print' }] })

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'binom-'))
  store = new Store(folder)
  recordings = new Recordings(store, folder)
  id = recordings.create('', 0)
  recordings.change(id, (one) => { one.steps = [step(1, 'Orders'), step(2, null)] })
  recordings.writeFacts(id)
  asked = []
})
afterEach(() => { store.close(); rmSync(folder, { recursive: true }) })

it('adds words to the facts, and shows a picture only for the element without a name', async () => {
  answers = [TEXT, '{"name":"Print","why":"Prints the label."}']
  await writer().write(id)
  const sop = recordings.get(id)!.sop!
  expect(sop).toMatchObject({ title: 'Print an order', purpose: 'Get the label.', question: 'Which printer?', wordsFrom: 'Small' })
  expect(sop.steps).toMatchObject([{ id: 1, text: 'In shop.example, click "Orders".', why: 'Opens it.', group: 'Print' }, { id: 2, text: 'Click the marked button.', guess: 'Print', isUnclear: true, why: '' }])
  expect(asked.map(({ jpeg }) => !!jpeg)).toEqual([false, true])
})
it('leaves alone what the user wrote in the meantime', async () => {
  answers = [() => {
    const sop = recordings.get(id)!.sop!
    recordings.saveSop(id, { ...sop, title: 'Mine', purpose: 'My reason', steps: [{ ...sop.steps[1]!, isUnclear: false, text: 'Click the printer.' }] })
    return TEXT
  }, '{"name":"Print","why":"Prints the label."}']
  await writer().write(id)
  expect(recordings.get(id)!.sop).toMatchObject({ title: 'Mine', purpose: 'My reason', steps: [{ id: 2, text: 'Click the printer.', guess: null }] })
})
it('keeps the SOP from facts when the answer is of no use', async () => {
  const before = recordings.get(id)!.sop
  answers = ['Sure! Here it is']
  const one = writer()
  await one.write(id)
  expect(recordings.get(id)!.sop).toEqual(before)
  expect(one).toMatchObject({ failed: id, working: null })
})
it('does nothing harmful when the recording was deleted meanwhile', async () => {
  answers = [() => { recordings.remove(id); return TEXT }, 'null']
  await writer().write(id)
  expect(recordings.list()).toEqual([])
})
