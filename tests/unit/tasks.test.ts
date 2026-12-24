import { describe, expect, it } from 'vitest'
import { findTasks, MIXED, taskKey } from '../../src/core/tasks'
import { MINUTE } from '../../src/core/time'
import { noEdits, type Edits } from '../../src/core/types'
import { sessions } from './build'

const DOC = 'https://docs.google.com/document/d/aaa/edit'
const OTHER_DOC = 'https://docs.google.com/document/d/bbb/edit'
const ADS = 'https://ads.google.com/aw/campaigns'
const names = (parts: Parameters<typeof sessions>[0], edits: Edits = noEdits()): string[] =>
  findTasks(sessions(parts), edits).map(({ name }) => name)

describe('grouping', () => {
  it('has nothing to say about an empty day', () => expect(findTasks([], noEdits())).toEqual([]))
  it('takes short visits elsewhere into the task', () => {
    const [task, ...more] = findTasks(sessions([
      [6, 'Chrome', 'Spring offer - Google Docs', DOC], [0.5, 'Slack', 'general'],
      [5, 'Chrome', 'Spring offer - Google Docs', DOC], [1, 'Finder', 'Downloads'],
      [4, 'Chrome', 'Spring offer - Google Docs', DOC],
    ]), noEdits())
    expect(more).toEqual([])
    expect(task).toMatchObject({ name: 'Spring offer', category: 'Writing', nameFrom: 'rule', active: 16.5 * MINUTE })
    expect(task!.places.map(({ label }) => label)).toEqual(['Google Docs', 'Finder', 'Slack'])
  })
  it('splits when the other work takes longer', () => {
    expect(names([[10, 'Chrome', 'Spring offer', DOC], [12, 'Chrome', 'Campaigns', ADS], [8, 'Chrome', 'Spring offer', DOC]]))
      .toEqual(['Spring offer', 'Google Ads: Campaigns', 'Spring offer'])
  })
  it('keeps two documents of one site apart', () => {
    expect(names([[10, 'Chrome', 'Spring offer', DOC], [10, 'Chrome', 'Tax letter', OTHER_DOC]])).toEqual(['Spring offer', 'Tax letter'])
  })
  it('joins different apps that share a project word', () => {
    expect(names([[10, 'Cursor', 'cart.ts — lighthouse'], [6, 'Terminal', 'lighthouse — zsh'], [9, 'Cursor', 'price.ts — lighthouse']]))
      .toHaveLength(1)
  })
  it('does not join on words that every program uses', () => {
    expect(names([[10, 'Word', 'Report Müller'], [10, 'Numbers', 'Report Schulze']])).toHaveLength(2)
  })
  it('ends a task at a long break', () => {
    expect(names([[10, 'Word', 'Offer Lindner'], [15, '-'], [10, 'Word', 'Offer Lindner']])).toHaveLength(2)
    expect(names([[10, 'Word', 'Offer Lindner'], [5, '-'], [10, 'Word', 'Offer Lindner']])).toHaveLength(1)
  })
  it('collects tiny unrelated pieces in one block', () => {
    const apps = ['Preview', 'Finder', 'Calculator', 'Music', 'Maps', 'Books']
    expect(names([[10, 'Word', 'Offer Lindner'], ...apps.map((app): [number, string] => [1, app]), [10, 'Figma', 'Poster']]))
      .toEqual(['Offer Lindner', MIXED, 'Poster'])
  })
  it('works without titles, by app', () => {
    expect(names([[10, 'Cursor'], [1, 'Slack'], [10, 'Cursor'], [20, 'Figma']])).toEqual(['Cursor', 'Figma'])
  })
  it('names a chat app by the app, not by a person', () => {
    expect(names([[5, 'Slack', 'Anna Beispiel (DM)'], [5, 'Slack', 'Ben Beispiel (DM)']])).toEqual(['Messages in Slack'])
  })
  it('shows hidden time without a word about it', () => {
    const [block] = findTasks(sessions([[10, 'Hidden']]), noEdits())
    expect(block).toMatchObject({ name: 'Hidden', category: 'Other', places: [] })
  })
  it('loses no session and keeps the order', () => {
    const all = sessions(Array.from({ length: 200 }, (_, i): [number, string, string] =>
      [(i * 7) % 5 + 0.2, ['Word', 'Slack', 'Finder', 'Figma'][(i * 3) % 4]!, `Thing${i % 6}`]))
    expect(findTasks(all, noEdits()).flatMap((block) => block.sessions)).toEqual(all)
  })
  it('is fast enough for a busy day', () => {
    const all = sessions(Array.from({ length: 6000 }, (_, i): [number, string, string] => [0.1, `App${i % 9}`, `Title${i % 40}`]))
    const from = performance.now()
    findTasks(all, noEdits())
    expect(performance.now() - from).toBeLessThan(1500)
  })
})

describe('corrections', () => {
  const day: Parameters<typeof sessions>[0] = [[10, 'Word', 'Offer Lindner'], [10, 'Figma', 'Poster Lindgren'], [10, 'Numbers', 'Budget']]
  it('uses a given name and category for the block with that session', () => {
    const edits = noEdits()
    edits.names.set(2, 'Trade fair poster')
    edits.categories.set(2, 'Ads and shops')
    expect(findTasks(sessions(day), edits)[1]).toMatchObject({ name: 'Trade fair poster', nameFrom: 'you', category: 'Ads and shops', categoryFrom: 'you' })
  })
  it('merges with the one above and splits where asked', () => {
    const edits = noEdits()
    edits.joins.add(2)
    expect(findTasks(sessions(day), edits).map(({ sessions: all }) => all.length)).toEqual([2, 1])
    edits.cuts.add(2)
    expect(findTasks(sessions(day), edits)).toHaveLength(3)
  })
  it('remembers a correction for similar blocks only', () => {
    const edits = noEdits()
    edits.lessons.push({ anchor: 'app:test.Word', words: ['offer', 'lindner'], name: 'Offers', category: null })
    const [similar, other] = findTasks(sessions([[10, 'Word', 'Offer Lindner'], [30, '-'], [10, 'Word', 'Diary']]), edits)
    expect(similar).toMatchObject({ name: 'Offers', nameFrom: 'remembered', categoryFrom: 'rule' })
    expect(other).toMatchObject({ name: 'Diary', nameFrom: 'rule' })
  })
  it('never lets AI win over a person', () => {
    const edits = noEdits()
    edits.aiNames.set(1, { name: 'AI name', category: 'Research' })
    edits.aiNames.set(2, { name: 'AI name', category: 'Research' })
    edits.names.set(1, 'My name')
    const [mine, theirs] = findTasks(sessions(day), edits)
    expect(mine).toMatchObject({ name: 'My name', nameFrom: 'you', category: 'Research', categoryFrom: 'ai' })
    expect(theirs).toMatchObject({ name: 'AI name', nameFrom: 'ai' })
  })
})

describe('taskKey', () => {
  it('is the same on another day', () => {
    expect(taskKey({ name: 'Weekly report 12 March 2026' })).toBe(taskKey({ name: 'Weekly report 19 April 2026' }))
    expect(taskKey({ name: '2026' })).toBe('2026')
  })
})
