export const CATEGORIES = [
  'Development', 'Ads and shops', 'Communication', 'Research', 'Meetings', 'Writing', 'Design',
  'Admin', 'Other',
] as const
export type Category = (typeof CATEGORIES)[number]
export const isCategory = (value: unknown): value is Category =>
  CATEGORIES.includes(value as Category)

/** What the system says about the window in front, before any privacy rule. Never stored. */
export interface RawWindow {
  app: string
  appId: string
  path: string
  title: string | null
  url: string | null
  browser: boolean
  /** null: the browser cannot tell, or the permission is missing */
  privateWindow: boolean | null
}

/** What may be stored. */
export interface Sample {
  app: string
  appId: string
  title: string | null
  address: string | null
  site: string | null
  hidden: boolean
}

export interface Session extends Sample {
  id: number
  start: number
  end: number
  /** minutes east of UTC when it was recorded */
  offset: number
  /** the local day when it was recorded, YYYY-MM-DD */
  day: string
}

export type NameSource = 'you' | 'remembered' | 'ai' | 'rule'

export interface Place {
  label: string
  app: string
  appId: string
  site: string | null
  ms: number
}

export interface TaskBlock {
  /** id of its first session */
  id: number
  sessions: Session[]
  start: number
  end: number
  offset: number
  day: string
  active: number
  name: string
  nameFrom: NameSource
  category: Category
  categoryFrom: NameSource
  anchor: string
  words: string[]
  places: Place[]
  mixed: boolean
}

export interface Lesson {
  anchor: string
  words: string[]
  name: string | null
  category: Category | null
}

export interface Edits {
  /** by session id: a block that contains the session gets it */
  names: Map<number, string>
  categories: Map<number, Category>
  aiNames: Map<number, { name: string; category: Category }>
  /** a block starts before this session */
  cuts: Set<number>
  /** no block starts before this session */
  joins: Set<number>
  /** newest first */
  lessons: Lesson[]
}

export const noEdits = (): Edits => ({
  names: new Map(), categories: new Map(), aiNames: new Map(), cuts: new Set(), joins: new Set(),
  lessons: [],
})
