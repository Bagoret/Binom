import { buildSop } from '../../src/core/sop-doc'
import type { Step } from '../../src/core/steps'

export interface Truth { control: string | null; from: string | null; to: string[]; apply?: string; via?: string }
export interface Score { control: boolean; from: boolean; to: boolean; /** wrong names shown as certain */ false: string[]; /** wrong names marked "please check" */ doubted: string[]; missing: number; extra: number; text: string }

/** Holds the steps of one menu against what really happened. */
export function score(truth: Truth[], steps: Step[]): Score {
  const text = buildSop({ name: '', started: 0, ended: 0, steps, end: null }).steps.map((one) => `${one.text}${one.isUnclear ? ' [check]' : ''}`).join(' ')
  const result: Score = { control: true, from: true, to: true, false: [], doubted: [], missing: 0, extra: Math.max(0, steps.length - truth.length), text }
  const [want] = truth
  if (!want) return result
  const wrong = (name: string, sure: boolean): void => { (sure ? result.false : result.doubted).push(name) }
  const pick = steps.find(({ kind }) => kind === 'pick')
  if (pick?.menu) {
    const { control, from, to, via, confirm } = pick.menu
    result.control = (control?.text ?? null) === want.control
    result.from = (from?.text ?? null) === want.from
    result.to = to.map((one) => one.text).join('|') === want.to.join('|') && (confirm ?? undefined) === want.apply && (want.via === undefined || via.some((one) => one.text === want.via))
    if (control && !result.control) wrong(`control "${control.text}"`, control.sure)
    if (from && !result.from) wrong(`old value "${from.text}"`, from.sure)
    for (const one of to) if (!want.to.includes(one.text)) wrong(`option "${one.text}"`, one.sure)
    for (const one of via) if (one.text !== want.via) wrong(`way "${one.text}"`, one.sure)
    if (to.length === 0) result.missing = 1
    return result
  }
  // Separate clicks: the first one opened the menu, so its name stands for the control.
  const names = steps.map(({ element }) => element?.name ?? null)
  const hasOpener = names.length > want.to.length
  result.control = want.control === null ? !hasOpener || names[0] === null : names.includes(want.control)
  result.from = want.from === null
  result.to = want.to.every((one) => names.includes(one))
  if (hasOpener && names[0] && names[0] !== want.control) wrong(`control "${names[0]}"`, true)
  if (!result.to) result.missing = 1
  return result
}
