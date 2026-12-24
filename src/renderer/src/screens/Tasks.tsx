import { Search } from 'lucide-react'
import { useState } from 'react'
import { duration } from '../../../core/time'
import { plural } from '../format'
import { CategoryBar, CategoryTag, Empty } from '../parts'
import { RangePage } from '../RangeHead'
import { useRange } from '../useRange'

export function Tasks() {
  const range = useRange()
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  const tasks = (range.data?.tasks ?? []).filter(({ name, category }) => `${name} ${category}`.toLowerCase().includes(wanted))
  const most = Math.max(...(range.data?.tasks ?? []).map(({ ms }) => ms), 1)
  return (
    <RangePage name="Tasks" range={range}>
      <CategoryBar totals={range.data?.categories ?? []} />
      <div className="search">
        <Search size={16} aria-hidden />
        <input type="search" placeholder="Search tasks and categories" aria-label="Search tasks and categories" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      {tasks.length === 0
        ? <Empty title={`No task matches "${search.trim()}"`}><button className="quiet-button" onClick={() => setSearch('')}>Clear the search</button></Empty>
        : (
          <table className="totals">
            <thead><tr><th scope="col">Task</th><th scope="col">Category</th><th scope="col" className="wide-only">Seen</th><th scope="col" className="number">Time</th></tr></thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.key}>
                  <td><b>{task.name}</b><i className="meter" aria-hidden><i style={{ width: `${task.ms / most * 100}%` }} /></i></td>
                  <td><CategoryTag category={task.category} /></td>
                  <td className="wide-only quiet">{range.span === 'week' ? `on ${plural(task.days, 'day')}` : plural(task.blocks, 'time')}</td>
                  <td className="number">{duration(task.ms)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </RangePage>
  )
}
