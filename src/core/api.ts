import type { Repeat } from './repeats'
import type { Recording, Sop } from './sop-doc'
import type { Area } from './steps'
import type { Notes, Story } from './story'
import type { AppTotal, CategoryTotal, TaskTotal } from './summary'
import type { Category, NameSource, Place, Session, TaskBlock } from './types'

export type Permission = 'granted' | 'missing' | 'not needed'

export interface BrowserState {
  appId: string
  name: string
  /** may Binom ask the browser itself for its page? */
  access: 'granted' | 'denied' | 'open' | 'not running' | 'unsupported'
  /** did a page of it arrive, by whatever way? null: not tried yet */
  visible: boolean | null
}

/** `seen`: Binom noticed it during normal work, and nobody made an SOP of it yet */
export type RecordingState = 'recording' | 'seen' | 'review' | 'draft' | 'approved'
export interface RecordingRow {
  id: number
  title: string
  started: number
  ended: number
  state: RecordingState
  steps: number
  apps: { app: string; appId: string }[]
}
/** What Binom found by itself, and how far the local AI is with it. */
export interface Found { auto?: true; looked?: 'waiting' | 'done' | 'failed'; notes?: Notes; story?: Story }
export interface RecordingView extends Recording, Found { id: number; state: RecordingState; sop: Sop | null; /** how often this task was done, with this one */ times: number }
/** a task that Binom noticed */
export interface SeenRow extends RecordingRow { did: string; from: string | null; looked: 'waiting' | 'done' | 'failed'; times: number }
/** the task that is being recorded */
export interface TaskState { id: number; name: string; steps: number; isPaused: boolean; elapsed: number }

/** An SOP that is being repeated. ask: may I? yours: the user has to do this step. */
export interface ReplayState { id: number; title: string; at: number; of: number; text: string; phase: 'ask' | 'doing' | 'yours' | 'done' | 'stopped'; message: string | null; mayTry: boolean }
/** `run`: when that run started. `by`: null if nothing was done */
export interface ReplayLine { id: number; run: number; at: number; step: number; text: string; by: 'binom' | 'user' | null; result: string }

export interface Settings {
  excludedApps: string[]
  excludedSites: string[]
  /** days, 0 is forever */
  keepDays: number
  openAtLogin: boolean
  aiNames: boolean
  /** look at the screen during normal recording */
  understand: boolean
  /** days that pictures of noticed tasks stay */
  keepPictures: number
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
  /** may Binom take pictures of windows, for recorded tasks only? */
  pictures: Permission
  /** null if this system cannot record tasks */
  tasks: { running: TaskState | null; problem: string | null; stopKeys: string } | null
  replay: ReplayState | null
  /** when the last one started, 0 if none did */
  replayed: number
  /** the look at normal work. null if this system cannot do it */
  follow: { isLooking: boolean; steps: number; waiting: number; isWorking: boolean; problem: string | null } | null
  /** null if this computer cannot run the local AI */
  model: (ModelState & { working: number | null; failed: number | null }) | null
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
/** the local AI. `done` and `size` in bytes */
export interface ModelState { name: string; at: 'none' | 'loading' | 'checking' | 'ready'; done: number; size: number; error: string | null }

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
  openPermission(which: 'titles' | 'browser' | 'pictures'): Promise<void>
  askBrowser(appId: string): Promise<void>
  /** loads the files of the local AI, or stops that */
  modelLoad(): Promise<void>
  modelCancel(): Promise<void>
  modelRemove(): Promise<void>
  /** lets the local AI word an SOP */
  writeWords(id: number): Promise<void>
  deleteLastHour(): Promise<void>
  deleteEverything(): Promise<boolean>
  exportSop(id: string): Promise<string | null>
  taskStart(name: string): Promise<void>
  taskPause(isPaused: boolean): Promise<void>
  taskNote(text: string): Promise<void>
  taskStop(): Promise<void>
  /** repeats an approved SOP. `values`: the texts for its fields, by step */
  replayStart(id: number, values: Record<number, string>): Promise<void>
  replayDo(): Promise<void>
  replayDid(): Promise<void>
  replayStop(): Promise<void>
  /** the last run */
  replayLog(id: number): Promise<ReplayLine[]>
  recordings(): Promise<RecordingRow[]>
  /** the tasks that Binom noticed on a day */
  seen(day: string): Promise<SeenRow[]>
  lookNow(): Promise<void>
  recording(id: number): Promise<RecordingView | null>
  /** as a data address */
  picture(id: number, step: number): Promise<string | null>
  removeStep(id: number, step: number): Promise<void>
  /** null: all of them */
  removePictures(id: number, step: number | null): Promise<void>
  coverPicture(id: number, step: number, area: Area): Promise<void>
  /** the options of a menu that were not chosen */
  removeOptions(id: number, step: number): Promise<void>
  setVaries(id: number, step: number, varies: boolean): Promise<void>
  writeSop(id: number): Promise<void>
  saveSop(id: number, sop: Sop): Promise<void>
  removeRecording(id: number): Promise<void>
  /** the name of the file or folder, or null if the user cancelled */
  saveRecording(id: number, kind: 'markdown' | 'pdf'): Promise<string | null>
}
export type Method = keyof Api
export type { Category, NameSource, Repeat, Session }
