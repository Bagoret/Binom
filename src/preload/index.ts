import { contextBridge, ipcRenderer } from 'electron'
import type { Api, Method } from '../core/api'

const METHODS: Method[] = [
  'state', 'day', 'block', 'range', 'repeats', 'icon', 'record', 'rename', 'recategorize', 'mergeUp',
  'split', 'saveSettings', 'welcomeDone', 'openPermission', 'askBrowser', 'aiStatus', 'deleteLastHour',
  'deleteEverything', 'exportSop',
]
const api = Object.fromEntries(METHODS.map((method) =>
  [method, (...values: unknown[]) => ipcRenderer.invoke(`worktrace:${method}`, ...values)])) as unknown as Api

contextBridge.exposeInMainWorld('worktrace', {
  ...api,
  onChange(listener: () => void): () => void {
    const call = (): void => listener()
    ipcRenderer.on('worktrace:changed', call)
    return () => ipcRenderer.off('worktrace:changed', call)
  },
})
