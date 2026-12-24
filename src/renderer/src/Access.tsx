import { Check, CircleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { api, useShared } from './api'

function Line({ good, title, children, button }: { good: boolean; title: string; children: ReactNode; button?: ReactNode }) {
  return (
    <li className="access">
      <span className={good ? 'mark good' : 'mark'}>{good ? <Check size={15} aria-hidden /> : <CircleAlert size={15} aria-hidden />}</span>
      <div><b>{title}</b><p className="quiet">{children}</p></div>
      {button}
    </li>
  )
}

/** What macOS has to allow, with a live answer. */
export function Access({ strong = false }: { strong?: boolean }) {
  const { state } = useShared()
  if (state.titles === 'not needed') {
    return <ul className="accesses"><Line good title="No permission needed">Window titles can be read right away. Pages in browsers count by app only, because they do not tell which windows are private.</Line></ul>
  }
  const isOn = state.titles === 'granted'
  const browser = state.browser
  return (
    <ul className="accesses">
      <Line good={isOn} title={isOn ? 'Accessibility is on' : 'Accessibility is off'}
        button={!isOn && <button className={strong ? 'main-button' : 'quiet-button'} onClick={() => void api.openPermission('titles')}>Open the setting</button>}>
        {isOn ? 'Worktrace can read window titles.' : 'It lets Worktrace read window titles, so tasks get real names. Turn on Worktrace in the list. Without it, only app names are recorded.'}
      </Line>
      <Line good={browser?.access === 'granted'} title={browser ? `Pages in ${browser.name}` : 'Pages in your browser'}
        button={browser?.access === 'open' ? <button className="quiet-button" onClick={() => void api.askBrowser()}>Allow {browser.name}</button>
          : browser?.access === 'denied' ? <button className="quiet-button" onClick={() => void api.openPermission('browser')}>Open the setting</button> : undefined}>
        {!browser ? 'Once you record and use your browser, Worktrace offers to read the title and address of its front page.'
          : browser.access === 'granted' ? 'Worktrace can read the title and address of the front page. Private windows stay hidden.'
            : browser.access === 'unsupported' ? 'This browser does not tell which windows are private, so only the app is recorded.'
              : browser.access === 'not running' ? 'Open this browser once more to see whether its pages can be read.'
                : 'It lets Worktrace read the title and address of the front page. Without it, only the app is recorded.'}
      </Line>
    </ul>
  )
}
