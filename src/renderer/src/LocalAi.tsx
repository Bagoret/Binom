import { Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import type { AppState } from '../../core/api'
import { api, useShared } from './api'

type Model = NonNullable<AppState['model']>
const gb = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`

export function Progress({ model }: { model: Model }) {
  return (
    <div className="load">
      <progress max={model.size} value={model.done} aria-label="Loading the local AI" />
      <span className="quiet">{model.at === 'checking' ? 'Checking the file' : `${gb(model.done)} of ${gb(model.size)}`}</span>
      <button className="quiet-button" onClick={() => void api.modelCancel()}>Cancel</button>
    </div>
  )
}

export const Load = ({ model, isMain = false }: { model: Model; isMain?: boolean }) => (
  <button className={isMain ? 'main-button' : 'quiet-button'} onClick={() => void api.modelLoad()}>{model.done > 0 ? `Go on, ${gb(model.size - model.done)} left` : `Load ${gb(model.size)}`}</button>
)

/** In Settings. */
export function LocalAi({ model, children }: { model: Model; children: ReactNode }) {
  const { act } = useShared()
  return (
    <section aria-labelledby="s-ai">
      <h2 id="s-ai">Local AI</h2>
      <p className="quiet">It describes your tasks, adds a purpose and reasons to your SOPs, and guesses names of buttons that have none. It runs on this computer, and your pictures and texts never leave it. It needs about 4 GB of memory while it works.</p>
      <div className="setting-line">
        <span>{model.name}<span className="quiet block">{model.at === 'ready' ? 'Ready to use' : `Loaded once from huggingface.co, licence Apache 2.0. This is the only time Binom uses the internet.`}</span></span>
        {model.at === 'ready' ? <button className="quiet-button" onClick={() => void act(() => api.modelRemove(), 'The local AI is deleted')}>Delete, frees {gb(model.size)}</button> : model.at === 'none' && <Load model={model} />}
      </div>
      {(model.at === 'loading' || model.at === 'checking') && <Progress model={model} />}
      {model.error && <p className="wrong" role="alert">{model.error}</p>}
      {children}
    </section>
  )
}

/** In an SOP that has no words of the AI yet. */
export function AskAi({ model, id, isDone }: { model: Model; id: number; isDone: boolean }) {
  if (model.working === id) return <p className="ask-ai" role="status"><i className="spin" aria-hidden />The local AI is adding a purpose and reasons. You can go on editing.</p>
  if (isDone) return null
  if (model.at === 'loading' || model.at === 'checking') return <Progress model={model} />
  return (
    <div className="ask-ai">
      <Sparkles size={18} aria-hidden />
      <p>{model.at === 'ready' ? (model.failed === id ? 'The local AI found no good words. The steps are complete without them.' : 'Let the local AI add a purpose and reasons.')
        : model.error ?? `A local AI can add a purpose and reasons. It is loaded once from huggingface.co and runs on this computer only.`}</p>
      {model.at === 'ready' ? <button className="quiet-button" disabled={model.working !== null} onClick={() => void api.writeWords(id)}>{model.failed === id ? 'Try again' : 'Add words'}</button> : <Load model={model} />}
    </div>
  )
}
