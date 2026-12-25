import { execFileSync } from 'node:child_process'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

test.skip(process.platform !== 'darwin', 'The helper is for macOS')
let app: ElectronApplication
let page: Page
const act = (role: string, name: string, text = ''): Promise<string> =>
  app.evaluate((_, given) => (globalThis as unknown as { act(...all: string[]): string }).act(...given), [role, name, text])
const did = (): Promise<string[]> => page.evaluate(() => (globalThis as unknown as { did: string[] }).did)

test.beforeEach(async () => {
  test.skip(/"CGSSessionScreenIsLocked" ?= ?Yes/.test(execFileSync('ioreg', ['-n', 'Root', '-d1'], { encoding: 'utf8' })), 'The screen is locked')
  app = await _electron.launch({ args: ['tests/app/page/app.cjs'], env: { ...process.env, PAGE: 'act.html' } as Record<string, string> })
  page = await app.firstWindow()
  await page.waitForLoadState()
  await app.evaluate(() => (globalThis as unknown as { look(x: number, y: number): unknown }).look(-1, 0))
  await expect.poll(() => act('AXButton', 'Gibt es nicht')).toBe('none')
  await expect.poll(() => act('AXButton', 'Bearbeiten')).toBe('many') // now the page can be read
})
test.afterEach(() => app?.evaluate(({ app: own }) => own.exit(0)))

test('presses the one right button, also after it moved', async () => {
  expect(await act('AXButton', 'Weiter zur Adresse')).toBe('')
  await expect.poll(did).toEqual(['next'])
  await page.evaluate(() => { document.querySelector<HTMLElement>('#moved')!.style.cssText = 'position:fixed;right:20px;bottom:20px' })
  expect(await act('AXButton', 'Weiter zur Adresse')).toBe('')
  await expect.poll(did).toEqual(['next', 'next'])
  expect(await act('AXCheckBox', 'Geschenk')).toBe('')
  await expect(page.locator('#gift')).toBeChecked()
})
test('does nothing if it is missing, renamed, there twice, greyed out or hidden', async () => {
  expect(await act('AXButton', 'Bearbeiten')).toBe('many')
  expect(await act('AXButton', 'Gesperrt')).toBe('off')
  expect(await act('AXButton', 'Versteckt')).toBe('none')
  expect(await act('AXLink', 'Weiter zur Adresse')).toBe('none')
  await page.evaluate(() => { document.querySelector('#next')!.textContent = 'Weiter zur Zahlung' })
  // The old name can stay for a moment, which is why the helper looks twice, 0.4 s apart.
  await page.waitForTimeout(400)
  expect(await act('AXButton', 'Weiter zur Adresse')).toBe('none')
  expect(await did()).toEqual([])
})
test('writes umlauts so that the page notices, and never into a password field', async () => {
  expect(await act('AXTextField', 'Kundenname', 'Jörg Größe-Äß')).toBe('')
  await expect(page.locator('#name')).toHaveValue('Jörg Größe-Äß')
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { holds(text: string): string }).holds('Jörg Größe-Äß'))).toBe('yes')
  expect(await act('AXTextArea', 'Notiz', 'Zeile eins')).toBe('')
  await expect(page.locator('#note')).toHaveValue('Zeile eins')
  expect(await act('AXTextField', 'Passwort', 'geheim')).toBe('secure')
  await expect(page.locator('#secret')).toHaveValue('')
  expect(await did()).toEqual(expect.arrayContaining(['input name', 'input note']))
})
