import { cleanAddress } from '../../src/core/privacy'
import { dayOf, MINUTE } from '../../src/core/time'
import type { Session } from '../../src/core/types'

/** 2026-03-02 is a Monday. */
export const MONDAY = Date.parse('2026-03-02T09:00:00Z')

type Part = [minutes: number, app: string, title?: string | null, url?: string | null]

/** Sessions one after the other. An app called "-" is a break. */
export function sessions(parts: Part[], start = MONDAY, firstId = 1, offset = 0): Session[] {
  let at = start
  let id = firstId
  const all: Session[] = []
  for (const [minutes, app, title = null, url = null] of parts) {
    const end = at + minutes * MINUTE
    const page = cleanAddress(url)
    if (app !== '-') {
      const hidden = app === 'Hidden'
      all.push({
        id: id++, start: at, end, offset, day: dayOf(at, offset), app, appId: hidden ? '' : `test.${app}`,
        title, address: page?.address ?? null, site: page?.site ?? null, hidden,
      })
    }
    at = end
  }
  return all
}
