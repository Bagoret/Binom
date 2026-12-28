import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { closeUp, type Area, type Picture } from '../../core/steps'
import { api } from './api'
import { Dialog } from './parts'

/** The picture of a step with its element marked and the rest a little darker. A click shows it in full size. In cover mode a dragged area is reported. */
export function Shot({ recording, step, picture, label, number, isCovering = false, onCover }: {
  recording: number; step: number; picture: Picture; label: string; number: number; isCovering?: boolean; onCover?(area: Area): void
}) {
  const [source, setSource] = useState<string | null>(null)
  const [isLarge, setLarge] = useState(false)
  const [area, setArea] = useState<Area | null>(null)
  const from = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    let isGone = false
    void api.picture(recording, step).then((data) => { if (!isGone) setSource(data) })
    return () => { isGone = true }
  }, [recording, step, picture.version])
  const point = (event: PointerEvent): { x: number; y: number } => {
    const box = event.currentTarget.getBoundingClientRect()
    const part = (value: number, size: number): number => Math.min(1, Math.max(0, value / size))
    return { x: part(event.clientX - box.left, box.width), y: part(event.clientY - box.top, box.height) }
  }
  const style = ({ x, y, w, h }: Area) => ({ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` })
  const { mark, also = [], close } = picture
  const lit = [...(close ? [close] : []), ...also, ...(mark ? [mark] : [])]
  const [left, top] = [Math.min(...lit.map(({ x }) => x)), Math.min(...lit.map(({ y }) => y))]
  const spot = { x: left, y: top, w: Math.max(...lit.map(({ x, w }) => x + w)) - left, h: Math.max(...lit.map(({ y, h }) => y + h)) - top }
  const marks = mark && !isCovering && (
    <>
      <i className="spot" style={style(spot)} aria-hidden />
      {also.map((one, i) => <i key={i} className="mark-frame other" style={style(one)} aria-hidden />)}
      <i className="mark-frame" style={style(mark)} aria-hidden />
      <i className={mark.x * picture.width > 40 ? 'mark-number' : 'mark-number right'} style={style(mark)} aria-hidden><b>{number}</b></i>
    </>
  )
  const part = isCovering ? null : closeUp(picture)
  const image = source && <img src={source} alt={label} draggable={false} />
  if (!isCovering) return (
    <div className="shots">
      <button className="shot" style={{ aspectRatio: `${picture.width} / ${picture.height}` }} aria-label={`${label}. Show in full size`} onClick={() => setLarge(true)}>{image}{marks}</button>
      {part && (
        <div className="shot close-up" style={{ aspectRatio: `${part.w * picture.width} / ${part.h * picture.height}`, width: `min(100%, ${Math.round(part.w * picture.width * 0.75)}px)` }}>
          <div style={{ width: `${100 / part.w}%`, height: `${100 / part.h}%`, left: `${(-100 * part.x) / part.w}%`, top: `${(-100 * part.y) / part.h}%` }}>{source && <img src={source} alt="The menu from close by" draggable={false} />}{marks}</div>
        </div>
      )}
      {isLarge && (
        <Dialog title={label} isWide onClose={() => setLarge(false)}>
          <div className="shot full" style={{ width: `min(${picture.width}px, calc(100vw - 100px))`, aspectRatio: `${picture.width} / ${picture.height}` }}>{image}{marks}</div>
          <form method="dialog"><button className="main-button">Close</button></form>
        </Dialog>
      )}
    </div>
  )
  return (
    <div className={isCovering ? 'shot covering' : 'shot'} style={{ aspectRatio: `${picture.width} / ${picture.height}` }}
      onPointerDown={(event) => { if (isCovering) { event.currentTarget.setPointerCapture(event.pointerId); from.current = point(event); setArea(null) } }}
      onPointerMove={(event) => {
        if (!from.current) return
        const [a, b] = [from.current, point(event)]
        setArea({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })
      }}
      onPointerUp={() => {
        from.current = null
        if (area && area.w * picture.width > 4 && area.h * picture.height > 4) onCover?.(area)
        setArea(null)
      }}>
      {image}
      {area && <i className="cover-frame" style={style(area)} aria-hidden />}
    </div>
  )
}
