import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { Area } from '../core/steps'
import type { Api, Method } from '../core/api'
import { isDay } from '../core/time'
import { isCategory } from '../core/types'

type Check = (value: unknown) => boolean
const id: Check = (value) => Number.isSafeInteger(value) && (value as number) > 0
const oneOf = (...all: string[]): Check => (value) => all.includes(value as string)
const text = (limit: number): Check => (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= limit

const isTrueFalse: Check = (value) => typeof value === 'boolean'
const isPart = (value: unknown): boolean => typeof value === 'number' && value >= 0 && value <= 1
const isArea: Check = (value) => {
  const { x, y, w, h } = (value ?? {}) as Partial<Area>
  return [x, y, w, h].every(isPart)
}
const isObject: Check = (value) => typeof value === 'object' && value !== null

const isTexts: Check = (value) => isObject(value) && !Array.isArray(value) && Object.entries(value as object).length <= 60 &&
  Object.entries(value as object).every(([key, one]) => id(Number(key)) && typeof one === 'string' && one.length <= 2000)

/** What each call may carry. A call with anything else is refused. */
export const CHECKS: Record<Method, Check[]> = {
  state: [], day: [isDay], block: [id, isDay], range: [isDay, isDay], repeats: [], icon: [text(300)],
  record: [oneOf('start', 'stop', 'hour')], rename: [id, isDay, text(120)],
  recategorize: [id, isDay, isCategory], mergeUp: [id, isDay], split: [id],
  saveSettings: [isObject], welcomeDone: [],
  openPermission: [oneOf('titles', 'browser', 'pictures')], askBrowser: [text(200)], modelLoad: [], modelCancel: [], modelRemove: [], writeWords: [id], deleteLastHour: [],
  deleteEverything: [], exportSop: [text(1000)],
  taskStart: [(value) => typeof value === 'string' && value.length <= 120], taskPause: [isTrueFalse], taskNote: [text(500)], taskStop: [],
  replayStart: [id, isTexts], replayDo: [], replayDid: [], replayStop: [], replayLog: [id],
  recordings: [], seen: [isDay], lookNow: [], recording: [id], picture: [id, id], removeStep: [id, id], removePictures: [id, (value) => value === null || id(value)],
  coverPicture: [id, id, isArea], setVaries: [id, id, isTrueFalse], removeOptions: [id, id], writeSop: [id], saveSop: [id, isObject], removeRecording: [id],
  saveRecording: [id, oneOf('markdown', 'pdf')],
}

export const isValid = (method: Method, values: unknown[]): boolean =>
  values.length === CHECKS[method].length && CHECKS[method].every((check, i) => check(values[i]))

export function serve(api: Api, isOurs: (event: IpcMainInvokeEvent) => boolean): void {
  for (const method of Object.keys(CHECKS) as Method[]) {
    ipcMain.handle(`binom:${method}`, (event, ...values: unknown[]) => {
      if (!isOurs(event) || !isValid(method, values)) throw new Error(`Refused: ${method}`)
      return (api[method] as (...all: unknown[]) => unknown)(...values)
    })
  }
}
