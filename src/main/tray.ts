import { Menu, nativeImage, Tray } from 'electron'
import { clock } from '../core/time'
import type { Status } from './recorder'

/** A ring, filled while it records. Drawn here, so that it is sharp in each size. */
function picture(filled: boolean): Electron.NativeImage {
  const image = nativeImage.createEmpty()
  for (const scale of [1, 2]) {
    const size = 18 * scale
    const pixels = Buffer.alloc(size * size * 4)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const far = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / scale
        const cover = (from: number, to: number): number =>
          Math.min(1, Math.max(0, (far - from) * scale + 0.5)) * Math.min(1, Math.max(0, (to - far) * scale + 0.5))
        const ink = Math.max(cover(5.4, 7), filled ? cover(-9, 3.4) : 0)
        pixels[(y * size + x) * 4 + 3] = Math.round(ink * 255)
      }
    }
    image.addRepresentation({ scaleFactor: scale, width: size, height: size, buffer: pixels })
  }
  image.setTemplateImage(true)
  return image
}

interface TrayDeps {
  status(): Status
  pausedUntil(): number | null
  offset(): number
  toggle(): void
  /** does it look at the screen? */
  looks(): boolean
  /** null if tasks cannot be recorded here */
  task(): 'none' | 'running' | null
  toggleTask(): void
  hour(): void
  open(): void
  quit(): void
}

export function createTray(deps: TrayDeps): { update(): void } {
  const [on, off] = [picture(true), picture(false)]
  const tray = new Tray(off)
  let shown = ''
  const update = (): void => {
    const status = deps.status()
    const until = deps.pausedUntil()
    const text = status === 'on' ? (deps.looks() ? 'Recording, and looking at your tasks' : 'Recording')
      : until === null ? 'Not recording' : `Paused until ${clock(until, deps.offset())}`
    const task = deps.task()
    if (`${text} ${task}` === shown) return
    shown = `${text} ${task}`
    tray.setImage(status === 'on' || task === 'running' ? on : off)
    tray.setToolTip(`Binom: ${text}`)
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: text, enabled: false },
      { type: 'separator' },
      ...(task ? [{ label: task === 'running' ? 'Stop recording the task' : 'Record a task', click: deps.toggleTask }, { type: 'separator' as const }] : []),
      { label: status === 'on' ? 'Pause' : 'Start recording', click: deps.toggle },
      { label: 'Pause for 1 hour', enabled: status === 'on', click: deps.hour },
      { type: 'separator' },
      { label: 'Open Binom', click: deps.open },
      { label: 'Quit', click: deps.quit },
    ]))
  }
  update()
  return { update }
}
