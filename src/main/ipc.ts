import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { Api, Method } from '../core/api'
import { isDay } from '../core/time'
import { isCategory } from '../core/types'

type Check = (value: unknown) => boolean
const id: Check = (value) => Number.isSafeInteger(value) && (value as number) > 0
const oneOf = (...all: string[]): Check => (value) => all.includes(value as string)
const text = (limit: number): Check => (value) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= limit

/** What each call may carry. A call with anything else is refused. */
export const CHECKS: Record<Method, Check[]> = {
  state: [], day: [isDay], block: [id, isDay], range: [isDay, isDay], repeats: [], icon: [text(300)],
  record: [oneOf('start', 'stop', 'hour')], rename: [id, isDay, text(120)],
  recategorize: [id, isDay, isCategory], mergeUp: [id, isDay], split: [id],
  saveSettings: [(value) => typeof value === 'object' && value !== null], welcomeDone: [],
  openPermission: [oneOf('titles', 'browser')], askBrowser: [text(200)], aiStatus: [], deleteLastHour: [],
  deleteEverything: [], exportSop: [text(1000)],
}

export const isValid = (method: Method, values: unknown[]): boolean =>
  values.length === CHECKS[method].length && CHECKS[method].every((check, i) => check(values[i]))

export function serve(api: Api, isOurs: (event: IpcMainInvokeEvent) => boolean): void {
  for (const method of Object.keys(CHECKS) as Method[]) {
    ipcMain.handle(`worktrace:${method}`, (event, ...values: unknown[]) => {
      if (!isOurs(event) || !isValid(method, values)) throw new Error(`Refused: ${method}`)
      return (api[method] as (...all: unknown[]) => unknown)(...values)
    })
  }
}
