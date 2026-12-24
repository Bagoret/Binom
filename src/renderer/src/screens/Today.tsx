import { Pause, Play } from 'lucide-react'
import { useState } from 'react'
import type { BlockView } from '../../../core/api'
import { addDays, clock, duration, HOUR, midnightBefore } from '../../../core/time'
import { api, useQuery, useShared } from '../api'
import { Detail } from '../Detail'
import { colour, dayName, longDate, plainDate } from '../format'
import { AppIcon, CategoryBar, CategoryTag, DateNav, Empty } from '../parts'

function Recorder() {
  const { state, act } = useShared()
  const { status, current, currentTask, away } = state
  const isOn = status === 'on'
  let title = 'Not recording'
  let text = 'Start it, and Worktrace notes which app and page you use.'
  if (status === 'paused' && state.pausedUntil) {
    title = `Paused until ${clock(state.pausedUntil, state.offset)}`
    text = 'It starts again by itself.'
  } else if (isOn && state.failing) {
    title = 'Cannot see the active app'
    text = 'Worktrace keeps trying. If this stays, quit it in the menu bar and open it again.'
  } else if (isOn && away) {
    title = 'Waiting for you'
    text = 'No input for 3 minutes. It goes on when you are back.'
  } else if (isOn) {
    title = !current ? 'Recording' : current.hidden ? 'Hidden app or site' : (currentTask?.name ?? current.app)
    text = !current ? 'Looking for the active app.' : current.hidden ? 'Only the time counts here.'
      : [currentTask && current.app, current.site ?? current.title].filter(Boolean).join(', ')
  }
  return (
    <section className={`recorder ${isOn ? 'on' : ''}`} aria-label="Recording">
      {isOn && current && !away && !state.failing
        ? <AppIcon appId={current.appId} name={current.app} size={36} />
        : <i className="ring" aria-hidden />}
      <div className="recorder-text">
        {isOn && <p className="over">Recording now</p>}
        <p className="now">{title}</p>
        <p className="quiet">{text}</p>
      </div>
      {isOn && <button className="quiet-button" onClick={() => void act(() => api.record('hour'))}>Pause for 1 hour</button>}
      <button className={isOn ? 'big-button' : 'big-button main-button'} onClick={() => void act(() => api.record(isOn ? 'stop' : 'start'))}>
        {isOn ? <><Pause size={17} aria-hidden />Pause</> : <><Play size={17} aria-hidden />Start recording</>}
      </button>
    </section>
  )
}

function Missing() {
  const { state } = useShared()
  if (state.titles === 'missing') {
    return (
      <p className="hint">
        <span>Window titles are missing, so tasks only get the name of the app. Turn on Worktrace under Accessibility.</span>
        <button className="quiet-button" onClick={() => void api.openPermission('titles')}>Open the setting</button>
      </p>
    )
  }
  const browser = state.browser
  if (browser?.access === 'open') {
    return (
      <p className="hint">
        <span>Pages in {browser.name} are not recorded yet. macOS asks once whether Worktrace may read their title and address.</span>
        <button className="quiet-button" onClick={() => void api.askBrowser()}>Allow {browser.name}</button>
      </p>
    )
  }
  if (browser?.access === 'denied') {
    return (
      <p className="hint">
        <span>Pages in {browser.name} are not recorded. Turn on {browser.name} for Worktrace under Automation.</span>
        <button className="quiet-button" onClick={() => void api.openPermission('browser')}>Open the setting</button>
      </p>
    )
  }
  return null
}

function Timeline({ blocks, selected, onSelect }: { blocks: BlockView[]; selected: number | null; onSelect(id: number): void }) {
  const [over, setOver] = useState<BlockView | null>(null)
  const first = blocks[0]!
  const offset = first.offset
  const midnight = midnightBefore(first.start, offset)
  const from = Math.floor((first.start - midnight) / HOUR)
  const to = Math.max(from + 8, Math.ceil((blocks.at(-1)!.end - midnight) / HOUR))
  const place = (ms: number): number => ((ms - midnight) / HOUR - from) / (to - from) * 100
  const every = to - from > 14 ? 2 : 1
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((hour) => (hour - from) % every === 0)
  return (
    <div className="timeline" aria-hidden onMouseLeave={() => setOver(null)}>
      <div className="track">
        {hours.map((hour) => <i key={hour} className="tick" style={{ left: `${(hour - from) / (to - from) * 100}%` }} />)}
        {blocks.map((block) => (
          <div key={block.id} className={`bar ${block.id === selected ? 'selected' : ''}`}
            onMouseEnter={() => setOver(block)} onClick={() => onSelect(block.id)}
            style={{ left: `${place(block.start)}%`, width: `${place(block.end) - place(block.start)}%` }}>
            <i style={{ background: colour(block.category) }} />
          </div>
        ))}
        {over && (
          <div className="tip" style={{ left: `clamp(120px, ${(place(over.start) + place(over.end)) / 2}%, calc(100% - 120px))` }}>
            <b>{over.name}</b>
            <span>{over.category}</span>
            <span>{clock(over.start, over.offset)} to {clock(over.end, over.offset)}, {duration(over.active)}</span>
          </div>
        )}
      </div>
      <div className="hours">
        {hours.map((hour) => <span key={hour} style={{ left: `${(hour - from) / (to - from) * 100}%` }}>{String(hour % 24).padStart(2, '0')}:00</span>)}
      </div>
    </div>
  )
}

export function Today() {
  const { state, version } = useShared()
  const [chosen, setChosen] = useState<string | null>(null) // null follows the clock over midnight
  const [selected, setSelected] = useState<number | null>(null)
  const day = chosen ?? state.today
  const { data, failed } = useQuery(() => api.day(day), `${day} ${version}`)
  const view = data?.day === day ? data : null
  const isToday = day === state.today
  const go = (next: string): void => { setChosen(next === state.today ? null : next); setSelected(null) }
  return (
    <div className="with-detail">
      <div className="page">
        <header>
          <div><h1>{dayName(day, state.today)}</h1><p className="quiet">{day >= addDays(state.today, -1) ? longDate(day) : plainDate(day)}</p></div>
          <DateNav day={day} today={state.today} onChange={go} />
        </header>
        {isToday && <Recorder />}
        {isToday && state.status === 'on' && <Missing />}
        {failed && <Empty title="This day could not be read"><p>Choose the day again, or restart Worktrace.</p></Empty>}
        {view && view.blocks.length === 0 && !failed && (
          <Empty title={isToday ? 'Nothing recorded today' : 'Nothing recorded on this day'}>
            {isToday
              ? <p>{state.status === 'on' ? 'Work as usual. Your first task appears here within a minute.' : 'Press Start recording and work as usual. Your tasks appear here by themselves.'}</p>
              : <p>Use the arrows to look at another day.</p>}
          </Empty>
        )}
        {view && view.blocks.length > 0 && (
          <>
            <section aria-label="Overview" className="overview">
              <p className="total"><b>{duration(view.active)}</b> active</p>
              <Timeline blocks={view.blocks} selected={selected} onSelect={setSelected} />
              <CategoryBar totals={view.categories} />
            </section>
            <section aria-labelledby="blocks-title">
              <h2 id="blocks-title">Tasks</h2>
              <ul className="rows">
                {[...view.blocks].reverse().map((block) => (
                  <li key={block.id}>
                    <button className="row" aria-expanded={block.id === selected} onClick={() => setSelected(block.id === selected ? null : block.id)}>
                      <i className="edge" style={{ background: colour(block.category) }} aria-hidden />
                      <span className="row-time">{clock(block.start, block.offset)}<span className="till"> to {clock(block.end, block.offset)}</span></span>
                      <span className="row-name"><b>{block.name}</b>{block.nameFrom === 'ai' && <em className="ai">AI</em>}
                        <CategoryTag category={block.category} /></span>
                      <span className="row-apps">{[...new Map(block.places.map((place) => [place.appId, place])).values()].slice(0, 4).map((place) =>
                        <AppIcon key={place.appId} appId={place.appId} name={place.app} />)}</span>
                      <span className="row-length">{duration(block.active)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
      {selected !== null && view && <Detail key={selected} id={selected} day={day} onSelect={setSelected} />}
    </div>
  )
}
