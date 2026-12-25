import { X } from 'lucide-react'
import { useState } from 'react'
import type { Settings as Values } from '../../../core/api'
import { siteFromInput } from '../../../core/privacy'
import { Access } from '../Access'
import { api, useShared } from '../api'
import { LocalAi } from '../LocalAi'
import { Understand } from '../Understand'
import { Dialog } from '../parts'

function Exclusions({ label, hint, placeholder, values, check, onChange }: {
  label: string; hint: string; placeholder: string; values: string[]; check(text: string): string | null; onChange(values: string[]): void
}) {
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  const id = label.replaceAll(' ', '-')
  const add = (): void => {
    const value = check(text)
    if (!value) return setWrong(true)
    if (!values.includes(value)) onChange([...values, value])
    setText('')
  }
  return (
    <div className="setting-block">
      <label htmlFor={id}>{label}</label>
      <p className="quiet" id={`${id}-hint`}>{hint}</p>
      <form className="field-row" onSubmit={(event) => { event.preventDefault(); add() }}>
        <input id={id} type="text" value={text} placeholder={placeholder} autoComplete="off" aria-describedby={`${id}-hint`} aria-invalid={wrong}
          onChange={(event) => { setText(event.target.value); setWrong(false) }} />
        <button type="submit" className="quiet-button" disabled={!text.trim()}>Add</button>
      </form>
      {wrong && <p className="wrong" role="alert">Type it like this: {placeholder}</p>}
      {values.length > 0 && (
        <ul className="chips">
          {values.map((value) => (
            <li key={value}>{value}<button aria-label={`Remove ${value}`} title="Remove" onClick={() => onChange(values.filter((one) => one !== value))}><X size={14} /></button></li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Switch({ label, hint, value, disabled, onChange }: { label: string; hint: string; value: boolean; disabled?: boolean; onChange(value: boolean): void }) {
  return (
    <label className="switch">
      <span><b>{label}</b><span className="quiet">{hint}</span></span>
      <input type="checkbox" role="switch" checked={value} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  )
}

export function Settings() {
  const { state, act } = useShared()
  const { settings } = state
  const [asking, setAsking] = useState(false)
  const [keepLess, setKeepLess] = useState<number | null>(null)
  const save = (change: Partial<Values>, done = 'Saved'): void => void act(() => api.saveSettings({ ...settings, ...change }), done)
  const keep = (days: number): void => {
    const isLess = days !== 0 && (settings.keepDays === 0 || days < settings.keepDays)
    if (isLess) setKeepLess(days)
    else save({ keepDays: days })
  }
  return (
    <div className="page settings">
      <header><div><h1>Settings</h1></div></header>

      <section aria-labelledby="s-access"><h2 id="s-access">What Binom may read</h2><Access /></section>

      <section aria-labelledby="s-hide">
        <h2 id="s-hide">Never record</h2>
        <p className="quiet">These count as hidden time, without a name, title or address. That also applies to what is recorded already. Private windows and password managers are always hidden.</p>
        <Exclusions label="Apps" hint="The name as you see it in the Dock or the task bar." placeholder="Diary" values={settings.excludedApps}
          check={(text) => text.trim() || null} onChange={(excludedApps) => save({ excludedApps })} />
        <Exclusions label="Sites" hint="Pages below it are hidden too." placeholder="mybank.com" values={settings.excludedSites}
          check={siteFromInput} onChange={(excludedSites) => save({ excludedSites })} />
      </section>

      <section aria-labelledby="s-data">
        <h2 id="s-data">Your data</h2>
        <p className="quiet">Everything stays in a file on this computer. Binom has no account and sends nothing. It uses the internet only if you load the local AI below.</p>
        <div className="setting-line">
          <label htmlFor="keep">Keep recordings for</label>
          <select id="keep" value={settings.keepDays} onChange={(event) => keep(Number(event.target.value))}>
            <option value={30}>30 days</option><option value={90}>90 days</option><option value={0}>Forever</option>
          </select>
        </div>
        <div className="setting-line">
          <span>Delete recordings</span>
          <span className="buttons">
            <button className="quiet-button" onClick={() => setAsking(true)}>Delete last hour</button>
            <button className="danger-button" onClick={() => void act(() => api.deleteEverything())}>Delete everything</button>
          </span>
        </div>
      </section>

      {state.follow && (
        <section aria-labelledby="s-look">
          <h2 id="s-look">Understand my tasks</h2>
          <Understand />
          <div className="setting-line">
            <label htmlFor="keep-pictures">Keep pictures for<span className="quiet block">Pictures in your SOPs stay. All others take at most 2 GB.</span></label>
            <select id="keep-pictures" value={settings.keepPictures} onChange={(event) => save({ keepPictures: Number(event.target.value) })}>
              <option value={1}>1 day</option><option value={7}>7 days</option><option value={30}>30 days</option>
            </select>
          </div>
        </section>
      )}

      {state.model && (
        <LocalAi model={state.model}>
          <Switch label="Suggest task names" hint="Only while the computer is plugged in and nobody uses it. The names are marked AI, and yours always win."
            value={settings.aiNames} disabled={!settings.aiNames && state.model.at !== 'ready'} onChange={(aiNames) => save({ aiNames })} />
        </LocalAi>
      )}

      <section aria-labelledby="s-more">
        <h2 id="s-more">More</h2>
        <Switch label="Open at login" hint="Binom starts in the menu bar when you log in." value={settings.openAtLogin} onChange={(openAtLogin) => save({ openAtLogin })} />
      </section>
      <p className="quiet version">Binom {state.version}</p>

      {asking && (
        <Dialog title="Delete the last hour?" onClose={() => setAsking(false)}>
          <p>All that was recorded in the last 60 minutes goes. This cannot be undone.</p>
          <form method="dialog"><button className="quiet-button">Cancel</button>
            <button className="danger-button" onClick={() => void act(() => api.deleteLastHour(), 'The last hour is deleted')}>Delete last hour</button></form>
        </Dialog>
      )}
      {keepLess !== null && (
        <Dialog title={`Keep only ${keepLess} days?`} onClose={() => setKeepLess(null)}>
          <p>Everything older is deleted now. This cannot be undone.</p>
          <form method="dialog"><button className="quiet-button">Cancel</button>
            <button className="danger-button" onClick={() => save({ keepDays: keepLess })}>Delete older days</button></form>
        </Dialog>
      )}
    </div>
  )
}
