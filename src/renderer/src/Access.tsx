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
  return (
    <ul className="accesses">
      <Line good={isOn} title={isOn ? 'Accessibility is on' : 'Accessibility is off'}
        button={!isOn && <button className={strong ? 'main-button' : 'quiet-button'} onClick={() => void api.openPermission('titles')}>Open the setting</button>}>
        {isOn ? 'Worktrace can read window titles, and the page in front in Chrome, Brave and Comet.'
          : 'It lets Worktrace read window titles and websites, so tasks get real names. Turn on Worktrace in the list. If it is already on there, remove it with the minus button and add it again: the entry belongs to an older version.'}
      </Line>
      {state.browsers.map(({ appId, name, access, visible }) => (
        <Line key={appId} good={visible === true || access === 'granted'} title={`Pages in ${name}`}
          button={visible === true ? undefined : access === 'open' ? <button className="quiet-button" onClick={() => void api.askBrowser(appId)}>Allow {name}</button>
            : access === 'denied' ? <button className="quiet-button" onClick={() => void api.openPermission('browser')}>Open the setting</button> : undefined}>
          {access === 'unsupported' ? 'This browser does not tell which windows are private, so only the app is recorded.'
            : visible === true || access === 'granted' ? 'Worktrace can read the title and address of the front page. Private windows stay hidden.'
              : access === 'not running' ? 'Open this browser once more to see whether its pages can be read.'
                : isOn && visible === null ? 'Use this browser once more. Worktrace then sees whether Accessibility is enough.'
                  : 'Worktrace cannot read its front page yet, so only the app is recorded.'}
        </Line>
      ))}
    </ul>
  )
}
