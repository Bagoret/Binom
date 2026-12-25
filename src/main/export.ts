import { BrowserWindow, dialog, nativeImage, app } from 'electron'
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { sopFileName } from '../core/sop'
import { sopHtml, sopJson, sopMarkdown } from '../core/sop-doc'
import type { Area } from '../core/steps'
import { cover, outline } from './cover'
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

/** The picture of a step with a frame around its element. */
export function markedPicture(recordings: Recordings, id: number, step: number): Buffer | null {
  const jpeg = recordings.picture(id, step)
  const mark = recordings.get(id)?.steps.find((one) => one.id === step)?.picture?.mark
  return jpeg && (mark ? changed(jpeg, (pixels, width, height) => outline(pixels, width, height, mark)) : jpeg)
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
  const marked = (step: number): Buffer | null => markedPicture(recordings, id, step)
  if (kind === 'markdown') {
    const folder = freePath(filePath)
    mkdirSync(join(folder, 'pictures'), { recursive: true })
    const having = new Set<number>()
    sop.steps.forEach((step, i) => {
      const jpeg = marked(step.id)
      if (!jpeg) return
      having.add(step.id)
      writeFileSync(join(folder, 'pictures', `step-${i + 1}.jpg`), jpeg)
    })
    writeFileSync(join(folder, 'sop.md'), sopMarkdown(sop, 'pictures', (step) => having.has(step)))
    writeFileSync(join(folder, 'steps.json'), sopJson(sop, recording))
    return basename(folder)
  }
  const page = join(app.getPath('userData'), 'print.html')
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } })
  try {
    writeFileSync(page, sopHtml(sop, (step) => {
      const jpeg = marked(step)
      return jpeg && `data:image/jpeg;base64,${jpeg.toString('base64')}`
    }), { mode: 0o600 })
    await window.loadFile(page)
    writeFileSync(filePath, await window.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.7, bottom: 0.7, left: 0.7, right: 0.7 } }))
  } finally {
    window.destroy()
    rmSync(page, { force: true })
  }
  return basename(filePath)
}
