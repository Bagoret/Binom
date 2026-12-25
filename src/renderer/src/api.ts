import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { Api, AppState } from '../../core/api'

declare global {
  interface Window { binom: Api & { onChange(listener: () => void): () => void; onReview(listener: (id: number) => void): () => void } }
}
export const api = window.binom

/** While it records, the lists follow at this pace. The state itself follows at once. */
const PACE = 10_000

export interface Shared {
  state: AppState
  /** goes up when the lists should be read again */
  version: number
  /** does something, reads the lists again, and tells the user if it did not work */
  act(work: () => Promise<unknown>, done?: string): Promise<void>
  say(text: string, bad?: boolean): void
  /** opens the dialog that starts to record a task */
  startTask(name?: string): void
  /** the recorded task that is open under SOPs */
  recording: number | null
  cameFrom: string
  openRecording(id: number | null, from?: 'today'): void
}
export const SharedContext = createContext<Shared | null>(null)
export function useShared(): Shared {
  const shared = useContext(SharedContext)
  if (!shared) throw new Error('No shared state')
  return shared
}

export function useAppState(): { state: AppState | null; version: number; refresh(): Promise<void> } {
  const [state, setState] = useState<AppState | null>(null)
  const [version, setVersion] = useState(0)
  const last = useRef(0)
  const refresh = useCallback(async () => {
    setState(await api.state())
    last.current = Date.now()
    setVersion((one) => one + 1)
  }, [])
  useEffect(() => {
    void api.state().then(setState)
    return api.onChange(() => {
      void api.state().then((next) => {
        setState(next)
        if (Date.now() - last.current < PACE) return
        last.current = Date.now()
        setVersion((one) => one + 1)
      })
    })
  }, [])
  return { state, version, refresh }
}

/** Reads something again when a key changes. The old answer stays until the new one is there. */
export function useQuery<T>(read: () => Promise<T>, key: string): { data: T | null; failed: boolean } {
  const [result, setResult] = useState<{ data: T | null; failed: boolean }>({ data: null, failed: false })
  const reader = useRef(read)
  useEffect(() => { reader.current = read })
  useEffect(() => {
    let isOld = false
    reader.current().then(
      (data) => { if (!isOld) setResult({ data, failed: false }) },
      () => { if (!isOld) setResult(({ data }) => ({ data, failed: true })) })
    return () => { isOld = true }
  }, [key])
  return result
}
