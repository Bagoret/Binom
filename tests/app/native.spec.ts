import { execFileSync } from 'node:child_process'
import { _electron, expect, test } from '@playwright/test'
import { addEvent, type Step } from '../../src/core/steps'
import { buildSop, sopMarkdown } from '../../src/core/sop-doc'

interface Seen { element: { role: string; name: string | null; secure: boolean }; url: string; frame: [number, number, number, number] }

test.skip(process.platform !== 'darwin', 'The helper is for macOS')

/** Then no window can be read, not even one's own. */
const isLocked = (): boolean => /"CGSSessionScreenIsLocked" ?= ?Yes/.test(execFileSync('ioreg', ['-n', 'Root', '-d1'], { encoding: 'utf8' }))

test('the helper names each element of a page exactly, up to the SOP, and never reads what stands in a field', async () => {
  test.skip(isLocked(), 'The screen is locked. Unlock it and run this again')
  const app = await _electron.launch({ args: ['tests/app/page/app.cjs'] })
  const page = await app.firstWindow()
  await page.waitForLoadState()
  const look = (x: number, y: number): Promise<Seen> => app.evaluate((_, [a, b]) => (globalThis as unknown as { look(x: number, y: number): Seen }).look(a!, b!), [x, y])
  await look(-1, 0) // opens the page for reading
  const origin = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentBounds())
  const targets = await page.locator('[data-expect]').evaluateAll((all) => all.map((one) => {
    const box = one.getBoundingClientRect()
    return { expect: (one as HTMLElement).dataset.expect!, x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }))
  expect(targets).toHaveLength(14)
  await expect.poll(async () => (await look(origin.x + targets[0]!.x, origin.y + targets[0]!.y)).element.role).toBe('AXLink')

  let steps: Step[] = []
  const found: string[] = []
  for (const { x, y } of targets) {
    const seen = await look(origin.x + x, origin.y + y)
    expect(JSON.stringify(seen)).not.toMatch(/Typed by a person|Private words|Unnamed field text|hunter2/)
    expect(seen.url).toContain('index.html')
    expect(origin.x + x).toBeGreaterThanOrEqual(seen.frame[0])
    expect(origin.x + x).toBeLessThanOrEqual(seen.frame[0] + seen.frame[2])
    found.push([seen.element.role, seen.element.name ?? '', ...(seen.element.secure ? ['secure'] : [])].join('|'))
    steps = addEvent(steps, {
      what: 'click', at: steps.length, element: seen.element, secureFocus: false,
      window: { app: 'Google Chrome', appId: 'com.google.Chrome', path: '', title: 'Made-up order form', url: 'https://shop.example/form', browser: true, privateWindow: false },
    }, { excludedApps: [], excludedSites: [] }).steps
  }
  expect(found).toEqual(targets.map(({ expect: one }) => one))
  const text = sopMarkdown(buildSop({ name: '', started: 0, ended: 1, steps, end: null }), null)
  for (const name of ['the link "See the example list"', '"Save example order"', '"Print example label"', '"Add candle"', 'field "Customer name"', '"Größe wählen"']) expect(text).toContain(name)
  await app.evaluate(({ app: own }) => own.exit(0))
})
