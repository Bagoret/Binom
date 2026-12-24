import { placeLabel } from './places'
import { taskKey } from './tasks'
import { HOUR, MINUTE } from './time'
import type { Category, Session, TaskBlock } from './types'

export const MIN_OCCASIONS = 3
const SAME_OCCASION = HOUR / 2

export interface Step { label: string; app: string; site: string | null; page: string | null; seenIn: number }
export interface Occasion { block: number; day: string; start: number; offset: number; ms: number }
export interface Repeat {
  id: string
  kind: 'task' | 'sequence'
  name: string
  category: Category
  count: number
  total: number
  average: number
  steps: Step[]
  occasions: Occasion[]
}

interface Visit { label: string; session: Session; ms: number }

/** The places of a block in their order, without glances and without repeats in a row. */
function visitsOf(sessions: Session[]): Visit[] {
  const visits: Visit[] = []
  for (const session of sessions) {
    const ms = session.end - session.start
    if (session.hidden || ms < 4000) continue
    const label = placeLabel(session)
    const last = visits.at(-1)
    if (last?.label === label) last.ms += ms
    else visits.push({ label, session, ms })
  }
  return visits
}

const pagePath = (session: Session): string | null =>
  session.address ? new URL(session.address).pathname.replace(/\/$/, '') || null : null

function usualSteps(runs: Visit[][]): Step[] {
  const places = new Map<string, { positions: number[]; session: Session; pages: Map<string, number> }>()
  for (const run of runs) {
    const seen = new Set<string>()
    run.forEach(({ label, session }, i) => {
      if (seen.has(label)) return
      seen.add(label)
      const place = places.get(label) ??
        { positions: [] as number[], session, pages: new Map<string, number>() }
      place.positions.push(run.length > 1 ? i / (run.length - 1) : 0)
      const page = pagePath(session)
      if (page) place.pages.set(page, (place.pages.get(page) ?? 0) + 1)
      places.set(label, place)
    })
  }
  const middle = (all: number[]): number => all.reduce((a, b) => a + b, 0) / all.length
  return [...places]
    .filter(([, { positions }]) => positions.length * 2 >= runs.length)
    .sort((a, b) => middle(a[1].positions) - middle(b[1].positions))
    .map(([label, { session, positions, pages }]) => ({
      label, app: session.app, site: session.site, seenIn: positions.length,
      page: [...pages].find(([, count]) => count * 2 > runs.length)?.[0] ?? null,
    }))
}

function repeatedTasks(blocks: TaskBlock[]): Repeat[] {
  const groups = new Map<string, TaskBlock[]>()
  for (const block of blocks) {
    if (block.mixed || block.anchor === 'hidden' || block.active < MINUTE) continue
    const key = taskKey(block)
    groups.set(key, [...(groups.get(key) ?? []), block])
  }
  return [...groups].flatMap(([key, group]) => {
    const occasions: { blocks: TaskBlock[] }[] = []
    for (const block of group) {
      const last = occasions.at(-1)
      if (last && block.start - last.blocks.at(-1)!.end < SAME_OCCASION) last.blocks.push(block)
      else occasions.push({ blocks: [block] })
    }
    if (occasions.length < MIN_OCCASIONS) return []
    const total = group.reduce((ms, block) => ms + block.active, 0)
    const latest = group.at(-1)!
    return [{
      id: `task:${key}`, kind: 'task' as const, name: latest.name, category: latest.category,
      count: occasions.length, total, average: total / occasions.length,
      steps: usualSteps(occasions.map((one) => visitsOf(one.blocks.flatMap((block) => block.sessions)))),
      occasions: occasions.map(({ blocks: [first, ...rest] }) => ({
        block: first!.id, day: first!.day, start: first!.start, offset: first!.offset,
        ms: [first!, ...rest].reduce((ms, block) => ms + block.active, 0),
      })),
    }]
  })
}

/** Three to five places one after the other, also across tasks. */
function repeatedSequences(sessions: Session[], blockOf: Map<number, TaskBlock>): Repeat[] {
  const visits = visitsOf(sessions)
  const found = new Map<string, { runs: Visit[][]; end: number }>()
  for (let size = 5; size >= 3; size--) {
    for (let from = 0; from + size <= visits.length; from++) {
      const run = visits.slice(from, from + size)
      if (new Set(run.map(({ label }) => label)).size !== size) continue
      if (run.some(({ session }, i) => i > 0 && session.start - run[i - 1]!.session.end > 5 * MINUTE)) continue
      const key = run.map(({ label }) => label).join(' > ')
      const entry = found.get(key) ?? { runs: [], end: -1 }
      if (from <= entry.end) continue
      entry.runs.push(run)
      entry.end = from + size - 1
      found.set(key, entry)
    }
  }
  const kept: Repeat[] = []
  for (const [key, { runs }] of found) { // the longest come first
    if (runs.length < MIN_OCCASIONS || kept.some(({ id }) => id.includes(key))) continue
    const labels = key.split(' > ')
    // The same places in another order, or most of them, are not another finding.
    if (kept.some(({ steps }) => labels.every((label) => steps.some((step) => step.label === label)))) continue
    const occasions = runs.map((run) => {
      const { id, day, start, offset } = run[0]!.session
      return { block: blockOf.get(id)?.id ?? id, day, start, offset, ms: run.reduce((ms, one) => ms + one.ms, 0) }
    })
    const total = occasions.reduce((ms, one) => ms + one.ms, 0)
    kept.push({
      id: `sequence:${key}`, kind: 'sequence', name: labels.join(', then '),
      category: blockOf.get(runs.at(-1)![0]!.session.id)?.category ?? 'Other',
      count: runs.length, total, average: total / runs.length, steps: usualSteps(runs), occasions,
    })
  }
  return kept
}

/** Work that came back on at least three occasions, the most time first. */
export function findRepeats(blocks: TaskBlock[]): Repeat[] {
  const ordered = [...blocks].sort((a, b) => a.start - b.start)
  const blockOf = new Map(ordered.flatMap((block) => block.sessions.map(({ id }) => [id, block] as const)))
  const tasks = repeatedTasks(ordered)
  const sequences = repeatedSequences(ordered.flatMap((block) => block.sessions), blockOf)
    .filter((one) => !tasks.some((task) =>
      one.steps.every(({ label }) => task.steps.some((step) => step.label === label))))
  return [...tasks, ...sequences].sort((a, b) => b.total - a.total)
}
