import { _electron, expect, test } from '@playwright/test'

/** The packaged app if WORKTRACE_APP names it, else the last build. */
const packaged = process.env.WORKTRACE_APP
const env = { ...process.env, WORKTRACE_EXAMPLE: '1' } as Record<string, string>

test('each screen opens with example data and nothing goes to the network', async () => {
  const app = await _electron.launch(packaged ? { executablePath: packaged, env } : { args: ['.'], env })
  const page = await app.firstWindow()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.getByText('Recording now')).toBeVisible()
  await page.screenshot({ path: 'test-results/today.png' })
  await page.locator('.row').first().click()
  await expect(page.getByLabel('Name', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/detail.png' })
  for (const name of ['Tasks', 'Apps', 'Repeated work', 'Settings']) {
    await page.getByRole('navigation').getByRole('button', { name }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `test-results/${name.replace(' ', '-')}.png` })
  }
  // Asked from the main process, where the page's own policy does not help.
  const answer = await app.evaluate(({ session }) =>
    session.defaultSession.fetch('https://example.com').then(() => 'open', () => 'blocked'))
  expect(answer).toBe('blocked')
  expect(errors).toEqual([])
  await app.evaluate(({ app: own }) => own.exit(0))
})
