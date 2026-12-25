import { describe, expect, it } from 'vitest'
import { missingAccess } from '../../src/core/access'
import { readPage } from '../../src/core/browser'

const CHROME = 'com.google.Chrome'
const URL = 'https://shop.example/orders'

describe('a page read through Accessibility', () => {
  it.each([
    ['Orders - Google Chrome', 'Orders'],
    ['Orders – Google Chrome', 'Orders'],
    ['Orders - Google Chrome - Work', 'Orders'],
    ['Orders - Google Chrome – Person 1', 'Orders'],
    ['Orders - Chrome', 'Orders'],
    ['Orders– „Google Chrome“', 'Orders'],
    ['A - B - Google Chrome', 'A - B'],
    ['Install - Google Chrome - Google Chrome - Work', 'Install - Google Chrome'],
    ['\u200eOrders - Google Chrome\u200f', 'Orders'],
  ])('knows a normal window: %s', (title, page) => {
    expect(readPage(CHROME, title, URL)).toEqual({ privateWindow: false, title: page, url: URL })
  })
  it.each([
    'Secret - Google Chrome (Incognito)', 'Secret - Google Chrome (Navigation privée)', 'Secret - Google Chrome (anonym)',
    'Secret - Google Chrome（シークレット モード）', '„Secret– „Google Chrome““ (Inkognito)', 'Secret - Google Chrome (Guest)',
    'Secret - Google Chrome (التصفح المتخفي)\u200f', 'Secret - Google Chrome - Google Chrome (Incognito)',
    'Secret', '', null, 'Some web app',
  ])('gives nothing away when it could be private: %s', (title) => {
    expect(readPage(CHROME, title, URL)).toEqual({ privateWindow: null, title: null, url: null })
  })
  it('gives nothing without an address, because excluded sites could not be checked', () => {
    expect(readPage(CHROME, 'Orders - Google Chrome', null).title).toBeNull()
    expect(readPage(CHROME, 'Orders - Google Chrome', '').title).toBeNull()
  })
  it('knows only browsers whose window names were checked', () => {
    expect(readPage('com.brave.Browser', 'Orders - Brave', URL).privateWindow).toBe(false)
    expect(readPage('com.brave.Browser', 'Orders - Brave (Private)', URL).privateWindow).toBeNull()
    expect(readPage('ai.perplexity.comet', 'Orders - Comet', URL).privateWindow).toBe(false)
    expect(readPage('com.apple.Safari', 'Orders - Safari', URL).privateWindow).toBeNull()
  })
})

describe('what Worktrace may not see yet', () => {
  const chrome = { appId: CHROME, name: 'Google Chrome', access: 'open' as const, visible: null }
  it('names titles and each browser at the same time', () => {
    expect(missingAccess('missing', [chrome, { ...chrome, appId: 'b', name: 'Brave', access: 'denied' }])).toEqual([
      { what: 'titles' }, { what: 'browser', appId: CHROME, name: 'Google Chrome', ask: true },
      { what: 'browser', appId: 'b', name: 'Brave', ask: false },
    ])
  })
  it('asks nothing more if Accessibility is enough', () => {
    expect(missingAccess('granted', [chrome])).toEqual([])
    expect(missingAccess('granted', [{ ...chrome, visible: true }])).toEqual([])
  })
  it('asks for the browser if Accessibility was not enough', () => {
    expect(missingAccess('granted', [{ ...chrome, visible: false }])).toHaveLength(1)
  })
  it('is quiet about browsers that work or never can', () => {
    expect(missingAccess('missing', [{ ...chrome, access: 'granted' }, { ...chrome, access: 'unsupported' }, { ...chrome, access: 'not running' }]))
      .toEqual([{ what: 'titles' }])
    expect(missingAccess('not needed', [{ ...chrome, access: 'unsupported', visible: false }])).toEqual([])
  })
})
