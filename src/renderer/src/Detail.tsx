import { Merge, Scissors, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { BlockDetail } from '../../core/api'
import { placeLabel } from '../../core/places'
import { clock, duration } from '../../core/time'
import { CATEGORIES, type Category, type Session } from '../../core/types'
import { api, useQuery, useShared } from './api'
import { plural, SOURCES } from './format'
import { AppIcon } from './parts'

const SHOWN = 60

function NameField({ block, onSave }: { block: BlockDetail; onSave(name: string): void }) {
  const [name, setName] = useState(block.name)
  const isNew = name.trim() !== '' && name.trim() !== block.name
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (isNew) onSave(name) }}>
      <label htmlFor="task-name">Name</label>
      <div className="field-row">
        <input id="task-name" type="text" value={name} maxLength={120} autoComplete="off" onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Escape' && isNew) { event.stopPropagation(); setName(block.name) } }} />
        {isNew && <button type="submit" className="main-button">Save</button>}
      </div>
    </form>
  )
}

export function Detail({ id, day, onSelect }: { id: number; day: string; onSelect(id: number | null): void }) {
  const { version, act } = useShared()
  const { data: block } = useQuery(() => api.block(id, day), `${id} ${day} ${version}`)
  const [all, setAll] = useState(false)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => { close.current?.focus({ preventScroll: true }) }, [])
  const mergeUp = async (): Promise<void> => {
    await act(() => api.mergeUp(id, day), 'Merged with the task before it')
  }
  const line = (session: Session, i: number) => (
    <li key={session.id}>
      <span className="row-time">{clock(session.start, session.offset)}</span>
      <AppIcon appId={session.appId} name={session.app} size={18} />
      <span className="session-text">
        <span>{session.hidden ? 'Hidden' : session.title ?? session.app}</span>
        {!session.hidden && session.title && session.title !== placeLabel(session) && <span className="quiet">{placeLabel(session)}</span>}
      </span>
      <span className="row-length">{duration(session.end - session.start)}</span>
      {i > 0 && (
        <button className="icon-button split" title="Start a new task here" aria-label={`Start a new task at ${clock(session.start, session.offset)}`}
          onClick={() => void act(() => api.split(session.id), 'Split into two tasks')}><Scissors size={15} /></button>
      )}
    </li>
  )
  return (
    <aside className="detail" aria-label="Task" onKeyDown={(event) => { if (event.key === 'Escape') onSelect(null) }}>
      <div className="detail-head">
        <h2>Task</h2>
        <button ref={close} className="icon-button" aria-label="Close" title="Close" onClick={() => onSelect(null)}><X size={18} /></button>
      </div>
      {block && (
        <>
          <p className="detail-time"><b>{duration(block.active)}</b> from {clock(block.start, block.offset)} to {clock(block.end, block.offset)}</p>
          <NameField key={`${block.id} ${block.name}`} block={block} onSave={(name) => void act(() => api.rename(id, day, name), 'Saved. Similar work gets this name too.')} />
          <p className="quiet source">{SOURCES[block.nameFrom]}</p>
          <label htmlFor="task-category">Category</label>
          <select id="task-category" value={block.category}
            onChange={(event) => void act(() => api.recategorize(id, day, event.target.value as Category), 'Saved. Similar work gets this category too.')}>
            {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
          </select>
          <p className="quiet source">{SOURCES[block.categoryFrom]}</p>
          {block.canMerge && (
            <button className="quiet-button wide" onClick={() => void mergeUp()}><Merge size={16} aria-hidden />Merge with the task before it</button>
          )}
          <h3>{plural(block.sessions.length, 'step')}</h3>
          <ol className="sessions">{block.sessions.slice(0, all ? undefined : SHOWN).map(line)}</ol>
          {!all && block.sessions.length > SHOWN && (
            <button className="quiet-button wide" onClick={() => setAll(true)}>Show all {block.sessions.length}</button>
          )}
        </>
      )}
    </aside>
  )
}
