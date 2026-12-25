import { Eye } from 'lucide-react'
import { useState } from 'react'
import { clock, duration, MINUTE } from '../../core/time'
import { api, useQuery, useShared } from './api'
import { plural } from './format'
import { Load, Progress } from './LocalAi'
import { AppIcon, Dialog } from './parts'

/** The switch for the look at normal work, with its state in plain words. */
export function Understand() {
  const { state, act } = useShared()
  const [asking, setAsking] = useState(false)
  const { follow, settings, pictures, status } = state
  if (!follow) return null
  const isOn = settings.understand
  const set = (understand: boolean): void => void act(() => api.saveSettings({ ...settings, understand }))
  const text = !isOn ? 'Off. Binom only notes which apps and pages you use. Turn this on, and it also sees what you do there and describes your tasks.'
    : status !== 'on' ? 'On. It starts when you press Start recording.'
      : state.titles === 'missing' ? 'On, but Binom may not see your clicks yet. Turn it on under Accessibility first.'
        : follow.problem ? `Not working right now: ${follow.problem} Binom keeps trying.`
          : follow.isLooking ? (follow.steps > 0 ? `On. ${plural(follow.steps, 'step')} in the task at hand.` : 'On. Waiting for your next click.') : 'On. Waiting for you.'
  return (
    <>
      <div className={isOn ? 'understand on' : 'understand'}>
        <Eye size={20} aria-hidden />
        <label htmlFor="understand"><b>Understand my tasks (looks at the screen)</b><span className="quiet">{text}</span></label>
        <input id="understand" type="checkbox" role="switch" checked={isOn} onChange={() => (isOn ? set(false) : setAsking(true))} />
      </div>
      {isOn && pictures === 'missing' && (
        <div className="hint">
          <div><b>Pictures: not allowed yet</b><p className="quiet">macOS calls this Screen Recording. Without it Binom knows your steps, but cannot look at them. If macOS asks to quit and open Binom again, do that.</p></div>
          <button className="main-button" onClick={() => void api.openPermission('pictures')}>Allow pictures</button>
        </div>
      )}
      {asking && (
        <Dialog title="Let Binom look at your work?" onClose={() => setAsking(false)}>
          <p>While it records, Binom takes a picture of the window you work in at each step. The pictures can show data of your clients. Everything stays on this computer.</p>
          <p className="quiet">It never notes what you type, and takes no pictures of private windows, password managers, password fields, or apps and sites that you excluded in Settings. Pictures go after {plural(settings.keepPictures, 'day')}, unless you make an SOP.</p>
          <form method="dialog"><button className="quiet-button">Cancel</button>
            <button type="button" className="main-button" onClick={() => { setAsking(false); set(true) }}>Turn on</button></form>
        </Dialog>
      )}
    </>
  )
}

/** The tasks of a day in sentences. */
export function Noticed({ day, isToday }: { day: string; isToday: boolean }) {
  const { state, version, act, openRecording } = useShared()
  const { follow, model } = state
  const { data } = useQuery(() => api.seen(day), `${day} ${version} ${follow?.waiting} ${follow?.isWorking}`)
  if (!follow || !data || (data.length === 0 && !(isToday && state.settings.understand))) return null
  return (
    <section aria-labelledby="noticed-title">
      <h2 id="noticed-title">What you did</h2>
      {data.length === 0 && <p className="quiet">Work as usual. A task appears here when you finish it and go on to something else, or after 5 minutes without a step.</p>}
      {isToday && follow.waiting > 0 && (
        <div className="ask-ai">
          {follow.isWorking && <i className="spin" aria-hidden />}
          <p>{plural(follow.waiting, 'task')} still to be looked at. {model?.at !== 'ready' ? 'This needs the local AI, loaded once from huggingface.co.' : follow.isWorking ? 'The local AI is at work.' : 'The local AI does this when you take a break.'}</p>
          {model?.at === 'none' && <Load model={model} />}
          {model?.at === 'ready' && !follow.isWorking && <button className="quiet-button" onClick={() => void act(() => api.lookNow())}>Look at them now</button>}
        </div>
      )}
      {isToday && model && (model.at === 'loading' || model.at === 'checking') && <Progress model={model} />}
      <ul className="rows">
        {data.map((row) => (
          <li key={row.id}>
            <button className="row noticed" onClick={() => openRecording(row.id, 'today')}>
              <span className="row-time">{clock(row.started, state.offset)}</span>
              <span className="row-name"><b>{row.did}</b>{row.from && <em className="ai">AI</em>}
                <span className="category">{[plural(row.steps, 'step'), row.times > 1 && `done ${row.times} times`, row.state !== 'seen' && 'has an SOP', row.looked === 'waiting' && 'not looked at yet'].filter(Boolean).join(', ')}</span></span>
              <span className="row-apps">{row.apps.map(({ app, appId }) => <AppIcon key={appId} appId={appId} name={app} />)}</span>
              <span className="row-length">{duration(Math.max(MINUTE, row.ended - row.started))}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
