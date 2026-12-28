import type { ClickFacts, MenuFacts } from './menu'
import { toSample, type Exclusions } from './privacy'
import type { RawWindow } from './types'

/** What the helper sees. It never says which characters were typed, only that a field got text. */
export interface TaskEvent {
  what: 'click' | 'typing' | 'key'
  at: number
  window: RawWindow
  element: { role: string; name: string | null; secure: boolean } | null
  /** a password field has the focus, so no picture may be taken */
  secureFocus: boolean
  button?: 'left' | 'right'
  count?: number
  scrolled?: boolean
  key?: string
  facts?: ClickFacts
}

export type StepKind = 'click' | 'double' | 'right' | 'choose' | 'pick' | 'type' | 'password' | 'key' | 'note' | 'hidden' | 'unclear'

/** A part of a picture, each number from 0 to 1. */
export interface Area { x: number; y: number; w: number; h: number }
export interface Picture { file: string; width: number; height: number; mark: Area | null; /** more places that belong to the step, such as the control of a menu */ also?: Area[]; /** the open menu, for a close-up */ close?: Area; /** goes up when it changes */ version: number }

export interface Step {
  id: number
  at: number
  kind: StepKind
  app: string
  appId: string
  site: string | null
  address: string | null
  title: string | null
  element: { role: string; name: string | null } | null
  key: string | null
  scrolled: boolean
  note: string | null
  /** for text fields: is the text another one each time? */
  varies: boolean
  picture: Picture | null
  /** for `pick`: the menu and what was chosen in it */
  menu?: MenuFacts
}

/** Keys that do something. All others only count as typing. */
const KEYS = /^(Enter|Tab|Escape|Delete|Up|Down|Left|Right|Page Up|Page Down|F\d{1,2}|((Ctrl|Option|Shift|Cmd)\+)*(Ctrl|Option|Cmd)\+((Ctrl|Option|Shift|Cmd)\+)*(\S|Enter|Tab|Space|Escape|Delete|Up|Down|Left|Right))$/
const NAME_LIMIT = 120
const PARTS = new Set(['AXGroup', 'AXScrollArea', 'AXWebArea', 'AXList', 'AXTable', 'AXOutline', 'AXSplitGroup', 'AXWindow', 'AXUnknown'])
/** in points */
const PART_HEIGHT = 90

const isSame = (a: Step | undefined, b: Step): boolean =>
  !!a && a.appId === b.appId && a.site === b.site && a.element?.role === b.element?.role && a.element?.name === b.element?.name

/** Adds an event. `picture` is the step that should get a picture now, or null. */
export function addEvent(steps: Step[], event: TaskEvent, rules: Exclusions, nextId = (steps.at(-1)?.id ?? 0) + 1): { steps: Step[]; picture: number | null } {
  const same = { steps, picture: null }
  const last = steps.at(-1)
  const sample = toSample(event.window, rules)
  // Right after a page changed, a click can be told as one on a whole part of the page. All the text in it is no name.
  const isPart = PARTS.has(event.element?.role ?? '') && (event.facts?.frame?.h ?? 0) > PART_HEIGHT
  const name = isPart ? null : event.element?.name?.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT) || null
  const step: Step = {
    id: nextId, at: event.at, kind: 'click', app: sample.app, appId: sample.appId, site: sample.site, address: sample.address, title: sample.title,
    element: event.element && { role: event.element.role, name }, key: null, scrolled: event.scrolled === true, note: null, varies: false, picture: null,
  }
  const add = (kind: StepKind, news: Partial<Step> = {}, takesPicture = !event.secureFocus && !event.element?.secure): { steps: Step[]; picture: number | null } => {
    // A Tab only led to the next field.
    const before = last?.kind === 'key' && last.key === 'Tab' && kind !== 'key' ? steps.slice(0, -1) : steps
    return { steps: [...before, { ...step, kind, ...news }], picture: takesPicture ? step.id : null }
  }
  const change = (news: Partial<Step>): { steps: Step[]; picture: null } => ({ steps: [...steps.slice(0, -1), { ...last!, ...news }], picture: null })

  if (sample.hidden) return last?.kind === 'hidden' ? same : add('hidden', { element: null, scrolled: false }, false)
  if (event.window.browser && event.window.privateWindow === null) {
    return last?.kind === 'unclear' && last.appId === step.appId ? same : add('unclear', { element: null, scrolled: false }, false)
  }
  if (event.element?.secure && event.what !== 'key') {
    return last?.kind === 'password' && isSame(last, step) ? same : add('password', {}, false)
  }
  if (event.what === 'typing') {
    if (last?.kind === 'type' && isSame(last, step)) return same
    if (last?.kind === 'click' && isSame(last, step)) return change({ kind: 'type', varies: true })
    return add('type', { varies: true })
  }
  if (event.what === 'key') {
    const key = event.key ?? ''
    if (!KEYS.test(key) || (last?.kind === 'key' && last.key === key && last.appId === step.appId)) return same
    return add('key', { key })
  }
  if ((event.count ?? 1) > 1 && isSame(last, step)) {
    if (last!.kind === 'double') return same
    if (last!.kind === 'click') return change({ kind: 'double' })
  }
  if (event.button === 'right') return add('right')
  return add(event.element?.role === 'AXMenuItem' ? 'choose' : 'click')
}

/** The part of a picture with the open menu and its control, or null if the menu fills most of it. */
export function closeUp({ mark, also = [], close }: Picture): Area | null {
  if (!close) return null
  const all = [close, ...(mark ? [mark] : []), ...also]
  const [left, top] = [Math.max(0, Math.min(...all.map(({ x }) => x)) - 0.065), Math.max(0, Math.min(...all.map(({ y }) => y)) - 0.05)]
  const [right, bottom] = [Math.min(1, Math.max(...all.map(({ x, w }) => x + w)) + 0.02), Math.min(1, Math.max(...all.map(({ y, h }) => y + h)) + 0.02)]
  return (right - left) * (bottom - top) < 0.45 ? { x: left, y: top, w: right - left, h: bottom - top } : null
}

export const deleteStep = (steps: Step[], id: number): Step[] => steps.filter((step) => step.id !== id)
