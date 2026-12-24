import type { ReactNode } from 'react'
import { duration } from '../../core/time'
import { DateNav, Empty, Segments } from './parts'
import type { useRange } from './useRange'

/** The head of the screens that add up a day or a week. */
export function RangePage({ name, range, children }: { name: string; range: ReturnType<typeof useRange>; children: ReactNode }) {
  const { data, failed } = range
  return (
    <div className="page">
      <header>
        <div><h1>{name}</h1><p className="quiet">{range.title}, {range.subtitle}{data && data.active > 0 && `, ${duration(data.active)} active`}</p></div>
        <div className="head-tools">
          <Segments label="Time" value={range.span} onChange={range.setSpan} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} />
          <DateNav day={range.from} today={range.today} step={range.span === 'week' ? 7 : 1} unit={range.span} onChange={range.go} />
        </div>
      </header>
      {failed && <Empty title="This could not be read"><p>Choose another day and come back, or restart Worktrace.</p></Empty>}
      {!failed && data && (data.active === 0
        ? <Empty title={`Nothing recorded ${range.span === 'week' ? 'in this week' : 'on this day'}`}><p>Go back to an earlier {range.span}, or start recording under Today.</p></Empty>
        : children)}
    </div>
  )
}
