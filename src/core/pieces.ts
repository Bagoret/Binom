import type { Step } from './steps'
import { MINUTE } from './time'

/** After that long without a step, the next one belongs to something else. */
export const PAUSE = 5 * MINUTE
export const STEP_LIMIT = 60

/** Names of buttons that finish something. Whole words, so "Saved items" is none. */
const FINAL = new RegExp(`(?<![\\p{L}])(${[
  'save', 'send', 'submit', 'publish', 'confirm', 'export', 'download', 'print', 'post', 'finish', 'done', 'place order', 'pay', 'complete', 'upload',
  'speichern', 'senden', 'absenden', 'abschicken', 'veröffentlichen', 'bestätigen', 'exportieren', 'herunterladen', 'drucken', 'fertig', 'abschließen', 'bestellen', 'bezahlen', 'hochladen',
  'enregistrer', 'envoyer', 'publier', 'confirmer', 'valider', 'exporter', 'télécharger', 'imprimer', 'terminer', 'payer',
].join('|')})(?![\\p{L}])`, 'iu')

export function isFinal({ kind, element, key }: Step): boolean {
  if (kind === 'key') return key === 'Cmd+S' || key === 'Cmd+P' || key === 'Cmd+Enter'
  return ['click', 'double', 'choose'].includes(kind) && FINAL.test(element?.name ?? '')
}

export interface Place { appId: string; site: string | null }
const isAt = (step: Step, { appId, site }: Place): boolean => step.appId === appId && step.site === site

/** Does the next action begin another task? */
export function startsNew(steps: Step[], next: Place & { at: number; hidden: boolean }): boolean {
  const last = steps.at(-1)
  if (!last) return false
  const gap = next.at - last.at
  if (gap >= PAUSE || steps.length >= STEP_LIMIT) return true
  if (next.hidden) return false
  const isNewPlace = !steps.some((step) => isAt(step, next))
  if (steps.slice(-3).some(isFinal) && (isNewPlace || gap >= MINUTE)) return true
  return isNewPlace && gap >= 1.5 * MINUTE
}

/** One or two clicks are no task, unless they finished something. */
export function isWorthKeeping(steps: Step[]): boolean {
  const real = steps.filter(({ kind }) => kind !== 'hidden' && kind !== 'unclear' && kind !== 'note')
  return real.length >= 3 || (real.length === 2 && real.some(isFinal))
}
