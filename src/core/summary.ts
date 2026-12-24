import { placeLabel } from './places'
import { taskKey } from './tasks'
import type { Category, Session, TaskBlock } from './types'

export interface TaskTotal { key: string; name: string; category: Category; ms: number; blocks: number; days: number; lastDay: string }
export interface CategoryTotal { category: Category; ms: number }
export interface TitleTotal { label: string; ms: number }
export interface SiteTotal { label: string; ms: number; titles: TitleTotal[] }
export interface AppTotal { app: string; appId: string; hidden: boolean; ms: number; sites: SiteTotal[] }

export function totalTasks(blocks: TaskBlock[]): TaskTotal[] {
  const totals = new Map<string, TaskTotal & { seen: Set<string> }>()
  for (const block of blocks) {
    const key = taskKey(block)
    const total = totals.get(key) ?? {
      key, name: block.name, category: block.category, ms: 0, blocks: 0, days: 0, lastDay: block.day,
      seen: new Set<string>(),
    }
    total.name = block.name
    total.category = block.category
    total.lastDay = block.day
    total.ms += block.active
    total.blocks += 1
    total.days = total.seen.add(block.day).size
    totals.set(key, total)
  }
  return [...totals.values()].map(({ seen: _, ...total }) => total).sort((a, b) => b.ms - a.ms)
}

export function totalCategories(blocks: TaskBlock[]): CategoryTotal[] {
  const totals = new Map<Category, number>()
  for (const { category, active } of blocks) totals.set(category, (totals.get(category) ?? 0) + active)
  return [...totals].map(([category, ms]) => ({ category, ms })).sort((a, b) => b.ms - a.ms)
}

export function totalApps(sessions: Session[]): AppTotal[] {
  const apps = new Map<string, AppTotal>()
  for (const session of sessions) {
    const ms = session.end - session.start
    const key = session.hidden ? 'hidden' : session.appId || session.app
    const app = apps.get(key) ??
      { app: session.app, appId: session.appId, hidden: session.hidden, ms: 0, sites: [] }
    app.ms += ms
    apps.set(key, app)
    if (session.hidden || (!session.site && !session.title)) continue
    const label = session.site ? placeLabel(session) : ''
    let site = app.sites.find((one) => one.label === label)
    if (!site) app.sites.push((site = { label, ms: 0, titles: [] }))
    site.ms += ms
    const title = session.title ?? 'No title'
    const known = site.titles.find((one) => one.label === title)
    if (known) known.ms += ms
    else site.titles.push({ label: title, ms })
  }
  const order = (a: { ms: number }, b: { ms: number }): number => b.ms - a.ms
  const all = [...apps.values()].sort(order)
  for (const app of all) {
    app.sites.sort(order)
    for (const site of app.sites) site.titles.sort(order)
  }
  return all
}
