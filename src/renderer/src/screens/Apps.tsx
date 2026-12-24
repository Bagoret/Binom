import { ChevronRight } from 'lucide-react'
import { duration } from '../../../core/time'
import { plural } from '../format'
import { AppIcon } from '../parts'
import { RangePage } from '../RangeHead'
import { useRange } from '../useRange'

const TITLES = 12

export function Apps() {
  const range = useRange()
  const apps = range.data?.apps ?? []
  const most = Math.max(...apps.map(({ ms }) => ms), 1)
  return (
    <RangePage name="Apps" range={range}>
      <ul className="apps">
        {apps.map((app) => {
          const head = (
            <>
              <AppIcon appId={app.appId} name={app.app} size={28} />
              <span className="app-name"><b>{app.hidden ? 'Hidden apps and sites' : app.app}</b><i className="meter" aria-hidden><i style={{ width: `${app.ms / most * 100}%` }} /></i></span>
              <span className="row-length">{duration(app.ms)}</span>
            </>
          )
          const key = app.hidden ? 'hidden' : app.appId || app.app
          if (app.sites.length === 0) return <li key={key} className="app-head"><i className="no-chevron" />{head}</li>
          return (
            <li key={key}>
              <details>
                <summary className="app-head"><ChevronRight size={16} className="chevron" aria-hidden />{head}</summary>
                <div className="sites">
                  {app.sites.map((site) => (
                    <section key={site.label}>
                      {site.label && <h3><span>{site.label}</span><span className="row-length">{duration(site.ms)}</span></h3>}
                      <ul>
                        {site.titles.slice(0, TITLES).map((title) => <li key={title.label}><span>{title.label}</span><span className="row-length">{duration(title.ms)}</span></li>)}
                        {site.titles.length > TITLES && <li className="quiet">and {plural(site.titles.length - TITLES, 'more title')}</li>}
                      </ul>
                    </section>
                  ))}
                </div>
              </details>
            </li>
          )
        })}
      </ul>
    </RangePage>
  )
}
