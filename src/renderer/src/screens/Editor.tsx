import { ArrowDown, ArrowLeft, ArrowUp, FileDown, Play, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { RecordingView } from '../../../core/api'
import { guessOf, placeOf, type Sop, type SopStep } from '../../../core/sop-doc'
import { api, useShared } from '../api'
import { plural } from '../format'
import { Dialog } from '../parts'
import { AskAi } from '../LocalAi'
import { Shot } from '../Shot'
import { LastRun, StartReplay } from '../Replay'

/** A text that can be changed in place. It is saved when the user leaves it. */
function Text({ value, label, placeholder, isLong = false, className, onSave }: {
  value: string; label: string; placeholder?: string; isLong?: boolean; className?: string; onSave(text: string): void
}) {
  const [text, setText] = useState(value)
  const [old, setOld] = useState(value)
  if (old !== value) { setOld(value); setText(value) }
  return (
    <textarea className={`in-place ${className ?? ''}`} aria-label={label} placeholder={placeholder} rows={1} value={text} onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => { if (event.key === 'Enter' && !isLong) { event.preventDefault(); event.currentTarget.blur() } }}
      onBlur={() => { if (text !== value) onSave(text) }} />
  )
}

const LISTS = new Set(['AXPopUpButton', 'AXComboBox'])

export function Editor({ view, sop: saved, onBack }: { view: RecordingView; sop: Sop; onBack(): void }) {
  const { state, act, say } = useShared()
  const [sop, setSop] = useState(saved)
  const [words, setWords] = useState(saved.wordsFrom)
  if (words !== saved.wordsFrom) { setWords(saved.wordsFrom); setSop(saved) } // the AI has added its words
  const [asks, setAsks] = useState<'approved' | 'delete' | 'replay' | null>(null)
  const facts = new Map(view.steps.map((step) => [step.id, step]))
  const hasPictures = view.steps.some(({ picture }) => picture)
  const save = (news: Partial<Sop>): void => {
    const next = { ...sop, ...news }
    setSop(next)
    void act(() => api.saveSop(view.id, next))
  }
  const change = (id: number, news: Partial<SopStep>): void => save({ steps: sop.steps.map((step) => (step.id === id ? { ...step, ...news } : step)) })
  const move = (i: number, by: number): void => {
    const steps = [...sop.steps]
    ;[steps[i], steps[i + by]] = [steps[i + by]!, steps[i]!]
    save({ steps })
  }
  const exportAs = (kind: 'markdown' | 'pdf'): void => void act(async () => {
    const file = await api.saveRecording(view.id, kind)
    if (file) say(`Saved as ${file}`)
  })
  const unclear = sop.steps.filter(({ isUnclear }) => isUnclear).length
  return (
    <div className="page sop">
      <header>
        <div><button className="back" onClick={onBack}><ArrowLeft size={15} aria-hidden />SOPs</button></div>
        <div className="head-tools">
          <button className="quiet-button" onClick={() => exportAs('markdown')}><FileDown size={15} aria-hidden />Markdown</button>
          <button className="quiet-button" onClick={() => exportAs('pdf')}><FileDown size={15} aria-hidden />PDF</button>
          {sop.isApproved && state.platform === 'darwin' && <button className="main-button" onClick={() => setAsks('replay')}><Play size={14} aria-hidden />Let Binom do it</button>}
          {sop.isApproved
            ? <button className="quiet-button" onClick={() => save({ isApproved: false })}>Back to draft</button>
            : <button className="main-button" onClick={() => { save({ isApproved: true }); if (hasPictures) setAsks('approved') }}>Approve</button>}
        </div>
      </header>
      <div>
        <p className={sop.isApproved ? 'state-word good' : 'state-word'}>{sop.isApproved ? 'Approved' : 'Draft'}{unclear > 0 && `, ${plural(unclear, 'step')} to check`}</p>
        <Text className="big" label="Title" value={sop.title} onSave={(title) => save({ title })} />
        <Text label="Purpose" isLong placeholder="What is this good for?" value={sop.purpose} onSave={(purpose) => save({ purpose })} />
      </div>
      {state.model && !sop.isApproved && <AskAi model={state.model} id={view.id} isDone={sop.wordsFrom !== null} />}
      {sop.question && (
        <div className="question"><b>A question from the local AI</b><p>{sop.question}</p><button className="quiet-button" onClick={() => save({ question: null })}>Done</button></div>
      )}
      <LastRun id={view.id} />
      <section aria-labelledby="sop-before"><h2 id="sop-before">Before you start</h2>
        <Text label="Before you start" isLong value={sop.before.join('\n')} placeholder="Apps, sites and sign-ins that are needed" onSave={(text) => save({ before: text.split('\n').map((one) => one.trim()).filter(Boolean) })} /></section>
      <section aria-labelledby="sop-steps"><h2 id="sop-steps">Steps</h2>
        <ol className="step-list">
          {sop.steps.map((step, i) => {
            const fact = facts.get(step.id)
            const picture = fact?.picture
            return (
              <li key={step.id}>
                <span className="step-number">{i + 1}</span>
                <div className="step-body">
                  {step.group && <p className="step-group">{step.group}</p>}
                  <Text className="step-text" label={`Step ${i + 1}`} value={step.text} onSave={(text) => change(step.id, { text: text.trim() || step.text })} />
                  {step.why && <p className="quiet">{step.why}</p>}
                  {step.isUnclear && (
                    <div className="check-this"><p>{guessOf(step)}</p>
                      <button className="quiet-button" onClick={() => change(step.id, { isUnclear: false })}>Checked</button></div>
                  )}
                  {step.varies !== null && (
                    <label className="tick"><input type="checkbox" checked={step.varies} onChange={(event) => change(step.id, { varies: event.target.checked })} />The text is different each time</label>
                  )}
                  {fact?.kind === 'click' && LISTS.has(fact.element?.role ?? '') && <p className="quiet">The options and values of this list were not recorded.</p>}
                  {picture && placeOf(fact!) && <p className="quiet place">{placeOf(fact!)}</p>}
                  {picture && <Shot number={i + 1} recording={view.id} step={step.id} picture={picture} label={`Window at step ${i + 1}`} />}
                  {step.see && <p className="quiet">You should now see "{step.see}".</p>}
                  <Text label={`Note for step ${i + 1}`} isLong placeholder="Add a note" value={step.note} onSave={(note) => change(step.id, { note })} />
                </div>
                <div className="step-side">
                  <button className="icon-button" aria-label={`Move step ${i + 1} up`} title="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                  <button className="icon-button" aria-label={`Move step ${i + 1} down`} title="Move down" disabled={i === sop.steps.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                  <button className="icon-button" aria-label={`Delete step ${i + 1}`} title="Delete step" onClick={() => save({ steps: sop.steps.filter(({ id }) => id !== step.id) })}><Trash2 size={16} /></button>
                </div>
              </li>
            )
          })}
        </ol></section>
      <section aria-labelledby="sop-checks"><h2 id="sop-checks">Points to check</h2>
        <Text label="Points to check" isLong placeholder="How do you know that it is done and right?" value={sop.checks} onSave={(checks) => save({ checks })} /></section>
      <section aria-labelledby="sop-result"><h2 id="sop-result">Result</h2>
        <Text label="Result" placeholder="What is there at the end?" value={sop.result} onSave={(result) => save({ result })} /></section>
      <div><button className="danger-button" onClick={() => setAsks('delete')}>Delete this SOP</button></div>
      {asks === 'replay' && <StartReplay view={view} sop={sop} onClose={() => setAsks(null)} />}
      {asks === 'approved' && (
        <Dialog title="Keep the pictures?" onClose={() => setAsks(null)}>
          <p>The SOP is approved. Its pictures show your windows. You can keep them for the SOP, or delete them now. That cannot be undone.</p>
          <form method="dialog"><button className="danger-button" onClick={() => void act(() => api.removePictures(view.id, null), 'Pictures deleted')}>Delete pictures</button><button className="main-button">Keep them</button></form>
        </Dialog>
      )}
      {asks === 'delete' && (
        <Dialog title="Delete this SOP?" onClose={() => setAsks(null)}>
          <p>The SOP, its recorded steps and its pictures go. This cannot be undone.</p>
          <form method="dialog"><button className="quiet-button">Cancel</button><button className="danger-button" onClick={() => void act(() => api.removeRecording(view.id), 'SOP deleted').then(onBack)}>Delete</button></form>
        </Dialog>
      )}
    </div>
  )
}
