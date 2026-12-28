import type { Area, Step } from './steps'

/** Text that was read in a picture. `told` means that the app itself confirmed the words. The area is in points of the window. */
export interface Line { text: string; told: boolean; confidence: number; area: Area }

/** What the helper adds to a click. */
export interface ClickFacts {
  /** what a list shows. Never the text of a field that a person can write into */
  value: string | null
  /** the menu around the element, if the app tells of one */
  menu: { options: string[]; path: string[] } | null
  point: { x: number; y: number } | null
  frame: Area | null
  size: { w: number; h: number }
}

/** The window at two clicks and after the second one, see native/menu.h. */
export interface Compared {
  /** what came up next to the first click */
  region: Area | null
  /** the second click was in it */
  inside: boolean
  /** it closed after the second click */
  gone: boolean
  /** if it stayed open: did only the clicked row change, as with a tick, or more, as with a submenu? */
  change: 'none' | 'row' | 'more'
  before: Line[]
  menu: Line[]
  after: Line[]
  value: string | null
  pictures: boolean
}

/** `sure`: told by the app. Otherwise read from the picture or guessed from the place, and shown as such. */
export interface Named { text: string; sure: boolean }

export interface MenuFacts {
  /** what the menu belongs to */
  control: Named | null
  /** what it showed before */
  from: Named | null
  /** the choices. Empty if it is unclear which one it was */
  to: Named[]
  /** items on the way to the choice, as in a submenu */
  via: Named[]
  /** the button that ends a choice of several */
  confirm: string | null
  /** the control shows the choice afterwards. Else it is a menu with actions */
  shows: boolean
  /** a text was entered to find the option */
  typed: boolean
  /** every option that could be read */
  options: string[]
}

interface Picked { step: number; name: Named | null; area: Area | null; more: boolean }

/** A click that may have opened a menu, and what was clicked in it. */
export interface OpenMenu { step: Step; facts: ClickFacts; first: Compared | null; picks: Picked[]; options: string[] }

export type Outcome =
  | { is: 'nothing' }
  | { is: 'open'; menu: OpenMenu }
  /** `last` is the step whose picture shows the choice, `marks` its options in points */
  | { is: 'chosen'; menu: MenuFacts; last: number; marks: Area[]; keeps: number[]; /** the open menu */ region: Area | null }
  | { is: 'left' }

const CONFIRM = /^(apply|ok(ay)?|done|save|update|select|übernehmen|anwenden|fertig|speichern|bestätigen|auswählen|appliquer|valider|terminé)$/iu
const TICKS = /^[\u2022\u00b7\u2610-\u2612\u2713\u2714\u25a0-\u25ff\s]+/u
const ARROWS = /\s+[\u25a0-\u25ff\u2304\u2228\u02c5vV✓]$/u
const FIELDS = new Set(['AXTextField', 'AXTextArea', 'AXSearchField'])

const clean = (text: string): string => text.replace(TICKS, '').replace(ARROWS, '').trim()
const loose = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const isSame = (a: string | undefined, b: string | undefined): boolean => !!a && !!b && loose(a) !== '' && loose(a) === loose(b)
const middle = ({ x, y, w, h }: Area): { x: number; y: number } => ({ x: x + w / 2, y: y + h / 2 })
const holds = (area: Area, { x, y }: { x: number; y: number }, edge = 0): boolean => x >= area.x - edge && x <= area.x + area.w + edge && y >= area.y - edge && y <= area.y + area.h + edge
const nameOf = (line: Line | undefined): Named | null => {
  const text = line ? clean(line.text) : ''
  return text && line!.confidence >= 0.5 ? { text, sure: line!.told } : null
}

/** The line on the row of a point, close to it. */
function lineAt(lines: Line[], point: { x: number; y: number }, box: Area | null, reach: number): Line | undefined {
  const far = ({ area }: Line): number => Math.max(0, area.x - point.x, point.x - area.x - area.w)
  return lines.filter((line) => (box ? holds(box, middle(line.area), 2) : point.y >= line.area.y - 6 && point.y <= line.area.y + line.area.h + 6 && far(line) <= reach))
    .sort((a, b) => far(a) - far(b))[0]
}

/** The label above or left of a value. Only what stands close and is written about as big, or a heading would become a label. */
function labelOf(lines: Line[], box: Area, value: Line): Named | null {
  const size = value.area.h
  const found = lines.flatMap((line) => {
    if (line === value || holds(box, middle(line.area)) || line.area.h > size * 1.4 || !/\p{L}/u.test(line.text)) return []
    const { x, y, w, h } = line.area
    const above = box.y - (y + h)
    if (above >= -2 && above <= size + 8 && Math.abs(x - box.x) <= 18) return [{ line, gap: above }]
    const left = box.x - (x + w)
    const row = middle(line.area).y
    return left >= -2 && left <= 40 && row >= box.y && row <= box.y + box.h ? [{ line, gap: left }] : []
  }).sort((a, b) => a.gap - b.gap)[0]
  const name = nameOf(found?.line)
  // The words can be exact. That they belong to the control is still judged by the place.
  return name && { text: name.text.replace(/\s*[:*]$/, ''), sure: false }
}

const isBlank = ({ element }: Step): boolean => !element?.name || ['AXGroup', 'AXWebArea', 'AXScrollArea', 'AXWindow'].includes(element.role)

const BUTTONS = new Set(['AXButton', 'AXPopUpButton', 'AXMenuButton'])

/** What the menu belongs to and what it showed, from the window before and after. The old value of a list is never its certain name. */
function controlOf({ step: { element }, facts, first }: OpenMenu, last: Compared, to: Named[], isTyped: boolean, isTicked = false): Pick<MenuFacts, 'control' | 'from' | 'shows'> & { is: string | null } {
  const own: Named | null = element?.name ? { text: element.name, sure: true } : null
  if (isTyped) return { control: own, from: null, shows: true, is: null }
  const box = facts.frame && facts.frame.h <= 90 ? facts.frame : null
  const point = facts.point ?? (box ? middle(box) : null)
  const before = (first ?? last).before
  // Plain text has no name of its own, only what it says.
  const isText = element?.role === 'AXStaticText'
  const line = point ? lineAt(before, point, box, 200) : undefined
  const wasSeen = nameOf(line)
  const was: Named | null = facts.value ? { text: facts.value, sure: true } : own && (isText || isSame(own.text, wasSeen?.text)) ? own : wasSeen
  const row = line ? lineAt(last.after, middle(line.area), box, 60) : undefined
  const is = last.value ?? nameOf(row)?.text ?? null
  const shows = to.length > 0 && !!is && to.every(({ text }) => loose(is).includes(loose(text)))
  const isOwnValue = isSame(own?.text, was?.text) || (own === null && was !== null)
  if (!isOwnValue) return { control: own, from: shows ? was : null, shows, is }
  const value = line ?? (box && own ? { ...own, area: box, told: true, confidence: 1 } : null)
  const label = value && labelOf(before, box ?? value.area, value)
  if (shows || isTicked) return { control: label, from: shows ? was : null, shows, is }
  const name = own ?? was
  return { control: name && { text: name.text, sure: own !== null && BUTTONS.has(element!.role) && isSame(own.text, is ?? undefined) }, from: null, shows, is }
}

/** What a click means for the menu that may be open. `step` is the click, its facts tell the place. */
export function follow(open: OpenMenu, step: Step, facts: ClickFacts, now: Compared): Outcome {
  const menu: OpenMenu = { ...open, first: open.first ?? now }
  const isKey = step.kind === 'key'
  const isTyped = open.step.kind === 'type'
  const isInside = now.inside || facts.menu !== null
  const end = (picks: Picked[], confirm: string | null, keeps: number[], lastPick: number, isTicked = false): Outcome => {
    // With a button at the end, all were choices. Without one, those that the control shows. The others were only the way, as another month is.
    const shown = loose(controlOf(menu, now, picks.at(-1)?.name ? [picks.at(-1)!.name!] : [], isTyped).is ?? '')
    const chosen = confirm !== null || isTicked ? picks.filter(({ more }) => !more || confirm !== null)
      : picks.filter(({ more, name }, i) => i === picks.length - 1 || (!more && name !== null && shown.includes(loose(name.text))))
    const names = chosen.flatMap(({ name }) => (name ? [name] : []))
    const to = names.length === chosen.length ? names : []
    const via = confirm !== null ? [] : picks.filter((one) => !chosen.includes(one)).flatMap(({ name }) => (name ? [name] : []))
    const path = (facts.menu?.path ?? []).filter((text) => text !== to[0]?.text).map((text) => ({ text, sure: true }))
    const { control, from, shows } = controlOf(menu, now, to, isTyped, confirm !== null || isTicked)
    return {
      is: 'chosen', last: lastPick, keeps, region: isKey || isInside ? now.region : menu.first?.region ?? null, marks: chosen.flatMap(({ area }) => (area ? [area] : [])),
      menu: { control, from, shows, to, via: via.length ? via : path, confirm, typed: isTyped, options: menu.options },
    }
  }

  if (isKey) {
    if (isTyped) return { is: 'nothing' }
    if (step.key === 'Escape') return now.region && now.gone && open.picks.length === 0 ? { is: 'left' } : { is: 'nothing' }
    const was = open.facts.value
    const box = open.facts.frame
    const point = open.facts.point
    const is: Named | null = now.value !== null ? { text: now.value, sure: true } : point ? nameOf(lineAt(now.after, point, box && box.h <= 90 ? box : null, 200)) : null
    const old = was ?? (point ? nameOf(lineAt(now.before, point, box && box.h <= 90 ? box : null, 200))?.text : undefined)
    if (!is || !old || isSame(is.text, old)) return { is: 'nothing' }
    return end([...open.picks, { step: step.id, name: is, area: null, more: false }], null, [], step.id)
  }

  if (!isInside) {
    if (!now.region || !now.gone) return { is: 'nothing' }
    const ticked = open.picks.filter(({ more }) => !more)
    const keeps = isBlank(step) || (open.facts.frame && facts.point && holds(open.facts.frame, facts.point)) ? [] : [step.id]
    return ticked.length ? end(ticked, null, keeps, ticked.at(-1)!.step, true) : keeps.length ? { is: 'nothing' } : { is: 'left' }
  }

  if (step.element && FIELDS.has(step.element.role)) return { is: 'nothing' }
  const seen = facts.point ? lineAt(now.menu, facts.point, null, 30) : undefined
  const read = nameOf(seen)
  const told = step.element?.name ? clean(step.element.name) : ''
  // A grid of numbers is read as one line, and it is unclear which one was meant.
  const name: Named | null = told ? { text: told, sure: true } : read && !/^\d+(\s+\d+)+$/.test(read.text) ? read : null
  const area = facts.frame && facts.frame.h <= 90 ? facts.frame : seen?.area ?? null
  const options = [...new Set([...open.options, ...(facts.menu?.options ?? now.menu.map(({ text }) => clean(text)).filter(Boolean))])].slice(0, 60)
  menu.options = options
  if (now.gone) {
    const isConfirm = open.picks.some(({ more }) => !more) && !!name && (CONFIRM.test(name.text) || step.element?.role === 'AXButton')
    return isConfirm ? end(open.picks, name.text, [], step.id) : end([...open.picks, { step: step.id, name, area, more: false }], null, [], step.id)
  }
  if (now.change === 'none' && !facts.menu) return { is: 'nothing' }
  return { is: 'open', menu: { ...menu, picks: [...open.picks, { step: step.id, name, area, more: now.change === 'more' }] } }
}

/** A click in a menu that opened without a click, by the mouse alone. Only if the control shows the choice afterwards. */
export function followAlone(step: Step, facts: ClickFacts, now: Compared): Outcome {
  if (!now.region || !step.element?.name || FIELDS.has(step.element.role)) return { is: 'nothing' }
  const name = clean(step.element.name)
  const after = now.after.find((line) => isSame(clean(line.text), name) && Math.abs(middle(line.area).y - (facts.point?.y ?? 0)) > line.area.h)
  const before = after && lineAt(now.before, middle(after.area), null, 20)
  const from = nameOf(before)
  if (!after || !before || !from || isSame(from.text, name)) return { is: 'nothing' }
  return {
    is: 'chosen', last: step.id, keeps: [], region: now.region, marks: facts.frame ? [facts.frame] : [],
    menu: {
      control: labelOf(now.before, { x: before.area.x - 12, y: before.area.y - 8, w: before.area.w + 24, h: before.area.h + 16 }, before), from, to: [{ text: name, sure: true }],
      via: [], confirm: null, shows: true, typed: false, options: now.menu.map(({ text }) => clean(text)),
    },
  }
}

export const isUnsure = ({ control, from, to, via }: MenuFacts): boolean => to.length === 0 || [control, from, ...to, ...via].some((one) => one !== null && !one.sure)

/** What a person should look at again, or null. */
export function menuCheck({ control, from, to, via }: MenuFacts): string | null {
  if (to.length === 0) return 'Please check: it could not be read which option was chosen. The picture shows the place.'
  const read = [control, from, ...via, ...to].filter((one) => one !== null && !one.sure).map((one) => quote(one!))
  return read.length ? `Please check: ${join(read)} ${read.length > 1 ? 'were' : 'was'} read from the picture.` : null
}

const quote = ({ text }: Named): string => `"${text}"`
const join = (all: string[]): string => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`)

/** One action in words, made of recorded facts only. */
export function menuAction({ control, from, to, via, confirm, shows, typed }: MenuFacts): string {
  const place = control ? quote(control) : null
  if (to.length === 0) return place ? `choose an option in the menu ${shows || !control?.sure ? 'next to' : 'of'} ${place}` : 'choose an option in the marked menu'
  const goal = join(to.map(quote))
  const way = via.length ? `, go to ${via.map(quote).join(', then ')}` : ''
  if (typed) return `${place ? `in the field ${place}` : 'in the marked field'}, enter a part of the name and choose ${goal}`
  if (confirm) return `${place ? `in the list ${place}` : 'in the marked list'}, click ${goal}, then "${confirm}"`
  if (to.length > 1) return `${place ? `in the list ${place}` : 'in the marked list'}, click ${goal}`
  if (shows && from && !way) return isSame(from.text, to[0]!.text) ? `keep ${place ?? 'the marked list'} at ${goal}` : `change ${place ?? 'the marked list'} from ${quote(from)} to ${goal}`
  if (shows && !way) return `set ${place ?? 'the marked list'} to ${goal}`
  return `open ${place ?? 'the marked menu'}${way} and choose ${goal}`
}
