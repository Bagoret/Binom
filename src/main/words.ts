import { applyWords, buildSop, PICTURE_PROMPT, PICTURE_SCHEMA, pictureQuestion, questionFor, WORDS_PROMPT } from '../core/sop-doc'
import type { LocalAi } from './local-ai'
import type { Recordings } from './recordings'

/** Lets the local AI word an SOP. The facts stand, and so does everything the user wrote in the meantime. */
export class WordWriter {
  /** the recording it works on */
  working: number | null = null
  /** the last one that did not work out */
  failed: number | null = null

  constructor(private readonly recordings: Recordings, private readonly ai: LocalAi, private readonly marked: (id: number, step: number) => Buffer | null, private readonly changed: () => void) {}

  async write(id: number): Promise<void> {
    const recording = this.recordings.get(id)
    if (this.working !== null || !this.ai.isReady || !recording?.sop) return
    this.working = id
    this.failed = null
    this.changed()
    try {
      const facts = buildSop(recording)
      const text = await this.ai.ask({ system: WORDS_PROMPT, user: questionFor(recording), limit: 300 + 60 * recording.steps.length })
      let { sop: words } = applyWords(facts, recording, text, this.ai.name)
      if (words === facts) throw new Error('no usable answer')
      for (const step of recording.steps) {
        if (!facts.steps.find((one) => one.id === step.id)?.isUnclear) continue
        const jpeg = this.marked(id, step.id)
        if (!jpeg) continue
        const answer = await this.ai.ask({ system: PICTURE_PROMPT, user: pictureQuestion(step), jpeg, schema: PICTURE_SCHEMA, limit: 200 }).catch(() => '')
        const { question } = words
        try {
          const seen = JSON.parse(answer) as object
          words = { ...applyWords(words, recording, JSON.stringify({ steps: [{ name: (seen as { name?: unknown }).name, id: step.id }] }), this.ai.name).sop, question }
        } catch { /* it stays without a name */ }
      }
      this.recordings.change(id, (one) => {
        if (!one.sop) return
        const byId = new Map(words.steps.map((step) => [step.id, step]))
        one.sop = {
          ...one.sop, wordsFrom: this.ai.name, question: words.question,
          title: one.sop.title === facts.title ? words.title : one.sop.title, purpose: one.sop.purpose || words.purpose,
          steps: one.sop.steps.map((step) => {
            const { why, group, guess } = byId.get(step.id)!
            // A reason for an element that nobody could name would be a guess that looks like a fact.
            return { ...step, why: step.why || (step.isUnclear ? '' : why), group: step.group ?? group, guess: step.isUnclear ? guess : null }
          }),
        }
      })
    } catch {
      this.failed = id
    } finally {
      this.working = null
      this.changed()
    }
  }
}
