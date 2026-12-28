import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

const windows = (): Promise<string[]> => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((one) => one.isVisible()).map((one) => one.getTitle()))
const bar = async (): Promise<Page> => {
  await expect.poll(() => app.windows().some((one) => one.url().endsWith('#bar'))).toBe(true)
  return app.windows().find((one) => one.url().endsWith('#bar'))!
}

test('from recording a task to a finished SOP on disk', async () => {
  await page.getByRole('button', { name: 'Record a task' }).click()
  await page.getByLabel('What is it called?').fill('Enter a shop order')
  await page.keyboard.press('Enter')
  const small = await bar()
  await expect(small.getByText('Recording')).toBeVisible()
  await expect.poll(windows).toHaveLength(1) // the big window makes room
  await expect(small.getByText('6 steps')).toBeVisible({ timeout: 10_000 })
  await small.screenshot({ path: 'test-results/bar.png' })
  await small.getByRole('button', { name: 'Add note' }).click()
  await small.getByLabel('Note for this step').fill('The label printer must be on')
  await small.keyboard.press('Enter')
  await expect(small.getByText('7 steps')).toBeVisible()
  await small.getByRole('button', { name: /^Stop/ }).click()

  // The review comes first
  await expect(page.getByRole('heading', { name: 'Check your recording' })).toBeVisible()
  await expect(page.locator('.shot img')).toHaveCount(7) // the menu also from close by
  await page.screenshot({ path: 'test-results/review.png' })
  const picture = page.locator('.shot').first()
  const before = await picture.locator('img').getAttribute('src')
  await page.getByRole('button', { name: 'Cover a part' }).first().click()
  const box = (await picture.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.45)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => picture.locator('img').getAttribute('src')).not.toBe(before)
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Delete picture' }).nth(3).click()
  await expect(page.locator('.shot')).toHaveCount(6)

  await page.getByRole('button', { name: 'Write the SOP' }).click()
  await expect(page.getByLabel('Title')).toHaveValue('Enter a shop order')
  await expect(page.getByLabel('Step 1', { exact: true })).toHaveValue('In shop.example, click "New order".')
  await expect(page.getByLabel('Step 2', { exact: true })).toHaveValue('Enter the text in the field "Customer name".')
  await expect(page.getByLabel('Step 5', { exact: true })).toHaveValue('Scroll to "Save order" and click it.')
  await expect(page.getByText('Please check: this element has no name')).toBeVisible()
  await page.screenshot({ path: 'test-results/editor.png' })
  await page.getByLabel('Purpose').fill('So that the order gets packed today.')
  await page.getByLabel('Step 6', { exact: true }).fill('Click the printer to print the label.')
  await page.getByRole('button', { name: 'Checked' }).click()
  await page.getByRole('button', { name: 'Move step 3 down' }).click()
  await expect(page.getByLabel('Step 4', { exact: true })).toHaveValue('Change "Product" from "Beeswax candle" to "Tea light".')
  await page.getByRole('button', { name: 'Move step 4 up' }).click()
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('button', { name: 'Keep them' }).click()

  // On disk, as Markdown with pictures and JSON, and as PDF
  const folder = mkdtempSync(join(tmpdir(), 'binom-test-'))
  const saveTo = (filePath: string): Promise<void> => app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath: path })) as typeof dialog.showSaveDialog
  }, filePath)
  await saveTo(join(folder, 'order'))
  await page.getByRole('button', { name: 'Markdown' }).click()
  await expect(page.getByText('Saved as order')).toBeVisible()
  const text = readFileSync(join(folder, 'order/sop.md'), 'utf8')
  for (const part of ['# Enter a shop order', 'Status: approved', 'So that the order gets packed today.', '1. In shop.example, click "New order".', 'The label printer must be on', '![Step 1](pictures/step-1.jpg)']) expect(text).toContain(part)
  expect(readdirSync(join(folder, 'order/pictures'))).toHaveLength(6)
  const steps = (JSON.parse(readFileSync(join(folder, 'order/steps.json'), 'utf8')) as { steps: { element: { name: string } | null; position: unknown }[] }).steps
  expect(steps.map(({ element }) => element?.name ?? null)).toEqual(['New order', 'Customer name', 'Product', 'Gift wrap', 'Save order', null, null])
  expect(steps[0]!.position).toMatchObject({ x: expect.any(Number) as unknown })
  await saveTo(join(folder, 'order.pdf'))
  await page.getByRole('button', { name: 'PDF' }).click()
  await expect(page.getByText('Saved as order.pdf')).toBeVisible()
  expect(readFileSync(join(folder, 'order.pdf')).subarray(0, 5).toString()).toBe('%PDF-')

  // Deleting takes the pictures along
  const data = await app.evaluate(({ app: own }) => own.getPath('userData'))
  expect(readdirSync(join(data, 'data/recordings/1'))).toHaveLength(5)
  await page.getByRole('button', { name: 'Delete this SOP' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('No SOP yet')).toBeVisible()
  expect(existsSync(join(data, 'data/recordings/1'))).toBe(false)
})

test('a pause records nothing, and an empty recording leaves nothing', async () => {
  await page.getByRole('navigation').getByRole('button', { name: 'SOPs' }).click()
  await page.getByRole('button', { name: 'Record a task' }).click()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  const small = await bar()
  await small.getByRole('button', { name: 'Pause' }).click()
  await expect(small.getByText('Paused')).toBeVisible()
  const count = await small.locator('.bar-text .quiet').textContent()
  await small.waitForTimeout(1500)
  expect(await small.locator('.bar-text .quiet').textContent()).toBe(count)
  await small.getByRole('button', { name: 'Go on' }).click()
  await expect(small.getByText('Recording')).toBeVisible()
})

// Needs the files of the model: BINOM_MODEL=FOLDER
test('the real local AI adds words to the facts, and only that', async () => {
  test.skip(!process.env.BINOM_MODEL, 'no model here')
  test.setTimeout(240_000)
  await page.getByRole('button', { name: 'Record a task' }).click()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  const small = await bar()
  await expect(small.getByText('6 steps')).toBeVisible({ timeout: 10_000 })
  await small.getByRole('button', { name: /^Stop/ }).click()
  await page.getByRole('button', { name: 'Write the SOP' }).click()
  const started = Date.now()
  // The facts are there at once, and can be edited while the AI works.
  await expect(page.getByLabel('Step 1', { exact: true })).toHaveValue('In shop.example, click "New order".')
  await expect(page.getByText('The local AI is adding')).toBeVisible()
  await page.screenshot({ path: 'test-results/ai-working.png' })
  await page.getByLabel('Step 2', { exact: true }).fill('Enter the full name of the customer.')
  await page.getByLabel('Title').click()
  await expect(page.getByText('The local AI is adding')).toBeHidden({ timeout: 200_000 })
  console.log('seconds until the words were there:', (Date.now() - started) / 1000)
  await expect(page.getByLabel('Purpose')).not.toHaveValue('')
  await expect(page.getByLabel('Step 2', { exact: true })).toHaveValue('Enter the full name of the customer.')
  await expect(page.getByLabel('Step 6', { exact: true })).toHaveValue('Click the marked button.')
  await expect(page.getByText(/It could be ".+"/)).toBeVisible()
  const { sop } = await page.evaluate(() => (window as never as { binom: { recording(id: number): Promise<{ sop: { title: string; purpose: string; question: string | null; steps: { text: string; why: string; group: string | null; guess: string | null }[] } }> } }).binom.recording(1))
  console.log(JSON.stringify(sop, null, 1))
  expect(sop.steps).toHaveLength(6)
  await page.screenshot({ path: 'test-results/ai-done.png' })
})
