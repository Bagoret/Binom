// Runs the made-up menus of tests/menus through the real reading code and the real step log.
//   MENUS=all        also the ones that are kept back while the capture is being tuned
//   MENUS=<name>;…   some of them, with their facts
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test, type FrameLocator, type Page } from '@playwright/test'
import type { ClickFacts, Compared } from '../../src/core/menu'
import { addEvent, type Step, type TaskEvent } from '../../src/core/steps'
import type { StoredRecording } from '../../src/main/recordings'
import { StepLog, type StepLogDeps } from '../../src/main/step-log'
import { CASES } from '../menus/set'
import { score, type Score, type Truth } from '../menus/score'

type Do = string | [number, number] | { hover?: string; wait?: number; type?: string; key?: string }
interface Case { id: string; last?: boolean; native?: boolean; frame?: boolean; twin?: boolean; never?: string; does: Do[]; truth: Truth[]; label?: string }
type Pressed = ClickFacts & { element: TaskEvent['element'] }

test.skip(process.platform !== 'darwin', 'The helper is for macOS')
const which = process.env.MENUS

test('names what was chosen in menus of all kinds', async () => {
  test.setTimeout(240_000)
  const folder = mkdtempSync(join(tmpdir(), 'binom-menus-'))
  const app = await _electron.launch({ args: ['tests/app/page/app.cjs'], env: { ...process.env, PAGE: '../../menus/page.html' } as Record<string, string> })
  const page = await app.firstWindow()
  await page.waitForLoadState()
  const call = <T>(name: string, ...given: (string | number)[]): Promise<T> =>
    app.evaluate((_, [one, all]) => (globalThis as unknown as Record<string, (...given: (string | number)[]) => unknown>)[one as string]!(...all as (string | number)[]) as T, [name, given] as const)
  await call('look', -1, 0)
  await page.waitForTimeout(1200)
  const place = (): Promise<{ x: number; y: number; width: number; height: number }> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentBounds())
  let bounds = await place()
  let count = 0
  const picture = async (): Promise<string> => {
    const path = join(folder, `${++count}.png`)
    writeFileSync(path, Buffer.from(await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64')), 'base64'))
    return path
  }

  const run = async (one: Case): Promise<{ old: Step[]; now: Step[]; told: unknown[] }> => {
    await page.mouse.move(5, 5)
    await page.reload()
    let part: Page | FrameLocator = page
    if (one.frame) {
      await page.evaluate(() => { const frame = document.createElement('iframe'); frame.src = 'page.html?frame'; frame.style.cssText = 'width:640px;height:420px;border:1px solid #8a94a0'; document.querySelector('main')!.append(frame) })
      part = page.frameLocator('iframe')
      await part.locator('h1').waitFor()
      await page.frames()[1]!.evaluate((given) => { (window as unknown as { build(given: unknown): void }).build(given) }, one)
    } else {
      if (one.twin) await page.evaluate((given) => { (window as unknown as { build(given: unknown): void }).build(given); document.querySelector('#open')!.removeAttribute('id') }, { ...one, label: 'First range', value: 'Last 30 days' })
      await page.evaluate((given) => { (window as unknown as { build(given: unknown): void }).build(given) }, one)
    }
    await page.waitForTimeout(450)
    // The app tells what is on a new page only a moment later.
    const opener = (await part.locator('#open').boundingBox())!
    for (let i = 0; i < 20 && (await call<{ element: { role: string } | null }>('look', bounds.x + opener.x + 20, bounds.y + opener.y + 15)).element?.role === 'AXScrollArea'; i++) await page.waitForTimeout(100)
    const told: unknown[] = []
    const kept: Pick<StoredRecording, 'steps'> = { steps: [] }
    const log = new StepLog(1, {
      now: () => count, exclusions: () => ({ excludedApps: [], excludedSites: [] }), mayTakePictures: () => false,
      recordings: { change: (_: number, how: (one: typeof kept) => void) => { how(kept); return true }, folder: () => folder },
      watcher: {
        compare: async (open: number, pick: number) => {
          await page.waitForTimeout(300)
          const result = await call<Compared>('compare', open, pick, await picture())
          told.push({ open, pick, ...result })
          return result
        },
      },
    } as unknown as StepLogDeps)
    let old: Step[] = []
    let number = 0
    const tell = async (event: Partial<TaskEvent>, x: number, y: number): Promise<void> => {
      number++
      const moved = await place()
      if (JSON.stringify(moved) !== JSON.stringify(bounds)) { console.log(`The test window was moved during "${one.id}"`); bounds = moved }
      const { element, ...facts } = await call<Pressed>('press', number, bounds.x + x, bounds.y + y, await picture(), `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`)
      const whole: TaskEvent = {
        what: 'click', at: number, element, facts, secureFocus: false, button: 'left', count: 1, ...event,
        window: { app: 'Google Chrome', appId: 'com.google.Chrome', path: '', title: 'Campaign overview', url: 'https://shop.example/campaigns', browser: true, privateWindow: false },
      }
      told.push({ number, ...event, element, facts })
      old = addEvent(old, whole, { excludedApps: [], excludedSites: [] }).steps
      log.take(whole, number)
    }
    const boxOf = async (name: string): Promise<{ x: number; y: number }> => {
      if (name === 'away') return { x: 860, y: 700 }
      const box = (await part.locator(name === 'open' ? '#open' : `[data-option="${name}"]`).boundingBox())!
      return { x: box.x + Math.min(box.width / 2, 60), y: box.y + box.height / 2 }
    }
    for (const what of one.does) {
      if (typeof what === 'object' && !Array.isArray(what)) {
        const at = await boxOf('open')
        if (what.wait) await page.waitForTimeout(what.wait)
        if (what.hover) { await page.mouse.move(at.x, at.y); await page.waitForTimeout(200) }
        if (what.type) { await tell({ what: 'typing' }, at.x, at.y); await page.keyboard.type(what.type) }
        if (what.key) {
          if (what.key === 'Enter') await tell({ what: 'key', key: 'Enter' }, at.x, at.y)
          await page.keyboard.press(what.key)
        }
        await page.waitForTimeout(150)
        continue
      }
      let at = Array.isArray(what) ? { x: 0, y: 0 } : await boxOf(what)
      if (Array.isArray(what)) { const box = (await part.locator('#open').boundingBox())!; at = { x: box.x + what[0], y: box.y + what[1] } }
      await page.mouse.move(at.x, at.y)
      await page.waitForTimeout(80)
      await tell({}, at.x, at.y)
      await page.mouse.click(at.x, at.y)
      await log.settle()
    }
    await log.settle()
    return { old, now: log.steps, told }
  }

  const rows: { id: string; old: Score; now: Score }[] = []
  for (const one of CASES as unknown as Case[]) {
    if (one.native || (which && which !== 'all' ? !which.split(';').includes(one.id) : one.last && which !== 'all')) continue
    const { old, now, told } = await run(one)
    if (which && which !== 'all') console.log(JSON.stringify(told, null, 1))
    if (one.never) expect(JSON.stringify([now, told])).not.toMatch(new RegExp(`\\b${one.never}\\b`, 'i'))
    if (process.env.MENUS_FACTS) writeFileSync(join(process.env.MENUS_FACTS, `${one.id.replace(/\W+/g, '-')}.json`), JSON.stringify({ told, now }, null, 1))
    rows.push({ id: `${one.last ? '* ' : ''}${one.id}`, old: score(one.truth, old), now: score(one.truth, now) })
  }
  const sum = (part: 'old' | 'now', of: (one: Score) => boolean | number): number => rows.reduce((all, row) => all + Number(of(row[part])), 0)
  const mark = (one: Score): string => [one.control, one.from, one.to].map((good) => (good ? 'ok' : 'NO')).join(' ')
  for (const { id, old, now } of rows) console.log(`${id.padEnd(40)} ${mark(old)} | ${mark(now)} | ${now.false.length ? `FALSE ${now.false.join(', ')} ` : ''}${now.doubted.length ? `doubted ${now.doubted.join(', ')} ` : ''}${now.extra ? `extra ${now.extra} ` : ''}${now.text}`)
  for (const part of ['old', 'now'] as const) {
    console.log(`${part}: of ${rows.length}, control ${sum(part, (one) => one.control)}, old value ${sum(part, (one) => one.from)}, option ${sum(part, (one) => one.to)}, false names ${sum(part, (one) => one.false.length)}, wrong but marked ${sum(part, (one) => one.doubted.length)}, missing ${sum(part, (one) => one.missing)}, extra steps ${sum(part, (one) => one.extra)}`)
  }
  await app.evaluate(({ app: own }) => own.exit(0))
  rmSync(folder, { recursive: true })
  expect(sum('now', (one) => one.false.length)).toBe(0)
})
