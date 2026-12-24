import type { RawWindow, Sample } from './types'

export const HIDDEN: Sample = {
  app: 'Hidden', appId: '', title: null, address: null, site: null, hidden: true,
}

/** Never recorded with a name, whatever the settings say. */
const PASSWORD_APPS = [
  '1password', 'bitwarden', 'keepass', 'macpass', 'strongbox', 'dashlane', 'lastpass', 'enpass',
  'protonpass', 'proton pass', 'nordpass', 'roboform', 'keychainaccess', 'keychain access',
  'com.apple.passwords',
]

export interface Exclusions {
  excludedApps: string[]
  excludedSites: string[]
}

/** Without user info, query and fragment. null for anything that is not a web page. */
export function cleanAddress(url: string | null): { address: string; site: string } | null {
  if (!url || !URL.canParse(url)) return null
  const { protocol, hostname, host, pathname } = new URL(url)
  if ((protocol !== 'https:' && protocol !== 'http:') || !hostname) return null
  return {
    address: `${protocol}//${host}${pathname === '/' ? '' : pathname}`.slice(0, 500),
    site: hostname.replace(/^www\./, '').replace(/\.$/, ''),
  }
}

/** Unread counts and "changed" dots come and go. They are no other piece of work. */
export function cleanTitle(title: string | null): string | null {
  const text = (title ?? '')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/^\s*(?:[([]\d+\+?[)\]]|[●•*✳])\s*/u, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text ? text.slice(0, 300) : null
}

/** What a person types as a site: "https://www.Bank.com/login" is "bank.com". */
export function siteFromInput(text: string): string | null {
  const typed = text.trim().toLowerCase()
  const site = cleanAddress(/^https?:\/\//.test(typed) ? typed : `https://${typed}`)?.site
  return site && /^[^\s.]+(\.[^\s.]+)+$/.test(site) ? site : null
}

export const isSiteExcluded = (site: string, excluded: string[]): boolean =>
  excluded.some((one) => site === one || site.endsWith(`.${one}`))

export function isAppExcluded(app: string, appId: string, excluded: string[]): boolean {
  const names = [app.toLowerCase(), appId.toLowerCase()]
  return PASSWORD_APPS.some((one) => names.some((name) => name.includes(one))) ||
    excluded.some((one) => names.includes(one.toLowerCase()))
}

export function toSample(raw: RawWindow, { excludedApps, excludedSites }: Exclusions): Sample {
  if (isAppExcluded(raw.app, raw.appId, excludedApps)) return HIDDEN
  const plain = { app: raw.app, appId: raw.appId, hidden: false }
  if (raw.browser) {
    if (raw.privateWindow) return HIDDEN
    // It could be a private window, so only the app counts.
    if (raw.privateWindow === null) return { ...plain, title: null, address: null, site: null }
  }
  const page = raw.browser ? cleanAddress(raw.url) : null
  if (page && isSiteExcluded(page.site, excludedSites)) return HIDDEN
  return {
    ...plain, title: cleanTitle(raw.title), address: page?.address ?? null, site: page?.site ?? null,
  }
}
