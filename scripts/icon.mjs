// Draws build/icon.png from build/icon.svg. Only needed after a change of the picture.
import { readFileSync } from 'node:fs'
import { _electron } from '@playwright/test'

const app = await _electron.launch({ args: ['scripts/blank.cjs'] })
const page = await app.firstWindow()
await page.setContent(`<style>*{margin:0}svg{display:block;width:1024px;height:1024px}</style>${readFileSync('build/icon.svg', 'utf8')}`)
await page.locator('svg').screenshot({ path: 'build/icon.png', omitBackground: true, scale: 'css' })
await app.close()
