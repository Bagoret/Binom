import type { BlockDetail, BlockView, DayView, RangeView, RepeatsView } from '../core/api'
import { findRepeats, type Repeat } from '../core/repeats'
import { totalApps, totalCategories, totalTasks } from '../core/summary'
import { findTasks } from '../core/tasks'
import { addDays } from '../core/time'
import type { Category, Edits, Lesson, TaskBlock } from '../core/types'
import type { Store } from './store'

const REPEAT_DAYS = 60

function toView({ sessions: _, words: __, anchor: ___, ...view }: TaskBlock): BlockView {
  return view
}

/** Reads the store through the analysis, and writes what the user corrects. */
export class Journal {
  constructor(private readonly store: Store) {}

  /** Days are analysed one by one, so a task never goes over midnight. */
  blocks(from: string, to = from, edits: Edits = this.store.edits()): TaskBlock[] {
    const days = new Map<string, TaskBlock['sessions']>()
    for (const session of this.store.sessions(from, to)) {
      const day = days.get(session.day)
      if (day) day.push(session)
      else days.set(session.day, [session])
    }
    return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([, sessions]) => findTasks(sessions, edits))
  }

  day(day: string): DayView {
    const blocks = this.blocks(day)
    return {
      day, firstDay: this.store.firstDay(), blocks: blocks.map(toView), categories: totalCategories(blocks),
      active: blocks.reduce((ms, block) => ms + block.active, 0),
    }
  }

  block(id: number, day: string): BlockDetail | null {
    const blocks = this.blocks(day)
    const at = this.position(blocks, id)
    const block = blocks[at]
    return block ? { ...toView(block), sessions: block.sessions, canMerge: at > 0 } : null
  }

  range(from: string, to: string): RangeView {
    const blocks = this.blocks(from, to)
    return {
      from, to, tasks: totalTasks(blocks), categories: totalCategories(blocks),
      apps: totalApps(blocks.flatMap((block) => block.sessions)),
      active: blocks.reduce((ms, block) => ms + block.active, 0),
    }
  }

  repeats(today: string): RepeatsView {
    return { days: REPEAT_DAYS, repeats: findRepeats(this.blocks(addDays(today, 1 - REPEAT_DAYS), today)) }
  }

  repeat(today: string, id: string): Repeat | null {
    return this.repeats(today).repeats.find((one) => one.id === id) ?? null
  }

  rename(id: number, day: string, name: string): void {
    this.correct(id, day, 'name', name)
  }

  recategorize(id: number, day: string, category: Category): void {
    this.correct(id, day, 'category', category)
  }

  mergeUp(id: number, day: string): void {
    const blocks = this.blocks(day)
    const at = this.position(blocks, id)
    if (at <= 0) return
    const above = blocks[at - 1]!
    // The merged block keeps the name that the user sees above.
    const lower = blocks[at]!
    const edits = this.store.edits()
    this.store.setBorder(lower.id, 'join')
    if (lower.sessions.some((one) => edits.names.has(one.id)) || above.nameFrom === 'you') {
      this.store.setForBlock('name', [...above.sessions, ...lower.sessions].map((one) => one.id), above.name, null)
    }
    if (lower.sessions.some((one) => edits.categories.has(one.id)) || above.categoryFrom === 'you') {
      this.store.setForBlock('category', [...above.sessions, ...lower.sessions].map((one) => one.id), above.category, null)
    }
  }

  split(session: number): void {
    this.store.setBorder(session, 'cut')
  }

  private correct(id: number, day: string, kind: 'name' | 'category', value: string): void {
    const blocks = this.blocks(day)
    const block = blocks[this.position(blocks, id)]
    if (!block) return
    const lesson: Lesson | null = block.mixed || block.anchor === 'hidden' ? null : {
      anchor: block.anchor, words: block.words,
      name: kind === 'name' ? value : null, category: kind === 'category' ? (value as Category) : null,
    }
    this.store.setForBlock(kind, block.sessions.map((one) => one.id), value, lesson)
  }

  /** While a day goes on, a block can get other borders. Then the one with this session is meant. */
  private position(blocks: TaskBlock[], id: number): number {
    return blocks.findIndex((block) => block.sessions.some((one) => one.id === id))
  }
}
