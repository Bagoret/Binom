import { useState } from 'react'
import { missingAccess } from '../../core/access'
import { api, useShared } from './api'

/** Everything Worktrace cannot see yet, each with the one button that changes it. Lines go away by themselves. */
export function Missing() {
  const { state } = useShared()
  const [hasOpened, setHasOpened] = useState(false)
  const missing = missingAccess(state.titles, state.browsers)
  if (missing.length === 0) return null
  return (
    <ul className="hints" aria-label="Not visible yet">
      {missing.map((one) => (one.what === 'titles' ? (
        <li key="titles" className="hint">
          <div>
            <b>Window titles and websites: not visible yet</b>
            <p className="quiet">Turn on Worktrace under Accessibility. Without it, tasks only get the name of the app.</p>
            {hasOpened && <p className="quiet">Already on, but this line stays? Then the entry belongs to an older Worktrace. Select it, press the minus button, then the plus button, and choose Worktrace again.</p>}
          </div>
          <button className="main-button" onClick={() => { setHasOpened(true); void api.openPermission('titles') }}>Open the setting</button>
        </li>
      ) : (
        <li key={one.appId} className="hint">
          <div>
            <b>{one.name}: website not visible yet</b>
            <p className="quiet">{one.ask ? `macOS asks once whether Worktrace may read the page in front in ${one.name}.` : `Turn on ${one.name} for Worktrace under Automation.`}</p>
          </div>
          <button className="quiet-button" onClick={() => void (one.ask ? api.askBrowser(one.appId) : api.openPermission('browser'))}>
            {one.ask ? `Allow ${one.name}` : 'Open the setting'}
          </button>
        </li>
      )))}
    </ul>
  )
}
