import type { BrowserState, Permission } from './api'

export type Missing = { what: 'titles' } | {
  what: 'browser'; appId: string; name: string
  /** true: macOS will ask. false: it was refused, only System Settings can change it */
  ask: boolean
}

/** All that is still closed, so that no missing permission hides another one. */
export function missingAccess(titles: Permission, browsers: BrowserState[]): Missing[] {
  const missing: Missing[] = titles === 'missing' ? [{ what: 'titles' }] : []
  for (const { appId, name, access, visible } of browsers) {
    if (access !== 'open' && access !== 'denied') continue
    // Accessibility alone can be enough. `visible` tells whether it was.
    if (titles !== 'missing' && visible !== false) continue
    missing.push({ what: 'browser', appId, name, ask: access === 'open' })
  }
  return missing
}
