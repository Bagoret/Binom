import type { Recording, Sop } from './sop-doc'
import type { Step } from './steps'
import type { Sample } from './types'

/** Binom may press only these, and only by role and name. */
const PRESSABLE = new Set(['AXButton', 'AXLink', 'AXCheckBox', 'AXRadioButton', 'AXTab', 'AXDisclosureTriangle', 'AXSwitch'])
const WRITABLE = new Set(['AXTextField', 'AXTextArea', 'AXSearchField'])

/**
 * Names of things that save, send, buy, delete, allow or sign. Parts of words on purpose, because German joins them.
 * Too much here only means that the user clicks it. Too little would be worse.
 */
const RISKY = new RegExp([
  'sav(e|ing)', 'send', 'submit', 'publish', '\\bpost', 'confirm', 'delet', 'remov', 'eras', 'discard', 'clear', 'reset', '\\bpay', 'purchas', '\\bbuy', 'place order', 'order now', 'check ?out',
  'subscri', '\\bsign', '\\blog ?(in|out|off)', 'accept', 'agree', 'allow', 'authori[sz]', 'approv', 'transfer', 'refund', '\\bbook', 'print', 'shar(e|ing)', 'invit', 'install', 'upload', 'download', 'export',
  'import', 'finish', '\\bdone', 'complet', 'apply', 'updat', 'archiv', 'cancel', 'clos(e|ing)', 'disabl', 'enabl', 'activat', 'launch', 'start', 'stop', 'run\\b', 'merge', 'deploy', 'block', 'report', '\\bok(ay)?\\b', '\\byes\\b',
  'speicher', 'senden', 'schick', 'veröffentlich', 'bestätig', 'lösch', 'entfern', 'verwerf', 'zurücksetz', 'zahl', 'kauf', 'bestellen', 'kostenpflichtig', 'abonnier', 'kündig', 'unterschr', 'unterzeichn', 'anmeld', 'abmeld',
  'einlogg', 'akzept', 'zustimm', 'erlaub', 'genehmig', 'überweis', 'buch(en|ung)', 'druck', 'teilen', 'einlad', 'installier', 'hochlad', 'herunterlad', 'exportier', 'importier', 'fertig', 'abschlie', 'übernehm', 'aktualisier',
  'archivier', 'abbrech', 'schließ', 'aktivier', '\\bja\\b',
  'enregistr', 'envoy', 'publi', 'supprim', 'effac', 'annul', 'payer', 'achet', 'command(er|ez)', 'signer', 'connexion', 'connect', 'accept', 'autoris', 'approuv', 'virement', 'imprim', 'partag', 'télécharg', 'termin', 'valid', '\\boui\\b',
].join('|'), 'iu')

/** Why the user has to do this step, or null if Binom may offer to do it. */
export function handOver(step: Step, value: string | undefined): string | null {
  const { kind, element } = step
  if (kind === 'password') return 'Binom never enters passwords.'
  if (kind === 'hidden' || kind === 'unclear') return 'This part was not recorded.'
  if (kind === 'note') return 'This is a note for you.'
  if (kind === 'key') return 'Binom presses no keys.'
  if (!element?.name) return 'The element has no name, so Binom cannot be sure which one it is.'
  if (kind === 'type') {
    if (!WRITABLE.has(element.role)) return 'Binom cannot write into this kind of field.'
    return value ? null : 'There is no text for this field.'
  }
  if (kind !== 'click' || !PRESSABLE.has(element.role)) return 'Binom does not do this kind of click.'
  if (RISKY.test(element.name)) return 'This can save, send, delete, buy or allow something, so it is yours to do.'
  return null
}

/** Numbers of orders and pages change each time. */
const plain = (text: string | null): string => (text ?? '').toLowerCase().replace(/\d+/g, '#').trim()
const pathOf = (address: string | null): string => plain(address === null ? null : address.replace(/^https?:\/\/[^/]+/, ''))

/** What is wrong with the window in front, or null if the step belongs there. */
export function wrongPlace(step: Step, front: Sample | null): string | null {
  if (!front || front.hidden) return `Bring ${step.site ?? step.app} to the front.`
  if (front.appId !== step.appId) return `${front.app} is in front. Bring ${step.app} to the front.`
  if (step.site === null) return front.site === null ? null : `Another page is open. Go back to ${step.app}.`
  if (front.site !== step.site) return `${front.site ? `The page of ${front.site}` : 'An unknown page'} is open. Go to ${step.site}.`
  if (plain(front.title) === plain(step.title) || (step.address !== null && pathOf(front.address) === pathOf(step.address))) return null
  return `Another page of ${step.site} is open. Go to "${step.title ?? step.address}".`
}

/** Did the page come up that was recorded after this step? */
export const isExpected = (see: string, front: Sample | null): boolean => !!front && !front.hidden && plain(front.title) === plain(see)

export interface Move { step: Step; text: string; see: string | null; handOver: string | null }

/** The steps of an approved SOP in its order. */
export function movesOf(sop: Sop, recording: Recording, values: Record<number, string>): Move[] {
  const facts = new Map(recording.steps.map((step) => [step.id, step]))
  return sop.steps.flatMap(({ id, text, see }) => {
    const step = facts.get(id)
    return step ? [{ step, text, see, handOver: handOver(step, values[id]) }] : []
  })
}
