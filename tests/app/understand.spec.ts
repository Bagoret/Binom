import { _electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'

const packaged = process.env.BINOM_APP
let app: ElectronApplication
let page: Page
test.beforeEach(async () => {
  const env = { ...process.env, BINOM_EXAMPLE: '1' } as Record<string, string>
  app = await _electron.launch(packaged ? { executablePath: packaged, env } : { args: ['.'], env })
  page = await app.firstWindow()
})
test.afterEach(() => app.evaluate(({ app: own }) => own.exit(0)))

const turnOn = async (): Promise<void> => {
  const toggle = page.getByRole('switch', { name: /Understand my tasks/ })
  await expect(toggle).not.toBeChecked() // nothing looks at the screen before the user says so
  await expect(page.getByText('Off. Binom only notes which apps and pages you use.')).toBeVisible()
  await toggle.click()
  await expect(page.getByText('The pictures can show data of your clients.')).toBeVisible()
  await page.screenshot({ path: 'test-results/ask.png', scale: 'css' })
  await page.getByRole('button', { name: 'Turn on' }).click()
  await expect(toggle).toBeChecked()
}

test('normal recording becomes tasks, and a task becomes an SOP that knows what changes', async () => {
  await turnOn()
  await expect(page.getByText('On. It starts when you press Start recording.')).toBeVisible()
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.getByText('Recording and looking')).toBeVisible()
  await expect(page.getByText(/in the task at hand/)).toBeVisible()
  const rows = page.locator('.noticed')
  await expect(rows).toHaveCount(2, { timeout: 40_000 }) // the third ends with the recording
  await page.waitForTimeout(6000)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('done 2 times')
  if (!process.env.BINOM_MODEL) await expect(rows.nth(1)).toContainText('Worked in Mail')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.screenshot({ path: `test-results/noticed-${colorScheme}.png`, scale: 'css' })
  }

  await rows.last().click()
  await expect(page.getByText('You did this 2 times.')).toBeVisible()
  await expect(page.locator('.shot img')).toHaveCount(7)
  await page.screenshot({ path: 'test-results/noticed-task.png' })
  await page.getByRole('button', { name: 'Make an SOP' }).click()
  await expect(page.getByLabel('Step 1', { exact: true })).toHaveValue('In shop.example, click "New order".')
  await expect(page.getByText('Not always needed: done in 1 of 2 recordings.')).toHaveCount(1)
  await page.getByRole('button', { name: 'Today' }).last().click()
  await expect(rows.last()).toContainText('has an SOP')
})

// Needs the files of the model: BINOM_MODEL=FOLDER
test('the real local AI describes the tasks', async () => {
  test.skip(!process.env.BINOM_MODEL, 'no model here')
  test.setTimeout(400_000)
  await turnOn()
  await page.getByRole('button', { name: 'Start recording' }).click()
  const rows = page.locator('.noticed')
  await expect(rows).toHaveCount(2, { timeout: 60_000 })
  await page.waitForTimeout(6000)
  const started = Date.now()
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.locator('.noticed .ai')).toHaveCount(3, { timeout: 330_000 })
  console.log('seconds after the end until all were described:', (Date.now() - started) / 1000)
  const seen = await page.evaluate(async () => {
    const { binom } = globalThis as never as { binom: { seen(day: string): Promise<{ id: number }[]>; recording(id: number): Promise<{ story: unknown; notes: unknown }> } }
    return Promise.all((await binom.seen('2026-03-12')).map(async ({ id }) => { const { story, notes } = await binom.recording(id); return { story, notes } }))
  })
  console.log(JSON.stringify(seen, null, 1))
  await page.screenshot({ path: 'test-results/described.png' })
  await expect(page.getByText(/empty/)).toHaveCount(0)
  await rows.last().click()
  await expect(page.locator('.shot img').first()).toBeVisible()
  await page.screenshot({ path: 'test-results/described-task.png', scale: 'css' })
})
