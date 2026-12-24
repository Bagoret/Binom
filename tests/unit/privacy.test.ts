import { describe, expect, it } from 'vitest'
import { cleanAddress, cleanTitle, HIDDEN, siteFromInput, toSample } from '../../src/core/privacy'
import type { RawWindow } from '../../src/core/types'

const none = { excludedApps: [], excludedSites: [] }
const browser = (more: Partial<RawWindow> = {}): RawWindow => ({
  app: 'Comet', appId: 'ai.perplexity.comet', path: '', title: 'Offer 12', browser: true, privateWindow: false,
  url: 'https://me:secret@www.example.com/a/b?token=1#part', ...more,
})

describe('addresses', () => {
  it('drops user info, query and fragment', () => {
    expect(cleanAddress('https://me:pw@www.example.com:8443/a?x=1#y'))
      .toEqual({ address: 'https://www.example.com:8443/a', site: 'example.com' })
    expect(cleanAddress('https://example.com/?q=private')).toEqual({ address: 'https://example.com', site: 'example.com' })
  })
  it.each(['chrome://settings', 'file:///Users/someone/tax.pdf', 'about:blank', 'data:text/html,x', 'nonsense', '', null])(
    'keeps nothing of %s', (url) => expect(cleanAddress(url)).toBeNull())
  it('reads what a person types as a site', () => {
    expect(siteFromInput(' https://www.Bank.example/login?x ')).toBe('bank.example')
    expect(siteFromInput('bank.example')).toBe('bank.example')
    expect(siteFromInput('not a site')).toBeNull()
    expect(siteFromInput('word')).toBeNull()
  })
})

describe('titles', () => {
  it('ignores counters and dots that come and go', () => {
    expect(cleanTitle('(3) Inbox')).toBe('Inbox')
    expect(cleanTitle('● main.ts')).toBe('main.ts')
    expect(cleanTitle('(2026) Plan')).toBe('Plan')
    expect(cleanTitle('  \n ')).toBeNull()
  })
})

describe('what may be stored', () => {
  it('keeps app, title and clean address', () => {
    expect(toSample(browser(), none)).toEqual({
      app: 'Comet', appId: 'ai.perplexity.comet', title: 'Offer 12', hidden: false,
      address: 'https://www.example.com/a/b', site: 'example.com',
    })
  })
  it('hides private windows', () => expect(toSample(browser({ privateWindow: true }), none)).toEqual(HIDDEN))
  it('keeps only the app if the browser does not say whether a window is private', () => {
    const sample = toSample(browser({ privateWindow: null }), none)
    expect(sample).toMatchObject({ app: 'Comet', title: null, address: null, site: null })
  })
  it('hides excluded sites with their subdomains, but not lookalikes', () => {
    const excluded = { excludedApps: [], excludedSites: ['example.com'] }
    expect(toSample(browser({ url: 'https://login.example.com/x' }), excluded)).toEqual(HIDDEN)
    expect(toSample(browser({ url: 'https://notexample.com/' }), excluded).hidden).toBe(false)
  })
  it.each([['1Password', 'com.1password.1password'], ['Passwords', 'com.apple.Passwords'], ['KeePassXC', 'org.keepassxc.keepassxc']])(
    'always hides %s', (app, appId) =>
      expect(toSample({ app, appId, path: '', title: 'Bank', url: null, browser: false, privateWindow: null }, none)).toEqual(HIDDEN))
  it('hides excluded apps by name or id', () => {
    const raw = { app: 'Diary', appId: 'test.diary', path: '', title: 'x', url: null, browser: false, privateWindow: null }
    expect(toSample(raw, { ...none, excludedApps: ['test.Diary'] })).toEqual(HIDDEN)
    expect(toSample(raw, { ...none, excludedApps: ['diary'] })).toEqual(HIDDEN)
    expect(toSample(raw, none).hidden).toBe(false)
  })
})
