// Made-up work of a made-up person, for `npm run demo`, tests and the pictures in the README.
import { cleanAddress } from '../core/privacy'
import { addDays, MINUTE, SECOND } from '../core/time'
import type { Sample } from '../core/types'
import type { Automation, Probe, Reading } from './probe'
import type { Store } from './store'

const APPS: Record<string, [id: string, path: string]> = {
  'Google Chrome': ['com.google.Chrome', '/Applications/Google Chrome.app'],
  Calendar: ['com.apple.iCal', '/System/Applications/Calendar.app'],
  Mail: ['com.apple.mail', '/System/Applications/Mail.app'],
  Notes: ['com.apple.Notes', '/System/Applications/Notes.app'],
  Finder: ['com.apple.finder', '/System/Library/CoreServices/Finder.app'],
  Preview: ['com.apple.Preview', '/System/Applications/Preview.app'],
  Terminal: ['com.apple.Terminal', '/System/Applications/Utilities/Terminal.app'],
  Messages: ['com.apple.MobileSMS', '/System/Applications/Messages.app'],
  FaceTime: ['com.apple.FaceTime', '/System/Applications/FaceTime.app'],
}
type Part = [minutes: number, app: string, title?: string, url?: string]

const web = (minutes: number, title: string, url: string): Part => [minutes, 'Google Chrome', title, url]
const SHEET = 'https://docs.google.com/spreadsheets/d/example-ad-spend/edit'
const OFFER = 'https://docs.google.com/document/d/example-spring-offer/edit'
const pause = (minutes: number): Part => [minutes, '-']

const report = (stretch: number): Part[] => [
  web(4 * stretch, 'Campaigns - Google Ads', 'https://ads.google.com/aw/campaigns'),
  web(3 * stretch, 'Campaigns - Meta Ads Manager', 'https://adsmanager.facebook.com/adsmanager/manage/campaigns'),
  web(9 * stretch, 'Weekly ad spend - Google Sheets', SHEET),
  web(2, 'Campaigns - Google Ads', 'https://ads.google.com/aw/campaigns'),
  web(5 * stretch, 'Weekly ad spend - Google Sheets', SHEET),
  [2, 'Mail', 'Weekly ad spend'],
]
const orders = (count: number): Part[] => [
  web(6, 'Orders - Lumen Candles - Shopify', 'https://admin.shopify.com/store/lumen-example/orders'),
  [2, 'Preview', 'Packing slips.pdf'],
  web(count, 'Orders - Lumen Candles - Shopify', 'https://admin.shopify.com/store/lumen-example/orders'),
  [1.5, 'Preview', 'Packing slips.pdf'],
  web(2, 'Orders - Lumen Candles - Shopify', 'https://admin.shopify.com/store/lumen-example/orders'),
]
const mail = (minutes: number): Part[] => [[minutes, 'Mail', 'Inbox'], [1, 'Calendar', 'Calendar'], [3, 'Mail', 'Inbox']]
const offer: Part[] = [
  web(24, 'Spring offer landing page - Google Docs', OFFER), [1, 'Messages', 'Team'],
  web(13, 'Spring offer landing page - Google Docs', OFFER), [2, 'Notes', 'Ideas'],
  web(16, 'Spring offer landing page - Google Docs', OFFER),
]
const design: Part[] = [
  web(27, 'Spring banner set - Figma', 'https://www.figma.com/design/example-banner/Spring-banner-set'),
  [2, 'Finder', 'Exports'], web(14, 'Spring banner set - Figma', 'https://www.figma.com/design/example-banner/Spring-banner-set'),
]
const research: Part[] = [
  web(7, 'soy wax supplier europe - Google Search', 'https://www.google.com/search'),
  web(18, 'Soy wax wholesale prices | Waxworks Example', 'https://waxworks.example/wholesale'),
  web(6, 'Soy wax wholesale prices | Waxworks Example', 'https://waxworks.example/shipping'),
]
const code: Part[] = [
  web(12, 'lumen-example/theme: Cart drawer fixes - GitHub', 'https://github.com/lumen-example/theme/pull/14'),
  [19, 'Terminal', 'theme — npm run dev'], web(8, 'lumen-example/theme: Cart drawer fixes - GitHub', 'https://github.com/lumen-example/theme/pull/14'),
]
const call: Part[] = [[31, 'FaceTime', 'FaceTime']]
const secret: Part[] = [[9, 'Hidden']]

const DAYS: Part[][] = [
  [...mail(9), ...report(1), pause(14), ...offer, pause(46), ...orders(7), ...design, pause(12), ...call, ...secret, ...code],
  [...mail(12), ...orders(5), pause(11), ...research, ...offer, pause(52), ...code, pause(15), ...design, ...mail(6)],
  [...orders(8), ...mail(7), pause(13), ...report(1.2), ...call, pause(48), ...offer, ...secret, ...research],
  [...mail(10), ...design, pause(12), ...orders(6), pause(55), ...code, ...code, pause(18), ...offer],
  [...mail(8), ...report(0.9), pause(12), ...orders(9), ...research, pause(50), ...call, ...design, ...mail(5)],
]

/** The last day goes on until the clock of the example. */
const LAST_DAY: Part[] = [...DAYS[0]!, pause(13), ...research, ...offer, ...orders(6), ...mail(7), ...design]

function toSample([, app, title, url]: Part): Sample {
  if (app === 'Hidden') return { app, appId: '', title: null, address: null, site: null, hidden: true }
  const page = cleanAddress(url ?? null)
  return { app, appId: APPS[app]![0], title: title ?? null, address: page?.address ?? null, site: page?.site ?? null, hidden: false }
}

/** The clock of the example: it starts at 16:20 on a Thursday. */
export const EXAMPLE_NOW = Date.UTC(2026, 2, 12, 16, 20)
export const EXAMPLE_TODAY = '2026-03-12'

export function fillExample(store: Store): void {
  for (const [name, [id, path]] of Object.entries(APPS)) store.noteApp(id, name, path)
  for (let back = 9; back >= 0; back--) {
    const day = addDays(EXAMPLE_TODAY, -back)
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    let at = Date.parse(`${day}T08:4${back % 6}:00Z`)
    for (const part of back === 0 ? LAST_DAY : DAYS[(9 - back) % DAYS.length]!) {
      const end = at + part[0] * MINUTE
      if (day === EXAMPLE_TODAY && end > EXAMPLE_NOW - MINUTE) break
      if (part[1] !== '-') store.open(toSample(part), at, end, 0, day)
      at = end + (part[1] === '-' ? 0 : SECOND)
    }
  }
}

export class ExampleProbe implements Probe {
  /** `automation` "open" is a Mac on which nothing was allowed yet. */
  constructor(private automation: Automation) {}

  read = (): Promise<Reading> => {
    const open = this.automation === 'granted'
    return Promise.resolve({
      titles: open, automation: this.automation,
      window: {
        app: 'Google Chrome', appId: 'com.google.Chrome', path: APPS['Google Chrome']![1], browser: true,
        privateWindow: open ? false : null, title: open ? 'Spring offer landing page - Google Docs' : null, url: open ? OFFER : null,
      },
    })
  }
  askBrowser = (): Promise<Automation> => { this.automation = 'granted'; return this.checkBrowser() }
  checkBrowser = (): Promise<Automation> => Promise.resolve(this.automation)
  close = (): void => undefined
}
