import { describe, expect, it } from 'vitest'
import { findRepeats } from '../../src/core/repeats'
import { sopDraft, sopFileName } from '../../src/core/sop'
import { totalApps, totalTasks } from '../../src/core/summary'
import { findTasks } from '../../src/core/tasks'
import { DAY, MINUTE } from '../../src/core/time'
import { noEdits, type TaskBlock } from '../../src/core/types'
import { MONDAY, sessions } from './build'

const ADS = 'https://ads.google.com/aw/campaigns?account=1'
const SHEET = 'https://docs.google.com/spreadsheets/d/abc/edit'
type Parts = Parameters<typeof sessions>[0]
const days = (count: number, parts: (day: number) => Parts): TaskBlock[] =>
  Array.from({ length: count }, (_, i) => findTasks(sessions(parts(i), MONDAY + i * DAY, i * 100 + 1), noEdits())).flat()

describe('repeated work', () => {
  const weekly = (i: number): Parts => [
    [8, 'Chrome', `Ad spend week ${i} - Google Sheets`, SHEET], [2, 'Chrome', 'Campaigns', ADS],
    [5, 'Chrome', `Ad spend week ${i} - Google Sheets`, SHEET], [1, 'Slack', 'team'], [1, 'Chrome', `Ad spend week ${i} - Google Sheets`, SHEET],
  ]
  it('needs three occasions', () => {
    expect(findRepeats(days(2, weekly))).toEqual([])
    expect(findRepeats(days(3, weekly))).toHaveLength(1)
  })
  it('counts, adds up and gives the usual steps with the evidence', () => {
    const [found] = findRepeats(days(4, weekly))
    expect(found).toMatchObject({ kind: 'task', count: 4, total: 4 * 17 * MINUTE, average: 17 * MINUTE })
    expect(found!.steps.map(({ label, seenIn }) => [label, seenIn])).toEqual([['Google Sheets', 4], ['Google Ads', 4], ['Slack', 4]])
    expect(found!.steps[0]!.page).toBe('/spreadsheets/d/abc/edit')
    expect(found!.occasions.map(({ day }) => day)).toEqual(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05'])
  })
  it('does not count one sitting twice', () => {
    const blocks = findTasks(sessions([[10, 'Word', 'Offer Lindner'], [12, '-'], [10, 'Word', 'Offer Lindner'], [12, '-'], [10, 'Word', 'Offer Lindner']]), noEdits())
    expect(blocks).toHaveLength(3)
    expect(findRepeats(blocks)).toEqual([])
  })
  it('finds a chain of apps that crosses tasks', () => {
    const found = findRepeats(days(3, (i) => [
      [4, 'Mail', 'Order'], [4, 'Numbers', `Stock${i}abc`], [4, 'Printer', `Label${i}abc`], [30, '-'], [20, 'Word', `Essay${i}abc`],
    ]))
    const chain = found.find(({ kind }) => kind === 'sequence')
    expect(chain).toMatchObject({ count: 3, name: 'Mail, then Numbers, then Printer' })
  })
  it('never lists hidden time', () => expect(findRepeats(days(5, () => [[20, 'Hidden']]))).toEqual([]))
})

describe('SOP draft', () => {
  const [found] = findRepeats(days(3, () => [[9, 'Word', 'Offer <img src=x> [a](b) Lindner'], [2, 'Slack'], [2, 'Word', 'Offer <img src=x> [a](b) Lindner']]))
  const text = sopDraft(found!, '2026-03-05')
  it('says plainly what it does not hold', () => {
    expect(text).toContain('does not hold\n> clicks')
    expect(text).toContain('1. Open Word.')
    expect(text).toContain('Seen in 3 of 3 occasions')
  })
  it('keeps titles as text', () => expect(text).toContain('\\<img src=x\\> \\[a\\](b)'))
  it('makes a safe file name', () => {
    expect(sopFileName('../../Ads: März / Woche')).toBe('sop-ads-marz-woche.md')
    expect(sopFileName('///')).toBe('sop-draft.md')
  })
})

describe('totals', () => {
  it('adds up tasks over days and apps down to titles', () => {
    const blocks = days(2, () => [[10, 'Word', 'Offer Lindner'], [5, 'Chrome', 'Campaigns', ADS], [5, 'Hidden']])
    expect(totalTasks(blocks)[0]).toMatchObject({ name: 'Offer Lindner', ms: 20 * MINUTE, blocks: 2, days: 2 })
    const apps = totalApps(blocks.flatMap((block) => block.sessions))
    expect(apps.map(({ app, ms }) => [app, ms / MINUTE])).toEqual([['Word', 20], ['Chrome', 10], ['Hidden', 10]])
    expect(apps[1]!.sites).toEqual([{ label: 'Google Ads', ms: 10 * MINUTE, titles: [{ label: 'Campaigns', ms: 10 * MINUTE }] }])
    expect(apps[2]!.sites).toEqual([])
  })
})
