import { ArrowLeft, EyeOff, ImageOff, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { RecordingView } from '../../../core/api'
import { buildSop } from '../../../core/sop-doc'
import { factsOnly } from '../../../core/story'
import { api, useShared } from '../api'
import { plural } from '../format'
import { Shot } from '../Shot'

function Told({ view }: { view: RecordingView }) {
  const { story, looked, times } = view
  return (
    <section className="told" aria-label="What Binom understood">
      {story ? (
        <>
          <dl>
            {story.goal && <><dt>Probably for</dt><dd>{story.goal}</dd></>}
            {story.result && <><dt>Result</dt><dd>{story.result}</dd></>}
            {story.unsure && <><dt>Not clear</dt><dd>{story.unsure}</dd></>}
          </dl>
          <p className="quiet"><em className="ai">AI</em>The local AI worded this from the steps and pictures, so check it. The steps below were recorded.</p>
        </>
      ) : <p className="quiet">{looked === 'failed' ? 'The local AI found no good words for this. The steps below are complete.' : 'The local AI has not looked at this yet. The steps below are complete.'}</p>}
      {times > 1 && <p>You did this {times} times. The SOP will show what changes each time.</p>}
    </section>
  )
}

/** Before anything is written, a person looks at what was recorded. */
export function Review({ view, onBack, from }: { view: RecordingView; onBack(): void; from: string }) {
  const { act } = useShared()
  const isSeen = view.state === 'seen'
  const [covering, setCovering] = useState<number | null>(null)
  const facts = buildSop(view)
  const pictures = view.steps.filter(({ picture }) => picture).length
  return (
    <div className="page">
      <header>
        <div><button className="back" onClick={onBack}><ArrowLeft size={15} aria-hidden />{from}</button>
          <h1>{isSeen ? view.story?.did ?? factsOnly(view.steps) : 'Check your recording'}</h1>
          <p className="quiet">{plural(view.steps.length, 'step')}, {plural(pictures, 'picture')}. Delete what does not belong here, and cover what others should not see.</p></div>
        <button className="big-button main-button" disabled={view.steps.length === 0} onClick={() => void act(() => api.writeSop(view.id))}>{isSeen ? 'Make an SOP' : 'Write the SOP'}</button>
      </header>
      {isSeen && <Told view={view} />}
      <ol className="step-list">
        {view.steps.map((step, i) => (
          <li key={step.id}>
            <span className="step-number">{i + 1}</span>
            <div className="step-body">
              <p className="step-text">{facts.steps[i]!.text}</p>
              {facts.steps[i]!.isUnclear && <p className="check-this">{facts.steps[i]!.check ?? 'This element has no name. The picture shows where it is.'}</p>}
              {step.kind === 'type' && (
                <label className="tick"><input type="checkbox" checked={step.varies} onChange={(event) => void act(() => api.setVaries(view.id, step.id, event.target.checked))} />The text is different each time</label>
              )}
              {step.menu && step.menu.options.length > 0 && (
                <p className="quiet">Options in the menu: {step.menu.options.join(', ')} <button className="quiet-button" onClick={() => void act(() => api.removeOptions(view.id, step.id))}>Delete the options</button></p>
              )}
              {step.picture && <Shot number={i + 1} recording={view.id} step={step.id} picture={step.picture} label={`Window at step ${i + 1}`} isCovering={covering === step.id}
                onCover={(area) => void act(() => api.coverPicture(view.id, step.id, area))} />}
              {covering === step.id && <p className="quiet">Drag over the part to cover. It cannot be undone.</p>}
              <div className="step-tools">
                {step.picture && <button className="quiet-button" aria-pressed={covering === step.id} onClick={() => setCovering(covering === step.id ? null : step.id)}><EyeOff size={15} aria-hidden />{covering === step.id ? 'Done' : 'Cover a part'}</button>}
                {step.picture && <button className="quiet-button" onClick={() => void act(() => api.removePictures(view.id, step.id))}><ImageOff size={15} aria-hidden />Delete picture</button>}
                <button className="quiet-button" onClick={() => void act(() => api.removeStep(view.id, step.id))}><Trash2 size={15} aria-hidden />Delete step</button>
              </div>
            </div>
          </li>
        ))}
      </ol>
      {isSeen && <button className="quiet-button danger" onClick={() => void act(async () => { await api.removeRecording(view.id); onBack() }, 'The task is deleted')}><Trash2 size={15} aria-hidden />Delete this task</button>}
    </div>
  )
}
