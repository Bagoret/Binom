import { NOTE_PROMPT, NOTE_SCHEMA, keySteps, noteQuestion, readNote, readStory, STORY_PROMPT, STORY_SCHEMA, storyQuestion } from '../core/story'
import type { LocalAi } from './local-ai'
import type { Recordings } from './recordings'

const TRIES = 2

/** Lets the local AI look at finished tasks, one question at a time, so that it can rest between any two of them. */
export class Looker {
  isWorking = false
  /** the user asked for it, so it does not wait for a break */
  isUrgent = false
  private readonly tries = new Map<number, number>()

  constructor(private readonly recordings: Recordings, private readonly ai: LocalAi, private readonly marked: (id: number, step: number) => Buffer | null,
    private readonly mayGoOn: () => Promise<boolean>, private readonly changed: () => void) {}

  now(): void {
    this.isUrgent = true
    this.recordings.lookAgain()
    this.tries.clear()
    void this.run()
  }

  async run(): Promise<void> {
    if (this.isWorking || !this.ai.isReady) return
    this.isWorking = true
    try {
      for (let id = this.recordings.waiting()[0]; id !== undefined; id = this.recordings.waiting()[0]) {
        if (!this.ai.isReady || !(this.isUrgent || await this.mayGoOn())) return
        this.changed()
        await this.look(id).catch(() => this.failed(id))
      }
      this.isUrgent = false
    } finally {
      this.isWorking = false
      this.changed()
    }
  }

  private failed(id: number): void {
    const tries = (this.tries.get(id) ?? 0) + 1
    this.tries.set(id, tries)
    if (tries >= TRIES) this.recordings.change(id, (one) => { one.looked = 'failed' })
  }

  /** One question. What it brings is stored, so nothing is asked twice. */
  private async look(id: number): Promise<void> {
    const one = this.recordings.get(id)!
    const step = keySteps(one.steps).find((each) => !one.notes?.[each.id])
    if (step) {
      const jpeg = this.marked(id, step.id)
      const note = jpeg && readNote(await this.ai.ask({ system: NOTE_PROMPT, user: noteQuestion(step), jpeg, schema: NOTE_SCHEMA, limit: 160 }))
      this.recordings.change(id, (now) => { now.notes = { ...now.notes, [step.id]: note ?? { name: null, shows: null } } })
      return
    }
    const answer = await this.ai.ask({ system: STORY_PROMPT, user: storyQuestion(one, one.notes ?? {}), schema: STORY_SCHEMA, limit: 300 })
    const story = readStory(answer, one, this.ai.name)
    if (!story) throw new Error('no usable answer')
    this.recordings.change(id, (now) => { now.story = story; now.looked = 'done' })
  }
}
