import type { Step } from './steps'

/** What a step does and where, without what was written there. */
export interface Sign { id: number; act: string; name: string; raw: string }

export const signsOf = (steps: Step[]): Sign[] => steps.filter(({ kind }) => !['note', 'hidden', 'unclear'].includes(kind)).map(({ id, kind, appId, site, element, key }) => {
  const raw = element?.name ?? ''
  return { id, act: `${site ?? appId} ${kind} ${element?.role ?? ''} ${key ?? ''}`, name: raw.toLowerCase().replace(/\d+/g, '#').trim(), raw }
})

/** 2: the same action. 1: the same kind of thing with another name, such as another row of a list. */
const match = (a: Sign, b: Sign): number => (a.act !== b.act ? 0 : a.name === b.name ? 2 : a.name && b.name ? 1 : 0)

/** The best way to lay two runs side by side, in their order. */
function align(a: Sign[], b: Sign[]): [Sign, Sign][] {
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const both = match(a[i]!, b[j]!)
      best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, both > 0 ? both + best[i + 1]![j + 1]! : 0)
    }
  }
  const pairs: [Sign, Sign][] = []
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const both = match(a[i]!, b[j]!)
    if (both > 0 && best[i]![j] === both + best[i + 1]![j + 1]!) pairs.push([a[i++]!, b[j++]!])
    else if (best[i]![j] === best[i + 1]![j]) i++
    else j++
  }
  return pairs
}

/** Are these two runs of the same task? Titles never count. */
export function isAlike(a: Sign[], b: Sign[]): boolean {
  if (a.length < 2 || b.length < 2 || Math.min(a.length, b.length) * 2.5 < Math.max(a.length, b.length)) return false
  const pairs = align(a, b)
  const points = pairs.reduce((sum, [x, y]) => sum + match(x, y), 0)
  const same = pairs.filter(([x, y]) => match(x, y) === 2).length
  return points / (a.length + b.length) >= 0.6 && same * 2 >= Math.min(a.length, b.length)
}

export interface Seen { seen: number; of: number; changes: boolean }

/** For each step of a run: in how many runs it was done, and whether its name was another one. */
export function compareRuns(steps: Step[], others: Step[][]): Map<number, Seen> {
  const own = signsOf(steps)
  const found = new Map(own.map(({ id }) => [id, { seen: 1, of: others.length + 1, changes: false }]))
  for (const other of others) {
    for (const [mine, theirs] of align(own, signsOf(other))) {
      const one = found.get(mine.id)!
      one.seen++
      if (mine.raw !== theirs.raw) one.changes = true
    }
  }
  return found
}
