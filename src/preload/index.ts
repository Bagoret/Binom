import { contextBridge, ipcRenderer } from 'electron'
import type { Api, Method } from '../core/api'

const METHODS: Method[] = [
  'state', 'day', 'block', 'range', 'repeats', 'icon', 'record', 'rename', 'recategorize', 'mergeUp',
  'split', 'saveSettings', 'welcomeDone', 'openPermission', 'askBrowser', 'modelLoad', 'modelCancel', 'modelRemove', 'writeWords', 'deleteLastHour',
  'deleteEverything', 'exportSop', 'taskStart', 'taskPause', 'taskNote', 'taskStop', 'replayStart', 'replayDo', 'replayDid', 'replayStop', 'replayLog', 'recordings', 'seen', 'lookNow', 'recording', 'picture',
  'removeStep', 'removePictures', 'coverPicture', 'setVaries', 'removeOptions', 'writeSop', 'saveSop', 'removeRecording', 'saveRecording',
]
const api = Object.fromEntries(METHODS.map((method) =>
  [method, (...values: unknown[]) => ipcRenderer.invoke(`binom:${method}`, ...values)])) as unknown as Api

contextBridge.exposeInMainWorld('binom', {
  ...api,
  onChange(listener: () => void): () => void {
    const call = (): void => listener()
    ipcRenderer.on('binom:changed', call)
    return () => ipcRenderer.off('binom:changed', call)
  },
  /** A recording is done and wants its review. */
  onReview(listener: (id: number) => void): () => void {
    const call = (_event: unknown, id: number): void => listener(id)
    ipcRenderer.on('binom:review', call)
    return () => ipcRenderer.off('binom:review', call)
  },
})
