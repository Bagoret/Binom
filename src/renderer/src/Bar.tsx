import { MessageSquarePlus, Pause, Play, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, useAppState } from './api'
import { plural } from './format'

const time = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/** The small bar that stays on top while a task is recorded. */
export function Bar() {
  const { state } = useAppState()
  const [note, setNote] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [seen, setSeen] = useState({ elapsed: 0, at: 0, key: '' })
  const task = state?.tasks?.running
  const key = task ? `${task.elapsed} ${task.isPaused}` : ''
  if (task && key !== seen.key) setSeen({ elapsed: task.elapsed, at: now, key })
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [])
  if (!task) return null
  const elapsed = seen.elapsed + (task.isPaused ? 0 : Math.max(0, now - seen.at))
  if (note !== null) {
    const save = (): void => { if (note.trim()) void api.taskNote(note); setNote(null) }
    return (
      <form className="bar-frame" onSubmit={(event) => { event.preventDefault(); save() }}>
        <input type="text" autoFocus aria-label="Note for this step" placeholder="Why, or what to look out for" maxLength={500} value={note}
          onChange={(event) => setNote(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setNote(null) }} />
        <button className="main-button">Add</button>
      </form>
    )
  }
  return (
    <div className="bar-frame">
      <i className={task.isPaused ? 'rec off' : 'rec'} aria-hidden />
      <p className="bar-text"><b>{task.isPaused ? 'Paused' : 'Recording'}</b> <span>{time(elapsed)}</span> <span className="quiet">{plural(task.steps, 'step')}</span></p>
      <button className="icon-button" aria-label={task.isPaused ? 'Go on' : 'Pause'} title={task.isPaused ? 'Go on' : 'Pause'} onClick={() => void api.taskPause(!task.isPaused)}>{task.isPaused ? <Play size={17} /> : <Pause size={17} />}</button>
      <button className="icon-button" aria-label="Add note" title="Add note" onClick={() => setNote('')}><MessageSquarePlus size={17} /></button>
      <button className="main-button" title={`Stop, or press ${state!.tasks!.stopKeys}`} onClick={() => void api.taskStop()}><Square size={13} fill="currentColor" aria-hidden />Stop <kbd>{state!.tasks!.stopKeys}</kbd></button>
    </div>
  )
}
