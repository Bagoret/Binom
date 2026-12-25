import { Circle } from 'lucide-react'
import type { RecordingState } from '../../../core/api'
import { dayOf } from '../../../core/time'
import { api, useQuery, useShared } from '../api'
import { plural, shortDate } from '../format'
import { AppIcon, Empty } from '../parts'
import { Editor } from './Editor'
import { Review } from './Review'

const WORDS: Record<RecordingState, string> = { recording: 'Recording', seen: 'Noticed', review: 'To check', draft: 'Draft', approved: 'Approved' }

export function Sops() {
  const { state, version, recording: open, openRecording, startTask, cameFrom } = useShared()
  const { data, failed } = useQuery(async () => ({ rows: await api.recordings(), view: open === null ? null : await api.recording(open), open }), `${version} ${open}`)
  const back = (): void => openRecording(null)
  if (open !== null) {
    if (!data || data.open !== open) return null
    if (data.view) return data.view.sop ? <Editor key={open} view={data.view} sop={data.view.sop} onBack={back} /> : <Review view={data.view} onBack={back} from={cameFrom === 'today' ? 'Today' : 'SOPs'} />
  }
  return (
    <div className="page">
      <header>
        <div><h1>SOPs</h1><p className="quiet">Do a task once while Binom watches. It writes down each step, with a picture, so that others can repeat it.</p></div>
        {state.tasks && data && data.rows.length > 0 && <button className="big-button main-button" onClick={() => startTask()}><Circle size={13} fill="currentColor" aria-hidden />Record a task</button>}
      </header>
      {state.tasks?.problem && <p className="check-this">The last recording ended by itself: {state.tasks.problem}. The steps until then are kept.</p>}
      {failed && <Empty title="This could not be read"><p>Go to another screen and come back, or restart Binom.</p></Empty>}
      {data && data.rows.length === 0 && (
        <Empty title="No SOP yet">
          <p>{state.tasks ? 'Press the button, do the task as you always do it, then press Stop. You check everything before the SOP is written.' : 'Recording a task works on macOS only for now.'}</p>
          {state.tasks && <button className="big-button main-button" onClick={() => startTask()}><Circle size={13} fill="currentColor" aria-hidden />Record a task</button>}
        </Empty>
      )}
      <ul className="rows">
        {data?.rows.map((row) => (
          <li key={row.id}>
            <button className="row sop-row" onClick={() => openRecording(row.id)}>
              <span className="row-name"><b>{row.title}</b><span className={`category ${row.state}`}>{WORDS[row.state]}, {plural(row.steps, 'step')}</span></span>
              <span className="row-apps">{row.apps.map(({ app, appId }) => <AppIcon key={appId} appId={appId} name={app} />)}</span>
              <span className="row-length">{shortDate(dayOf(row.started, state.offset))}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
