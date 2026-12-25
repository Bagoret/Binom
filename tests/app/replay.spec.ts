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
const small = async (hash: string): Promise<Page> => {
  await expect.poll(() => app.windows().some((one) => one.url().endsWith(hash))).toBe(true)
  return app.windows().find((one) => one.url().endsWith(hash))!
}

test('Binom repeats an approved SOP, asks before each step and leaves saving to the user', async () => {
  await page.getByRole('button', { name: 'Record a task' }).click()
  await page.keyboard.press('Enter')
  const bar = await small('#bar')
  await expect(bar.getByText('6 steps')).toBeVisible({ timeout: 10_000 })
  await bar.getByRole('button', { name: /^Stop/ }).click()
  await page.getByRole('button', { name: 'Write the SOP' }).click()
  await expect(page.getByRole('button', { name: 'Approve' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Let Binom do it' })).toHaveCount(0) // not before a person approved it
  await page.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('button', { name: 'Keep them' }).click()

  await page.getByRole('button', { name: 'Let Binom do it' }).click()
  await expect(page.getByText('It can do 2 of 6 steps.')).toBeVisible()
  await page.getByLabel('Customer name').fill('Jörg Größe')
  await expect(page.getByText('It can do 3 of 6 steps.')).toBeVisible()
  await page.screenshot({ path: 'test-results/replay-start.png', scale: 'css' })
  await page.getByRole('button', { name: 'Start', exact: true }).click()

  const panel = await small('#replay')
  await expect(panel.getByText('Step 1 of 6')).toBeVisible()
  await expect(panel.getByText('In shop.example, click "New order".')).toBeVisible()
  await panel.screenshot({ path: 'test-results/replay-ask.png', scale: 'css' })
  await panel.getByRole('button', { name: 'Do it', exact: true }).click()
  await expect(panel.getByText('Step 2 of 6')).toBeVisible()
  await panel.getByRole('button', { name: 'Do it', exact: true }).click()
  await expect(panel.getByText('Step 3 of 6')).toBeVisible() // a list, so the user chooses
  await expect(panel.getByRole('button', { name: 'Do it', exact: true })).toHaveCount(0)
  await panel.getByRole('button', { name: 'I did it' }).click()
  await panel.getByRole('button', { name: 'Do it', exact: true }).click()
  await expect(panel.getByText('Step 5 of 6')).toBeVisible()
  await expect(panel.getByText(/so it is yours to do/)).toBeVisible() // Save order
  await expect(panel.getByRole('button', { name: 'Do it', exact: true })).toHaveCount(0)
  await panel.emulateMedia({ colorScheme: 'dark' })
  await panel.screenshot({ path: 'test-results/replay-yours.png', scale: 'css' })
  await panel.getByRole('button', { name: /^Stop/ }).click()
  await expect(panel.getByText('Stopped by you.')).toBeVisible()
  await panel.getByRole('button', { name: 'Close' }).click()

  await page.getByText(/Last time with Binom/).click()
  await expect(page.locator('.last-run li')).toHaveCount(5)
  await expect(page.locator('.last-run')).not.toContainText('Jörg') // the text itself is not kept
  await page.screenshot({ path: 'test-results/replay-log.png', scale: 'css' })
})
