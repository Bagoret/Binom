import { Check, Square } from 'lucide-react'
import { useState } from 'react'
import type { RecordingView } from '../../core/api'
import { movesOf } from '../../core/replay'
import type { Sop } from '../../core/sop-doc'
import { clock } from '../../core/time'
import { api, useAppState, useQuery, useShared } from './api'
import { plural } from './format'
import { Dialog } from './parts'

/** Asks for the texts of this time and says what Binom will not do. */
export function StartReplay({ view, sop, onClose }: { view: RecordingView; sop: Sop; onClose(): void }) {
  const { state, say } = useShared()
  const [values, setValues] = useState<Record<number, string>>({})
  const fields = view.steps.filter(({ id, kind, element }) => kind === 'type' && element?.name && sop.steps.some((step) => step.id === id))
  const moves = movesOf(sop, view, values)
  const own = moves.filter(({ handOver }) => !handOver).length
  const start = async (): Promise<void> => {
    try { await api.replayStart(view.id, values); onClose() } catch { say('This could not start. Check that Binom is on under Accessibility, and that nothing is being recorded.', true) }
  }
  if (state.titles === 'missing') {
    return (
      <Dialog title="First, turn on Accessibility" onClose={onClose}>
        <p>Binom needs it to find and press the buttons of this SOP. This window goes on by itself.</p>
        <form method="dialog"><button className="quiet-button">Cancel</button><button type="button" className="main-button" onClick={() => void api.openPermission('titles')}>Open the setting</button></form>
      </Dialog>
    )
  }
  return (
    <Dialog title="Let Binom do it" onClose={onClose}>
      <p>Binom goes through the steps with you and asks before each one. It can do {own} of {plural(moves.length, 'step')}. The others are yours, such as passwords and buttons named Save, Send, Buy or Delete.</p>
      <p>Binom goes by the name of a button. If one sends or changes something without saying so, do that step yourself.</p>
      {fields.map(({ id, element }) => (
        <label className="stacked" key={id}>{element!.name}<input type="text" maxLength={2000} value={values[id] ?? ''} placeholder="Leave empty to enter it yourself" onChange={(event) => setValues({ ...values, [id]: event.target.value })} /></label>
      ))}
      <p className="quiet">First open the app or page where the SOP begins.</p>
      <form method="dialog"><button className="quiet-button">Cancel</button><button type="button" className="main-button" disabled={moves.length === 0} onClick={() => void start()}>Start</button></form>
    </Dialog>
  )
}

/** The small window that stays on top while an SOP is repeated. */
export function Panel() {
  const { state } = useAppState()
  const replay = state?.replay
  if (!replay) return null
  const { phase, message, text, at, of, title, mayTry } = replay
  const isOver = phase === 'done' || phase === 'stopped'
  return (
    <div className="panel-frame">
      <p className="quiet"><b>{title}</b> {isOver ? '' : `Step ${at} of ${of}`}</p>
      <div className="panel-text" role="status">
        <b>{phase === 'done' ? 'All steps are done.' : phase === 'stopped' ? 'Stopped.' : text}</b>
        {phase === 'doing' ? <p className="quiet">Binom is doing this step. Leave the mouse and keyboard alone.</p> : message && <p className="quiet">{message}</p>}
      </div>
      <div className="panel-tools">
        <button className="quiet-button" onClick={() => void api.replayStop()}>{isOver ? 'Close' : <><Square size={13} fill="currentColor" aria-hidden />Stop <kbd>{state.tasks?.stopKeys}</kbd></>}</button>
        <span />
        {!isOver && <button className={phase === 'yours' ? 'main-button' : 'quiet-button'} disabled={phase === 'doing'} onClick={() => void api.replayDid()}><Check size={15} aria-hidden />I did it</button>}
        {(phase === 'ask' || phase === 'doing') && <button className="main-button" disabled={!mayTry} onClick={() => void api.replayDo()}>Do it</button>}
      </div>
    </div>
  )
}

export function LastRun({ id }: { id: number }) {
  const { state, version } = useShared()
  const { data } = useQuery(() => api.replayLog(id), `${id} ${version} ${state.replayed} ${state.replay?.phase}`)
  if (!data?.length) return null
  return (
    <details className="last-run"><summary>Last time with Binom, {clock(data[0]!.run, state.offset)}</summary>
      <ul>{data.map((line, i) => <li key={i}><span className="quiet">{line.by === 'binom' ? 'Binom' : line.by === 'user' ? 'You' : 'Note'}</span> <span>{line.step}. {line.text} <span className="quiet">{line.result}</span></span></li>)}</ul></details>
  )
}
