import { AppWindow, CalendarDays, ListTodo, Repeat2, Settings as Gear, type LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { clock } from '../../core/time'
import { SharedContext, useAppState, type Shared } from './api'
import { Apps } from './screens/Apps'
import { Repeats } from './screens/Repeats'
import { Settings } from './screens/Settings'
import { Tasks } from './screens/Tasks'
import { Today } from './screens/Today'
import { Welcome } from './screens/Welcome'

const SCREENS: { id: string; label: string; icon: LucideIcon; screen: () => React.JSX.Element }[] = [
  { id: 'today', label: 'Today', icon: CalendarDays, screen: Today },
  { id: 'tasks', label: 'Tasks', icon: ListTodo, screen: Tasks },
  { id: 'apps', label: 'Apps', icon: AppWindow, screen: Apps },
  { id: 'repeats', label: 'Repeated work', icon: Repeat2, screen: Repeats },
  { id: 'settings', label: 'Settings', icon: Gear, screen: Settings },
]

export function App() {
  const { state, version, refresh } = useAppState()
  const [screen, setScreen] = useState('today')
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null)
  
  const say = useCallback((text: string, bad = false) => {
    setNote({ text, bad })
  }, [])
  useEffect(() => {
    if (!note) return
    const timer = window.setTimeout(() => setNote(null), note.bad ? 8000 : 4000)
    return () => window.clearTimeout(timer)
  }, [note])
  const act = useCallback(async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work()
      await refresh()
      if (done) say(done)
    } catch {
      say('That did not work. Nothing was changed. Please try again.', true)
    }
  }, [refresh, say])
  const shared = useMemo<Shared | null>(() => state && { state, version, act, say }, [state, version, act, say])
  useEffect(() => { document.querySelector('main')?.scrollTo(0, 0) }, [screen])

  if (!shared || !state) return null
  if (!state.welcomed) return <SharedContext value={shared}><Welcome /></SharedContext>
  const Screen = SCREENS.find(({ id }) => id === screen)!.screen
  return (
    <SharedContext value={shared}>
      <div className={`frame ${state.platform}`}>
        <aside>
          <div className="drag" />
          <nav aria-label="Screens">
            {SCREENS.map(({ id, label, icon: Icon }) => (
              <button key={id} aria-current={id === screen ? 'page' : undefined} onClick={() => setScreen(id)}>
                <Icon size={17} aria-hidden />{label}
              </button>
            ))}
          </nav>
          <p className={`side-state ${state.status}`}>
            <i aria-hidden />
            {state.status === 'on' ? (state.away === 'idle' ? 'Waiting for you' : 'Recording')
              : state.pausedUntil ? `Paused until ${clock(state.pausedUntil, state.offset)}` : 'Not recording'}
          </p>
        </aside>
        <main><Screen /></main>
        <div className="notes" role="status" aria-live="polite">
          {note && <p className={note.bad ? 'bad' : ''}>{note.text}</p>}
        </div>
      </div>
    </SharedContext>
  )
}
