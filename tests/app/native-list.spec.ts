// A real macOS list, opened by a click inside the test app. That needs no permission.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test } from '@playwright/test'
import type { ClickFacts, Compared } from '../../src/core/menu'
import type { Step, TaskEvent } from '../../src/core/steps'
import type { StoredRecording } from '../../src/main/recordings'
import { StepLog, type StepLogDeps } from '../../src/main/step-log'
import { CASES } from '../menus/set'
import { score, type Truth } from '../menus/score'

type Told = ClickFacts & { element: TaskEvent['element']; popup: boolean }

test.skip(process.platform !== 'darwin', 'The helper is for macOS')
for (const one of (CASES as unknown as { id: string; native?: boolean; does: string[]; truth: Truth[] }[]).filter(({ native }) => native)) {
  test(`${one.id}: names the list, the old and the new value`, async () => {
    const folder = mkdtempSync(join(tmpdir(), 'binom-native-'))
    const app = await _electron.launch({ args: ['tests/app/page/app.cjs'], env: { ...process.env, PAGE: '../../menus/page.html' } as Record<string, string> })
    const page = await app.firstWindow()
    await page.waitForLoadState()
    const call = (name: string, ...given: (string | number)[]): Promise<unknown> =>
      app.evaluate((_, [what, all]) => (globalThis as unknown as Record<string, (...given: (string | number)[]) => unknown>)[what as string]!(...all as (string | number)[]), [name, given] as const)
    await call('look', -1, 0)
    await page.evaluate((given) => { (window as unknown as { build(given: unknown): void }).build(given) }, one)
    await page.waitForTimeout(1500)
    const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentBounds())
    const box = (await page.locator('#open').boundingBox())!
    const path = process.env.NATIVE_PICTURE ?? join(folder, 'open.png')
    await expect.poll(async () => (await call('look', bounds.x + box.x + box.width / 2, bounds.y + box.y + box.height / 2) as { element: { role: string } }).element.role).toBe('AXPopUpButton')
    // macOS closes an open list when another app comes to the front, as other tests do. Then it is opened again.
    let told = ''
    for (let i = 0; i < 4 && (told === '' || told.includes('"error"')); i++) {
      await call('chooseNative', bounds.x + box.x + box.width / 2, bounds.y + box.y + box.height / 2, one.does[1]!, path)
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      await expect.poll(() => call('nativeDone'), { timeout: 8000 }).not.toBe('')
      told = await call('nativeDone') as string
    }
    expect(told).not.toContain('"error"')
    const { open, pick, compared } = JSON.parse(told) as { open: Told; pick: Told; compared: Compared }
    if (process.env.NATIVE_PICTURE) console.log(JSON.stringify({ open, pick, compared }, null, 1))
    expect(await page.locator('#open').inputValue()).toBe(one.does[1]) // it was really chosen
    expect(pick.popup).toBe(true)

    const kept: Pick<StoredRecording, 'steps'> = { steps: [] }
    const log = new StepLog(1, {
      now: () => 1, exclusions: () => ({ excludedApps: [], excludedSites: [] }), mayTakePictures: () => false,
      recordings: { change: (_: number, how: (one: typeof kept) => void) => { how(kept); return true }, folder: () => folder, get: () => kept },
      watcher: { compare: (first: number, second: number) => Promise.resolve(first === second ? null : compared) },
    } as unknown as StepLogDeps)
    const event = ({ element, popup: _, ...facts }: Told): TaskEvent => ({
      what: 'click', at: 1, element, facts, secureFocus: false, button: 'left', count: 1,
      window: { app: 'Google Chrome', appId: 'com.google.Chrome', path: '', title: 'Campaign overview', url: 'https://shop.example/campaigns', browser: true, privateWindow: false },
    })
    log.take(event(open), 1)
    log.take(event(pick), 2)
    await log.settle()
    const steps: Step[] = log.steps
    const result = score(one.truth, steps)
    console.log(`${one.id}: ${result.text}`)
    await app.evaluate(({ app: own }) => own.exit(0))
    rmSync(folder, { recursive: true })
    // Without a permission the page behind the list stays white here, so a label beside it cannot be read. It must not be made up.
    if (one.truth[0]!.control && !open.element?.name) expect(steps[0]!.menu!.control).toBeNull()
    expect(result).toMatchObject({ control: open.element?.name !== null, from: true, to: true, false: [], missing: 0, extra: 0 })
  })
}
