import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

const packaged = process.env.WORKTRACE_APP
let app: ElectronApplication
let page: Page
async function open(env: Record<string, string>): Promise<void> {
  const all = { ...process.env, ...env } as Record<string, string>
  app = await _electron.launch(packaged ? { executablePath: packaged, env: all } : { args: ['.'], env: all })
  page = await app.firstWindow()
}
test.afterEach(() => app.evaluate(({ app: own }) => own.exit(0)))

/** Keeps the menu of the menu bar icon, which no test tool can reach. */
const watchMenu = (): Promise<void> => app.evaluate(({ Menu }) => {
  const build = Menu.buildFromTemplate.bind(Menu)
  Menu.buildFromTemplate = (template) => {
    const menu = build(template)
    Object.assign(globalThis, { trayMenu: menu })
    return menu
  }
})
const menuItems = (): Promise<string[]> => app.evaluate(() =>
  (globalThis as unknown as { trayMenu: Electron.Menu }).trayMenu.items.filter(({ type }) => type !== 'separator').map(({ label }) => label))
const choose = (label: string): Promise<void> => app.evaluate((_, name) =>
  (globalThis as unknown as { trayMenu: Electron.Menu }).trayMenu.items.find((item) => item.label === name)!.click(), label)

test('first start goes through without any permission', async () => {
  await open({ WORKTRACE_DATA: mkdtempSync(join(tmpdir(), 'worktrace-test-')) })
  await expect(page.getByText('Never recorded')).toBeVisible()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: /Go on without it|Continue/ }).click()
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.getByText('Recording', { exact: true }).or(page.getByText('Waiting for you')).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
})

test('Today names each missing permission and its button works', async () => {
  await open({ WORKTRACE_EXAMPLE: '1', WORKTRACE_FIRST_START: '1' })
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Go on without it' }).click()
  await page.getByRole('button', { name: 'Start recording' }).click()
  const hints = page.getByRole('list', { name: 'Not visible yet' })
  // The missing titles must not hide the browser: that was the fault of 25 December.
  await expect(hints.getByText('Window titles and websites: not visible yet')).toBeVisible()
  await expect(hints.getByText('Google Chrome: website not visible yet')).toBeVisible()
  await page.screenshot({ path: 'test-results/hints.png' })
  await hints.getByRole('button', { name: 'Allow Google Chrome' }).click()
  await expect(hints.getByText('Google Chrome: website not visible yet')).toHaveCount(0)
  await expect(page.getByText('Google Chrome, docs.google.com')).toBeVisible({ timeout: 10_000 })
  await hints.getByRole('button', { name: 'Open the setting' }).click()
  await expect(hints.getByText('Already on, but this line stays?')).toBeVisible()
  await page.screenshot({ path: 'test-results/hints-open.png' })
})

test('the menu bar icon starts, pauses and says so', async () => {
  await open({ WORKTRACE_EXAMPLE: '1' })
  await watchMenu()
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect.poll(menuItems).toEqual(['Recording', 'Record a task', 'Pause', 'Pause for 1 hour', 'Open Worktrace', 'Quit'])
  // The task that goes on gets its name after a few seconds.
  await expect(page.locator('.now')).toHaveText('Spring offer landing page', { timeout: 10_000 })
  await choose('Pause for 1 hour')
  await expect(page.locator('.now')).toHaveText('Paused until 17:20')
  expect((await menuItems())[0]).toBe('Paused until 17:20')
  await choose('Start recording')
  await expect(page.getByText('Recording now')).toBeVisible()
  await choose('Pause')
  await expect(page.locator('.now')).toHaveText('Not recording')
})

test('closing the window keeps recording and says so once', async () => {
  await open({ WORKTRACE_EXAMPLE: '1' })
  await app.evaluate(({ dialog }) => {
    const said: string[] = []
    Object.assign(globalThis, { said })
    dialog.showMessageBox = ((options: Electron.MessageBoxOptions) => {
      said.push(options.message)
      return Promise.resolve({ response: 0, checkboxChecked: false })
    }) as typeof dialog.showMessageBox
  })
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.getByText('Recording now')).toBeVisible()
  const result = await app.evaluate(async ({ app: own, BrowserWindow }) => {
    const [window] = BrowserWindow.getAllWindows()
    const seen: boolean[] = []
    for (let i = 0; i < 2; i++) {
      window!.close()
      seen.push(window!.isVisible())
      own.emit('activate')
      seen.push(window!.isVisible())
    }
    return { seen, said: (globalThis as unknown as { said: string[] }).said }
  })
  expect(result).toEqual({ seen: [false, true, false, true], said: ['Worktrace keeps recording'] })
  await expect(page.getByText('Recording now')).toBeVisible()
})

test('saves an SOP draft', async () => {
  await open({ WORKTRACE_EXAMPLE: '1' })
  const file = join(mkdtempSync(join(tmpdir(), 'worktrace-test-')), 'draft.md')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath })) as typeof dialog.showSaveDialog
  }, file)
  await page.getByRole('navigation').getByRole('button', { name: 'Repeated work' }).click()
  await page.getByRole('button', { name: 'Save as SOP draft' }).click()
  await expect(page.getByText('Saved as draft.md')).toBeVisible()
  const text = readFileSync(file, 'utf8')
  expect(text).toContain('# SOP draft: Spring offer landing page')
  expect(text).toContain('Google Docs')
})

test('corrections and deletion work from the window', async () => {
  await open({ WORKTRACE_EXAMPLE: '1' })
  await page.locator('.row').nth(2).click()
  await page.getByLabel('Name', { exact: true }).fill('Landing page text')
  await page.getByRole('button', { name: 'Save' }).click()
  // The same work in the morning learns it too.
  await expect(page.locator('.row', { hasText: 'Landing page text' })).toHaveCount(2)
  const before = await page.locator('.row').count()
  await page.getByRole('button', { name: /^Start a new task at/ }).nth(1).click()
  await expect(page.locator('.row')).toHaveCount(before + 1)
  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click()
  await page.getByLabel('Sites').fill('https://docs.google.com/x')
  await page.getByRole('button', { name: 'Add' }).last().click()
  await expect(page.getByText('docs.google.com')).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: 'Today' }).click()
  await expect(page.locator('.row', { hasText: 'Hidden' }).first()).toBeVisible()
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBox = (() => Promise.resolve({ response: 1, checkboxChecked: false })) as typeof dialog.showMessageBox
  })
  await page.getByRole('navigation').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'Delete everything' }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Today' }).click()
  await expect(page.getByText('Nothing recorded today')).toBeVisible()
})
