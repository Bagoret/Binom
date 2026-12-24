import { anchorOf, categoryOf, placeLabel, projectWords, subjectOf } from './places'
import { MINUTE } from './time'
import type { Category, Edits, Lesson, NameSource, Place, Session, TaskBlock } from './types'

/** A visit elsewhere up to this long does not split a task. */
export const SHORT_VISIT = 3 * MINUTE
/** A break this long ends a task. */
export const LONG_BREAK = 10 * MINUTE
/** Less than this alone is no task. */
const TINY = 90_000

export const MIXED = 'Short visits'

const length = (session: Session): number => session.end - session.start
const sum = (sessions: Session[]): number => sessions.reduce((ms, one) => ms + length(one), 0)

/** Places and words of the task that is being put together. */
class Topic {
  private readonly anchors = new Set<string>()
  private readonly words = new Set<string>()
  private readonly wordless = new Set<string>()

  add(session: Session): void {
    const anchor = anchorOf(session)
    const words = projectWords(session)
    this.anchors.add(anchor)
    if (words.length === 0) this.wordless.add(anchor)
    for (const word of words) this.words.add(word)
  }

  includes(session: Session): boolean {
    const anchor = anchorOf(session)
    const words = projectWords(session)
    if (words.some((word) => this.words.has(word))) return !session.hidden
    if (!this.anchors.has(anchor)) return false
    // The same app with another document is other work, but a chat app is not.
    return !anchor.startsWith('app:') || words.length === 0 || this.wordless.has(anchor) ||
      categoryOf(session) === 'Communication'
  }
}

/** The positions where a new task starts, without what the user changed. */
function findStarts(sessions: Session[]): number[] {
  const starts: number[] = []
  let at = 0
  while (at < sessions.length) {
    starts.push(at)
    const topic = new Topic()
    topic.add(sessions[at]!)
    let away = -1 // where the visit elsewhere began
    let next = at + 1
    for (; next < sessions.length; next++) {
      const session = sessions[next]!
      if (session.start - sessions[next - 1]!.end > LONG_BREAK) break
      if (topic.includes(session)) {
        topic.add(session)
        away = -1
      } else {
        if (away < 0) away = next
        if (session.end - sessions[away]!.start > SHORT_VISIT) break
      }
    }
    at = away >= 0 ? away : next
  }
  return starts
}

/** Tiny pieces next to each other become one block, and a single one goes to its neighbour. */
function joinTiny(sessions: Session[], starts: number[]): number[] {
  const pieces = starts.map((from, i) => sessions.slice(from, starts[i + 1]))
  const groups: { sessions: Session[]; tiny: boolean }[] = []
  const isNear = (a: Session[], b: Session[]): boolean => b[0]!.start - a.at(-1)!.end <= LONG_BREAK
  for (const piece of pieces) {
    const tiny = sum(piece) < TINY
    const last = groups.at(-1)
    if (tiny && last?.tiny && isNear(last.sessions, piece)) last.sessions.push(...piece)
    else groups.push({ sessions: [...piece], tiny })
  }
  const kept: Session[][] = []
  groups.forEach((group, i) => {
    const before = kept.at(-1)
    const after = groups[i + 1]
    if (group.tiny && sum(group.sessions) < TINY) {
      if (before && isNear(before, group.sessions)) {
        before.push(...group.sessions)
        return
      }
      if (after && isNear(group.sessions, after.sessions)) {
        after.sessions.unshift(...group.sessions)
        return
      }
    }
    kept.push(group.sessions)
  })
  let position = 0
  return kept.map((group) => (position += group.length) - group.length)
}

function byTime<K>(sessions: Session[], keyOf: (session: Session) => K | null): [K, number][] {
  const times = new Map<K, number>()
  for (const session of sessions) {
    const key = keyOf(session)
    if (key !== null) times.set(key, (times.get(key) ?? 0) + Math.max(1, length(session)))
  }
  return [...times].sort((a, b) => b[1] - a[1])
}

function placesOf(sessions: Session[]): Place[] {
  const places = new Map<string, Place>()
  for (const session of sessions) {
    if (session.hidden) continue
    const label = placeLabel(session)
    const place = places.get(label) ??
      { label, app: session.app, appId: session.appId, site: session.site, ms: 0 }
    place.ms += length(session)
    places.set(label, place)
  }
  return [...places.values()].sort((a, b) => b.ms - a.ms)
}

function nameOf(sessions: Session[], anchor: string, category: Category): string {
  const own = sessions.filter((session) => anchorOf(session) === anchor)
  const first = own[0]!
  if (first.hidden) return 'Hidden'
  const label = placeLabel(first)
  if (category === 'Communication') {
    return /mail|outlook/i.test(label) ? `Email in ${label}` : `Messages in ${label}`
  }
  const best = byTime(own, subjectOf)[0]
  // Many pages with no main one: the place says more than one of its pages.
  if (!best || best[1] < sum(own) * 0.35) return label
  const [subject] = best
  const telling = own.some((one) => subjectOf(one) === subject && projectWords(one).length > 0)
  const name = telling ? subject : `${label}: ${subject}` // "Campaigns" alone says little
  return name.length > 80 ? `${name.slice(0, 79).trimEnd()}…` : name
}

function isSimilar(lesson: Lesson, words: string[]): boolean {
  if (lesson.words.length === 0) return true
  const shared = words.filter((word) => lesson.words.includes(word)).length
  return shared / new Set([...lesson.words, ...words]).size >= 0.5
}

function describe(sessions: Session[], edits: Edits): TaskBlock {
  const first = sessions[0]!
  const last = sessions.at(-1)!
  const anchors = byTime(sessions, anchorOf)
  const [anchor, anchorTime] = anchors[0]!
  const mixed = anchors.length >= 3 && anchorTime < sum(sessions) * 0.35
  const own = sessions.filter((session) => anchorOf(session) === anchor)
  const words = [...new Set(byTime(own, subjectOf).slice(0, 1).flatMap(([subject]) =>
    projectWords(own.find((session) => subjectOf(session) === subject)!)))]

  let category: Category = mixed ? 'Other' : byTime(sessions, categoryOf)[0]![0]
  let name = mixed ? MIXED : nameOf(sessions, anchor, categoryOf(own[0]!))
  let nameFrom: NameSource = 'rule'
  let categoryFrom: NameSource = 'rule'

  const ai = sessions.map(({ id }) => edits.aiNames.get(id)).find((one) => one)
  if (ai) {
    ({ name, category } = ai)
    nameFrom = categoryFrom = 'ai'
  }
  if (!mixed && anchor !== 'hidden') {
    const lessons = edits.lessons.filter((lesson) => lesson.anchor === anchor && isSimilar(lesson, words))
    const learnedName = lessons.find((lesson) => lesson.name)?.name
    const learnedCategory = lessons.find((lesson) => lesson.category)?.category
    if (learnedName) [name, nameFrom] = [learnedName, 'remembered']
    if (learnedCategory) [category, categoryFrom] = [learnedCategory, 'remembered']
  }
  const givenName = sessions.map(({ id }) => edits.names.get(id)).find((one) => one)
  const givenCategory = sessions.map(({ id }) => edits.categories.get(id)).find((one) => one)
  if (givenName) [name, nameFrom] = [givenName, 'you']
  if (givenCategory) [category, categoryFrom] = [givenCategory, 'you']

  return {
    id: first.id, sessions, start: first.start, end: last.end, offset: first.offset, day: first.day,
    active: sum(sessions), name, nameFrom, category, categoryFrom, anchor, words,
    places: placesOf(sessions), mixed,
  }
}

/** The task blocks of one day. The sessions are in the order of time. */
export function findTasks(sessions: Session[], edits: Edits): TaskBlock[] {
  if (sessions.length === 0) return []
  const starts = new Set(joinTiny(sessions, findStarts(sessions)))
  sessions.forEach((session, i) => {
    if (i > 0 && edits.joins.has(session.id)) starts.delete(i)
    if (edits.cuts.has(session.id)) starts.add(i)
  })
  const ordered = [...starts].sort((a, b) => a - b)
  return ordered.map((from, i) => describe(sessions.slice(from, ordered[i + 1]), edits))
}

const MONTH = /\b(jan|feb|m[aä]r|apr|ma[iy]|jun|jul|aug|sep|o[ck]t|nov|de[cz])\p{L}*\b/gu

/** The same work on another day has the same key: numbers and dates do not count. */
export function taskKey(block: Pick<TaskBlock, 'name'>): string {
  const name = block.name.toLowerCase()
  const bare = name.replace(MONTH, ' ').replace(/[\p{N}\p{P}\p{S}\s]+/gu, ' ').trim()
  return bare.length >= 3 ? bare : name.trim()
}
