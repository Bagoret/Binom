// How much does the look at normal work cost? About half an hour of made-up work in one minute: node scripts/load.mjs APP [MODEL_FOLDER]
import { _electron } from '@playwright/test'
import { execFileSync } from 'node:child_process'
const [executablePath, model] = process.argv.slice(2)
const app = await _electron.launch({ executablePath, env: { ...process.env, BINOM_EXAMPLE: '1', BINOM_EXAMPLE_PACE: '60', ...(model ? { BINOM_MODEL: model } : {}) } })
const page = await app.firstWindow()
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })
const sum = (all) => all.reduce((a, b) => a + b, 0)
const use = async () => { const all = await app.evaluate(({ app: own }) => own.getAppMetrics().map(({ type, cpu, memory }) => ({ type, cpu: cpu.cumulativeCPUUsage ?? 0, mb: memory.workingSetSize / 1024 }))); return { cpu: sum(all.map((one) => one.cpu)), main: all.find((one) => one.type === 'Browser').mb, mb: sum(all.map((one) => one.mb)) } }
const llama = () => execFileSync('ps', ['-Ao', 'pcpu=,rss=,comm=']).toString().split('\n').filter((one) => one.includes('llama-server'))
const count = () => page.evaluate(async () => { const all = await globalThis.binom.seen('2026-03-12'); return { tasks: all.length, steps: all.reduce((n, one) => n + one.steps, 0) } })
await page.getByRole('button', { name: 'Start recording' }).click()
const idle = await use(); await wait(8000); const idleEnd = await use()
console.log(`log only: ${((idleEnd.cpu - idle.cpu) / 8 * 100).toFixed(1)}% of one core, ${idleEnd.mb.toFixed(0)} MB`)
await page.getByRole('switch', { name: /Understand/ }).click(); await page.getByRole('button', { name: 'Turn on' }).click()
let last = await use()
for (let i = 0; i < 4; i++) {
  await wait(10_000)
  const now = await use(); const { tasks, steps } = await count()
  console.log(`${(i + 1) * 10}s: ${tasks} tasks, ${steps} steps, ${((now.cpu - last.cpu) / 10 * 100).toFixed(0)}% of one core, main ${now.main.toFixed(0)} MB, all ${now.mb.toFixed(0)} MB, AI: ${llama().map((one) => one.trim().split(/\s+/).slice(0, 2).join('% ')).join() || 'off'}`)
  last = now
}
console.log(`pictures on disk: ${execFileSync('du', ['-sh', await app.evaluate(({ app: own }) => own.getPath('userData')) + '/data/recordings']).toString().split('\t')[0]}`)
console.log(execFileSync('pmset', ['-g', 'therm']).toString().trim().split('\n').at(-1))
await app.evaluate(({ app: own }) => own.exit(0))
