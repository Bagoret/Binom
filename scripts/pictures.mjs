// Takes pictures of each screen with example data, light and dark, at two sizes: node scripts/pictures.mjs FOLDER
import { mkdirSync, readFileSync } from 'node:fs'
import { _electron } from '@playwright/test'

const folder = process.argv[2] ?? 'test-results/pictures'
mkdirSync(folder, { recursive: true })
const SIZES = [['large', 1200, 800], ['small', 820, 560]]
const go = (name) => (page) => page.getByRole('navigation').getByRole('button', { name }).click()
const SCREENS = {
  today: go('Today'),
  detail: async (page) => { await go('Today')(page); await page.locator('.row').nth(2).click() },
  tasks: go('Tasks'),
  apps: async (page) => { await go('Apps')(page); await page.locator('summary').first().click() },
  repeats: go('Repeated work'),
  settings: go('Settings'),
  'settings-end': async (page) => { await go('Settings')(page); await page.locator('.version').scrollIntoViewIfNeeded() },
}
const OFF = {
  off: async () => undefined,
  dialog: async (page) => { await go('Settings')(page); await page.getByRole('button', { name: 'Delete last hour' }).click() },
  empty: async (page) => { await page.keyboard.press('Escape'); await go('Today')(page); for (let i = 0; i < 4; i++) await page.getByLabel('Previous day').click() },
}
const next = (page) => page.locator('.welcome .big-button').click()
const WELCOME = { welcome1: async () => undefined, welcome2: next, welcome3: next }

async function take(screens, extra) {
  const app = await _electron.launch({ args: ['.'], colorScheme: null, env: { ...process.env, WORKTRACE_EXAMPLE: '1', ...extra } })
  const page = await app.firstWindow()
  if (screens === SCREENS) {
    await page.getByRole('button', { name: 'Start recording' }).click()
    await page.getByText('Google Chrome,').waitFor()
  }
  for (const [name, open] of Object.entries(screens)) {
    await open(page)
    for (const [size, width, height] of SIZES) {
      for (const theme of ['light', 'dark']) {
        await app.evaluate(({ BrowserWindow, nativeTheme }, [w, h, source]) => {
          nativeTheme.themeSource = source
          BrowserWindow.getAllWindows()[0].setContentSize(w, h)
        }, [width, height, theme])
        await page.waitForTimeout(250)
        await page.screenshot({ path: `${folder}/${name}-${size}-${theme}.png` })
      }
    }
    if (name === 'detail') await page.keyboard.press('Escape')
  }
  await app.evaluate(({ app: own }) => own.exit(0))
}
await Promise.all([take(SCREENS, {}), take(OFF, {}), take(WELCOME, { WORKTRACE_FIRST_START: '1' })])

if (process.argv[3] === 'sheets') {
  const app = await _electron.launch({ args: ['scripts/blank.cjs'] })
  const page = await app.firstWindow()
  for (const name of [...Object.keys(SCREENS), ...Object.keys(OFF), ...Object.keys(WELCOME)]) {
    const picture = (kind, width) => `<img width="${width}" src="data:image/png;base64,${readFileSync(`${folder}/${name}-${kind}.png`).toString('base64')}">`
    await page.setContent(`<style>body{margin:0}div{display:grid;grid-template-columns:1000px 1000px;width:2000px;gap:8px;background:#777}</style>
      <div>${picture('large-light', 1000)}${picture('large-dark', 1000)}${picture('small-light', 820)}${picture('small-dark', 820)}</div>`)
    await page.locator('div').screenshot({ path: `${folder}/sheet-${name}.png`, scale: 'css' })
  }
  await app.close()
}
