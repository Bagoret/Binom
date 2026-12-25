import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Area, Picture } from '../../core/steps'
import { api } from './api'

/** The picture of a step with its element marked. In cover mode a dragged area is reported. */
export function Shot({ recording, step, picture, label, isCovering = false, onCover }: {
  recording: number; step: number; picture: Picture; label: string; isCovering?: boolean; onCover?(area: Area): void
}) {
  const [source, setSource] = useState<string | null>(null)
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
      {source && <img src={source} alt={label} draggable={false} />}
      {picture.mark && <i className="mark-frame" style={style(picture.mark)} aria-hidden />}
      {area && <i className="cover-frame" style={style(area)} aria-hidden />}
    </div>
  )
}
