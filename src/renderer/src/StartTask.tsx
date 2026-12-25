import { useState } from 'react'
import { api, useShared } from './api'
import { Dialog } from './parts'

/** Asks for one permission at a time, at the moment it is needed. */
export function StartTask({ name: given, onClose }: { name: string; onClose(): void }) {
  const { state, say } = useShared()
  const [name, setName] = useState(given)
  const [isStarting, setIsStarting] = useState(false)
  const [withoutPictures, setWithoutPictures] = useState(false)
  const needsAccess = state.titles === 'missing'
  const needsPictures = !needsAccess && state.pictures === 'missing' && !withoutPictures
  const start = async (): Promise<void> => {
    setIsStarting(true)
    try { await api.taskStart(name); onClose() } catch {
      setIsStarting(false)
      say('The recording could not start. Check that Worktrace is on under Accessibility, then try again.', true)
    }
  }
  if (needsAccess) {
    return (
      <Dialog title="First, let Worktrace see what you click" onClose={onClose}>
        <p>Turn on Worktrace under Accessibility. It reads the names of buttons and fields that you click, never what you type. This window goes on by itself.</p>
        <p>Already on, but nothing happens here? The entry belongs to an older Worktrace. Select it, press the minus button, then add Worktrace again.</p>
        <form method="dialog"><button className="quiet-button">Cancel</button>
          <button type="button" className="main-button" onClick={() => void api.openPermission('titles')}>Open the setting</button></form>
      </Dialog>
    )
  }
  if (needsPictures) {
    return (
      <Dialog title="Show each step in a picture?" onClose={onClose}>
        <p>macOS calls this Screen Recording. Worktrace takes one picture of the window you click in, and only while you record a task. The pictures stay on this Mac. This window goes on by itself.</p>
        <p>If macOS asks to quit and open Worktrace again, do that and start once more.</p>
        <form method="dialog"><button className="quiet-button">Cancel</button>
          <button type="button" className="quiet-button" onClick={() => setWithoutPictures(true)}>Go on without</button>
          <button type="button" className="main-button" onClick={() => void api.openPermission('pictures')}>Allow pictures</button></form>
      </Dialog>
    )
  }
  return (
    <Dialog title="Record a task" onClose={onClose}>
      <p>Do the task once, as you always do it. Worktrace notes each click{state.pictures === 'missing' ? '' : ' with a picture'}. A small bar stays on top until you stop.</p>
      <label className="stacked">What is it called?<input type="text" autoFocus value={name} maxLength={120} placeholder="You can leave this empty" onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void start() } }} /></label>
      <form method="dialog"><button className="quiet-button">Cancel</button>
        <button type="button" className="main-button" disabled={isStarting} onClick={() => void start()}>Start</button></form>
    </Dialog>
  )
}
