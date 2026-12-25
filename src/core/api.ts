import type { Repeat } from './repeats'
import type { AppTotal, CategoryTotal, TaskTotal } from './summary'
import type { Category, NameSource, Place, Session, TaskBlock } from './types'

export type Permission = 'granted' | 'missing' | 'not needed'

export interface BrowserState {
  appId: string
  name: string
  /** may Worktrace ask the browser itself for its page? */
  access: 'granted' | 'denied' | 'open' | 'not running' | 'unsupported'
  /** did a page of it arrive, by whatever way? null: not tried yet */
  visible: boolean | null
}

export interface Settings {
  excludedApps: string[]
  excludedSites: string[]
  /** days, 0 is forever */
  keepDays: number
  openAtLogin: boolean
  aiNames: boolean
}

export interface AppState {
  now: number
  offset: number
  today: string
  platform: string
  version: string
  example: boolean
  status: 'off' | 'on' | 'paused'
  pausedUntil: number | null
  away: 'idle' | 'locked' | 'asleep' | null
  failing: boolean
  current: { app: string; appId: string; title: string | null; site: string | null; hidden: boolean } | null
  currentTask: { id: number; name: string; category: Category } | null
  titles: Permission
  browsers: BrowserState[]
  welcomed: boolean
  settings: Settings
}

export type BlockView = Omit<TaskBlock, 'sessions' | 'words' | 'anchor'> & { places: Place[] }
export interface BlockDetail extends BlockView { sessions: Session[]; canMerge: boolean }

export interface DayView {
  day: string
  firstDay: string | null
  active: number
  blocks: BlockView[]
  categories: CategoryTotal[]
}
export interface RangeView {
  from: string
  to: string
  active: number
  tasks: TaskTotal[]
  categories: CategoryTotal[]
  apps: AppTotal[]
}
export interface RepeatsView { days: number; repeats: Repeat[] }
export type AiStatus = { available: true; model: string } | { available: false; reason: string }

/** All that the window can ask for. Each argument is checked in src/main/ipc.ts. */
export interface Api {
  state(): Promise<AppState>
  day(day: string): Promise<DayView>
  block(id: number, day: string): Promise<BlockDetail | null>
  range(from: string, to: string): Promise<RangeView>
  repeats(): Promise<RepeatsView>
  icon(appId: string): Promise<string | null>
  record(what: 'start' | 'stop' | 'hour'): Promise<void>
  rename(id: number, day: string, name: string): Promise<void>
  recategorize(id: number, day: string, category: Category): Promise<void>
  mergeUp(id: number, day: string): Promise<void>
  split(session: number): Promise<void>
  saveSettings(settings: Settings): Promise<Settings>
  welcomeDone(): Promise<void>
  openPermission(which: 'titles' | 'browser'): Promise<void>
  askBrowser(appId: string): Promise<void>
  aiStatus(): Promise<AiStatus>
  deleteLastHour(): Promise<void>
  deleteEverything(): Promise<boolean>
  exportSop(id: string): Promise<string | null>
}
export type Method = keyof Api
export type { Category, NameSource, Repeat, Session }
