import { FileDown } from 'lucide-react'
import { useState } from 'react'
import type { Repeat } from '../../../core/repeats'
import { clock, duration } from '../../../core/time'
import { api, useQuery, useShared } from '../api'
import { colour, plural, shortDate } from '../format'
import { CategoryTag, Empty } from '../parts'

function Evidence({ repeat }: { repeat: Repeat }) {
  const { state, act, say, startTask } = useShared()
  const save = (): Promise<void> => act(async () => {
    const path = await api.exportSop(repeat.id)
    if (path) say(`Saved as ${path.split(/[\\/]/).at(-1)}`)
  })
  return (
    <div className="evidence">
      <div>
        <h3>Usual steps</h3>
        <ol className="steps">
          {repeat.steps.map((step, i) => (
            <li key={step.label}>
              <span className="step-number">{i + 1}</span>
              <span><b>{step.label}</b>{step.site && <span className="quiet">{step.app}, {step.site}</span>}</span>
              <span className="quiet">{step.seenIn} of {repeat.count}</span>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <h3>Seen on</h3>
        <ul className="occasions">
          {[...repeat.occasions].reverse().slice(0, 8).map((one) => (
            <li key={one.start}><span>{shortDate(one.day)}, {clock(one.start, one.offset)}</span><span className="row-length">{duration(one.ms)}</span></li>
          ))}
          {repeat.occasions.length > 8 && <li className="quiet">and {repeat.occasions.length - 8} more</li>}
        </ul>
      </div>
      <div className="evidence-foot">
        <p className="quiet">Record it once to get an SOP with each click and a picture. The draft only lists apps and pages in their usual order.</p>
        {state.tasks && <button className="main-button" onClick={() => startTask(repeat.name)}>Record this task</button>}
        <button className="quiet-button" onClick={() => void save()}><FileDown size={16} aria-hidden />Save as SOP draft</button>
      </div>
    </div>
  )
}

export function Repeats() {
  const { version } = useShared()
  const { data, failed } = useQuery(() => api.repeats(), String(version))
  const [open, setOpen] = useState<string | null>(null)
  const shown = open ?? data?.repeats[0]?.id
  return (
    <div className="page">
      <header><div><h1>Repeated work</h1><p className="quiet">Work that came back at least 3 times in the last {data?.days ?? 60} days, the most time first. A good place to look for something to automate.</p></div></header>
      {failed && <Empty title="This could not be read"><p>Go to another screen and come back, or restart Worktrace.</p></Empty>}
      {data && data.repeats.length === 0 && !failed && (
        <Empty title="Nothing has come back three times yet"><p>Keep recording for a few days. Work that you do again and again appears here with its usual steps.</p></Empty>
      )}
      <ul className="repeats">
        {data?.repeats.map((repeat) => (
          <li key={repeat.id} className={shown === repeat.id ? 'open' : ''}>
            <button className="repeat-head" aria-expanded={shown === repeat.id} onClick={() => setOpen(shown === repeat.id ? '' : repeat.id)}>
              <i className="edge" style={{ background: colour(repeat.category) }} aria-hidden />
              <span className="row-name"><b>{repeat.name}</b>{repeat.kind === 'sequence' ? <span className="category">Same order of apps</span> : <CategoryTag category={repeat.category} />}</span>
              <span className="figure"><b>{repeat.count}</b><span className="quiet">{plural(repeat.count, 'time').split(' ')[1]}</span></span>
              <span className="figure"><b>{duration(repeat.average)}</b><span className="quiet">each</span></span>
              <span className="figure"><b>{duration(repeat.total)}</b><span className="quiet">in total</span></span>
            </button>
            {shown === repeat.id && <Evidence repeat={repeat} />}
          </li>
        ))}
      </ul>
    </div>
  )
}
