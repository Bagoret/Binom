import type { Repeat } from './repeats'
import { clock, duration } from './time'

/** Titles come from other programs. In Markdown they are text and nothing else. */
const plain = (text: string): string =>
  text.replace(/\s+/g, ' ').replace(/([\\`*_{}[\]<>#|!])/g, '\\$1').trim()

export function sopDraft(repeat: Repeat, today: string): string {
  const steps = repeat.steps.map((step, i) => {
    const where = step.site
      ? `${plain(step.label)} in ${plain(step.app)} (${plain(step.site + (step.page ?? ''))})`
      : plain(step.label)
    return `${i + 1}. Open ${where}.\n   - What is done here: _write it down_\n` +
      `   - Seen in ${step.seenIn} of ${repeat.count} occasions.`
  })
  return `# SOP draft: ${plain(repeat.name)}

- Category: ${repeat.category}
- Written by Worktrace on ${today}
- Status: draft, not checked by a person

> This draft holds the apps and pages that were used, and their usual order. It does not hold
> clicks, typed text or decisions, because Worktrace does not record them. Add these by hand before
> anybody, or any program, works from it.

## Why this is worth writing down

It came back on ${repeat.count} occasions and took ${duration(repeat.total)} in total, about ${duration(repeat.average)} each time.

## Before you start

- What starts this work: _write it down_
- What you need: _write it down_

## Steps

${steps.join('\n')}

## How to check the result

- _Write down how you know that it is done and right._

## Seen on

${repeat.occasions.map((one) => `- ${one.day} at ${clock(one.start, one.offset)}, ${duration(one.ms)}`).join('\n')}
`
}

export const sopFileName = (name: string): string =>
  `sop-${name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'draft'}.md`
