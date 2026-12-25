import type { Settings } from '../core/api'
import { siteFromInput } from '../core/privacy'
import { DAYS_KEPT, PICTURE_DAYS, type Store } from './store'

const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
const unique = (all: string[]): string[] => [...new Set(all)].slice(0, 200)

/** Also for what comes from the window, so nothing in it is trusted. */
export function readSettings(value: unknown): Settings {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Settings, unknown>>
  return {
    excludedApps: unique(texts(given.excludedApps).map((one) => one.trim().slice(0, 200)).filter(Boolean)),
    excludedSites: unique(texts(given.excludedSites).map(siteFromInput).filter((one) => one !== null)),
    keepDays: DAYS_KEPT.find((days) => days === given.keepDays) ?? 90,
    openAtLogin: given.openAtLogin === true,
    aiNames: given.aiNames === true,
    understand: given.understand === true,
    keepPictures: PICTURE_DAYS.find((days) => days === given.keepPictures) ?? 7,
  }
}

export const loadSettings = (store: Store): Settings => readSettings(store.setting('settings'))
