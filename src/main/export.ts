import { BrowserWindow, dialog, nativeImage, app } from 'electron'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { sopFileName } from '../core/sop'
import { placeOf, sopHtml, sopJson, sopMarkdown } from '../core/sop-doc'
import { closeUp, type Area } from '../core/steps'
import { cover, outline, spotlight } from './cover'
import type { Recordings } from './recordings'

function changed(jpeg: Buffer, work: (pixels: Buffer, width: number, height: number) => void): Buffer {
  const image = nativeImage.createFromBuffer(jpeg)
  const { width, height } = image.getSize()
  const pixels = Buffer.from(image.toBitmap())
  work(pixels, width, height)
  return nativeImage.createFromBitmap(pixels, { width, height }).toJPEG(84)
}

/** Burns the cover in. The picture from before is gone. */
export function coverPicture(recordings: Recordings, id: number, step: number, area: Area): void {
  const path = recordings.picturePath(id, step)
  const jpeg = recordings.picture(id, step)
  if (!path || !jpeg) return
  writeFileSync(`${path}.new`, changed(jpeg, (pixels, width, height) => cover(pixels, width, height, area)), { mode: 0o600 })
  renameSync(`${path}.new`, path)
  recordings.change(id, (one) => { one.steps.find((each) => each.id === step)!.picture!.version++ })
}

/** The picture of a step with a frame around its element, for the local AI. More than 1280 pixels would only make it slower. */
export function markedPicture(recordings: Recordings, id: number, step: number): Buffer | null {
  const stored = recordings.picture(id, step)
  const image = stored && nativeImage.createFromBuffer(stored)
  const jpeg = image && image.getSize().width > 1280 ? image.resize({ width: 1280, quality: 'best' }).toJPEG(85) : stored
  const mark = recordings.get(id)?.steps.find((one) => one.id === step)?.picture?.mark
  return jpeg && (mark ? changed(jpeg, (pixels, width, height) => outline(pixels, width, height, mark)) : jpeg)
}

/** The picture of a step for a reader: the whole window with the place marked, and an open menu once more from close by. */
export function shownPicture(recordings: Recordings, id: number, step: number, number: number): { whole: Buffer; menu: Buffer | null } | null {
  const jpeg = recordings.picture(id, step)
  const picture = recordings.get(id)?.steps.find((one) => one.id === step)?.picture
  if (!jpeg || !picture) return null
  const { mark, also = [], close } = picture
  if (!mark) return { whole: jpeg, menu: null }
  const whole = changed(jpeg, (pixels, width, height) => spotlight(pixels, width, height, [...also, mark], close ? [close] : [], number))
  const part = closeUp(picture)
  if (!part) return { whole, menu: null }
  const image = nativeImage.createFromBuffer(whole)
  const { width, height } = image.getSize()
  return { whole, menu: image.crop({ x: Math.round(part.x * width), y: Math.round(part.y * height), width: Math.round(part.w * width), height: Math.round(part.h * height) }).toJPEG(88) }
}

/** Adds a number instead of writing over something. */
export function freePath(path: string): string {
  const [, stem, end] = /^(.*?)(\.[^./\\]+)?$/.exec(path)!
  let free = path
  for (let i = 2; existsSync(free); i++) free = `${stem} ${i}${end ?? ''}`
  return free
}

export async function saveRecording(recordings: Recordings, id: number, kind: 'markdown' | 'pdf'): Promise<string | null> {
  const recording = recordings.get(id)
  if (!recording?.sop) return null
  const { sop } = recording
  const stem = sopFileName(sop.title).replace(/\.md$/, '')
  const { filePath } = await dialog.showSaveDialog({
    defaultPath: join(app.getPath('documents'), kind === 'pdf' ? `${stem}.pdf` : stem), buttonLabel: 'Save',
    ...(kind === 'pdf' ? { filters: [{ name: 'PDF', extensions: ['pdf'] }] } : { message: 'A folder with the SOP, its pictures and the steps as JSON' }),
  })
  if (!filePath) return null
  const shown = new Map(sop.steps.map((step, i) => [step.id, shownPicture(recordings, id, step.id, i + 1)]))
  const places = new Map(recording.steps.map((step) => [step.id, placeOf(step)]))
  if (kind === 'markdown') {
    const folder = freePath(filePath)
    mkdirSync(join(folder, 'pictures'), { recursive: true })
    sop.steps.forEach((step, i) => {
      const picture = shown.get(step.id)
      if (!picture) return
      writeFileSync(join(folder, 'pictures', `step-${i + 1}.jpg`), picture.whole)
      if (picture.menu) writeFileSync(join(folder, 'pictures', `step-${i + 1}-menu.jpg`), picture.menu)
    })
    writeFileSync(join(folder, 'sop.md'), sopMarkdown(sop, 'pictures', (step) => !!shown.get(step), (step) => ({ place: places.get(step) ?? '', hasMenu: !!shown.get(step)?.menu })))
    writeFileSync(join(folder, 'steps.json'), sopJson(sop, recording))
    return basename(folder)
  }
  const page = join(app.getPath('userData'), 'print.html')
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } })
  try {
    const address = (jpeg: Buffer | null | undefined): string | null => (jpeg ? `data:image/jpeg;base64,${jpeg.toString('base64')}` : null)
    writeFileSync(page, sopHtml(sop, (step) => address(shown.get(step)?.whole), (step) => ({ place: places.get(step) ?? '', menu: address(shown.get(step)?.menu) })), { mode: 0o600 })
    await window.loadFile(page)
    writeFileSync(filePath, await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.7, bottom: 0.7, left: 0.7, right: 0.7 } }))
  } finally {
    window.destroy()
    rmSync(page, { force: true })
  }
  return basename(filePath)
}
