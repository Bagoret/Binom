import { Check, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Access } from '../Access'
import { api, useShared } from '../api'
import { Understand } from '../Understand'

const RECORDED = ['The app you use and the title of its window', 'In browsers, the address of the page without its private parts', 'When you started and stopped']
const NEVER = ['What you type or copy', 'Pictures of your screen, unless you turn that on', 'The content of pages and documents', 'Private windows and password managers']

export function Welcome() {
  const { state, act } = useShared()
  const [step, setStep] = useState(0)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus() }, [step])
  const isLater = step === 1 && state.titles === 'missing'
  const isMac = state.platform === 'darwin'
  return (
    <div className="welcome">
      <div className="drag" />
      <div className="welcome-body">
        <p className="over">Step {step + 1} of 3</p>
        {step === 0 && (
          <>
            <h1 ref={title} tabIndex={-1}>See where your work goes</h1>
            <p className="lead">Binom notes which app and page you use, and works out your tasks from that. After some days it shows what you do again and again.</p>
            <div className="two">
              <section><h2>Recorded</h2><ul>{RECORDED.map((text) => <li key={text}><Check size={16} aria-hidden />{text}</li>)}</ul></section>
              <section><h2>Never recorded</h2><ul>{NEVER.map((text) => <li key={text}><X size={16} aria-hidden />{text}</li>)}</ul></section>
            </div>
            <p className="quiet">Everything stays on this computer. There is no account, and nothing is sent.</p>
          </>
        )}
        {step === 1 && (
          <>
            <h1 ref={title} tabIndex={-1}>{isMac ? 'What macOS asks you to allow' : 'Permissions'}</h1>
            <p className="lead">{isMac ? 'This page notices by itself when you change it. You can also go on without it and do it later in Settings.' : 'You can go on right away.'}</p>
            <Access strong />
          </>
        )}
        {step === 2 && (
          <>
            <h1 ref={title} tabIndex={-1}>Ready to start</h1>
            <p className="lead">Work as usual. The icon in the {isMac ? 'menu bar' : 'notification area'} shows whether it records, and you can pause there at any time.</p>
            <ul className="plain-list">
              <li>It pauses by itself after 3 minutes without input, and when the computer is locked.</li>
              <li>Closing the window does not stop it. Pause or Quit does.</li>
              <li>In Settings you can exclude apps and sites, and delete what was recorded.</li>
            </ul>
            <Understand />
          </>
        )}
        <div className="welcome-foot">
          {step > 0 && <button className="quiet-button" onClick={() => setStep(step - 1)}>Back</button>}
          {step < 2
            ? <button className={isLater ? 'big-button' : 'big-button main-button'} onClick={() => setStep(step + 1)}>{isLater ? 'Go on without it' : 'Continue'}</button>
            : <button className="big-button main-button" onClick={() => void act(() => api.welcomeDone())}>Start recording</button>}
        </div>
      </div>
    </div>
  )
}
