import { contextBridge, ipcRenderer } from 'electron'
import type { Api, Method } from '../core/api'

const METHODS: Method[] = [
  'state', 'day', 'block', 'range', 'repeats', 'icon', 'record', 'rename', 'recategorize', 'mergeUp',
  'split', 'saveSettings', 'welcomeDone', 'openPermission', 'askBrowser', 'aiStatus', 'deleteLastHour',
  'deleteEverything', 'exportSop', 'taskStart', 'taskPause', 'taskNote', 'taskStop', 'recordings', 'recording', 'picture',
  'removeStep', 'removePictures', 'coverPicture', 'setVaries', 'writeSop', 'saveSop', 'removeRecording', 'saveRecording',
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
  /** A recording is done and wants its review. */
  onReview(listener: (id: number) => void): () => void {
    const call = (_event: unknown, id: number): void => listener(id)
    ipcRenderer.on('worktrace:review', call)
    return () => ipcRenderer.off('worktrace:review', call)
  },
})
