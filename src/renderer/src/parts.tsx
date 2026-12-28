import { ChevronLeft, ChevronRight, EyeOff, AppWindow } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CategoryTotal } from '../../core/summary'
import { addDays, duration } from '../../core/time'
import type { Category } from '../../core/types'
import { api } from './api'
import { colour } from './format'

const icons = new Map<string, string | null>()

export function AppIcon({ appId, name, size = 20 }: { appId: string; name: string; size?: number }) {
  const [, setLoaded] = useState(0)
  useEffect(() => {
    if (!appId || icons.has(appId)) return
    let isGone = false
    void api.icon(appId).then((icon) => {
      icons.set(appId, icon)
      if (!isGone) setLoaded((one) => one + 1)
    })
    return () => { isGone = true }
  }, [appId])
  const icon = icons.get(appId)
  if (icon) return <img className="app-icon" src={icon} width={size} height={size} alt="" title={name} />
  const Plain = name === 'Hidden' ? EyeOff : AppWindow
  return <span className="app-icon plain" style={{ width: size, height: size }} title={name}><Plain size={size - 6} aria-hidden /></span>
}

export function CategoryTag({ category }: { category: Category }) {
  return <span className="category"><i className="dot" style={{ background: colour(category) }} />{category}</span>
}

export function CategoryBar({ totals }: { totals: CategoryTotal[] }) {
  const all = totals.reduce((ms, one) => ms + one.ms, 0)
  if (all === 0) return null
  return (
    <figure className="category-bar">
      <div className="stack" aria-hidden>
        {totals.map(({ category, ms }) => (
          <i key={category} style={{ flexGrow: ms, background: colour(category) }} title={`${category}: ${duration(ms)}`} />
        ))}
      </div>
      <figcaption>
        {totals.map(({ category, ms }) => (
          <span key={category}><CategoryTag category={category} /> <b>{duration(ms)}</b></span>
        ))}
      </figcaption>
    </figure>
  )
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children}</div>
}

export function Segments<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly { value: T; label: string }[]; value: T; onChange(value: T): void
}) {
  return (
    <div className="segments" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value} className={option.value === value ? 'on' : ''}>
          <input type="radio" name={label} checked={option.value === value} onChange={() => onChange(option.value)} />
          {option.label}
        </label>
      ))}
    </div>
  )
}

/** Goes back and forward by days or weeks, never into the future. */
export function DateNav({ day, today, step = 1, unit = 'day', onChange }: {
  day: string; today: string; step?: number; unit?: string; onChange(day: string): void
}) {
  const next = addDays(day, step)
  const isNow = next > today
  return (
    <div className="date-nav">
      <button className="icon-button" aria-label={`Previous ${unit}`} title={`Previous ${unit}`} onClick={() => onChange(addDays(day, -step))}><ChevronLeft size={18} /></button>
      <button className="quiet-button" disabled={isNow} onClick={() => onChange(today)}>{unit === 'week' ? 'This week' : 'Today'}</button>
      <button className="icon-button" aria-label={`Next ${unit}`} title={`Next ${unit}`} disabled={isNow} onClick={() => onChange(next)}><ChevronRight size={18} /></button>
    </div>
  )
}

export function Dialog({ title, children, isWide = false, onClose }: { title: string; children: ReactNode; isWide?: boolean; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className={isWide ? 'wide' : undefined} aria-label={title} onClose={onClose}>
      <h2>{title}</h2>
      {children}
    </dialog>
  )
}
