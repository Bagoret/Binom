import { ArrowLeft, EyeOff, ImageOff, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { RecordingView } from '../../../core/api'
import { buildSop } from '../../../core/sop-doc'
import { api, useShared } from '../api'
import { plural } from '../format'
import { Shot } from '../Shot'

/** Before anything is written, a person looks at what was recorded. */
export function Review({ view, onBack }: { view: RecordingView; onBack(): void }) {
  const { act } = useShared()
  const [covering, setCovering] = useState<number | null>(null)
  const facts = buildSop(view)
  const pictures = view.steps.filter(({ picture }) => picture).length
  return (
    <div className="page">
      <header>
        <div><button className="back" onClick={onBack}><ArrowLeft size={15} aria-hidden />SOPs</button>
          <h1>Check your recording</h1>
          <p className="quiet">{plural(view.steps.length, 'step')}, {plural(pictures, 'picture')}. Delete what does not belong here, and cover what others should not see.</p></div>
        <button className="big-button main-button" disabled={view.steps.length === 0} onClick={() => void act(() => api.writeSop(view.id))}>Write the SOP</button>
      </header>
      <ol className="step-list">
        {view.steps.map((step, i) => (
          <li key={step.id}>
            <span className="step-number">{i + 1}</span>
            <div className="step-body">
              <p className="step-text">{facts.steps[i]!.text}</p>
              {facts.steps[i]!.isUnclear && <p className="check-this">This element has no name. The picture shows where it is.</p>}
              {step.kind === 'type' && (
                <label className="tick"><input type="checkbox" checked={step.varies} onChange={(event) => void act(() => api.setVaries(view.id, step.id, event.target.checked))} />The text is different each time</label>
              )}
              {step.picture && <Shot recording={view.id} step={step.id} picture={step.picture} label={`Window at step ${i + 1}`} isCovering={covering === step.id}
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
    </div>
  )
}
