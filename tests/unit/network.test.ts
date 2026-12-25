import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const code = (folder: string): string[] => readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(ts|tsx|html)$/.test(file)).map((file) => join(folder, file))

it('knows no address but its own computer and the source of the model', () => {
  const found = new Set<string>()
  for (const file of code('src')) {
    if (file.includes('example')) continue // made-up pages, never opened from the network
    for (const [, host] of readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\b(?:https?|wss?):\/\/([\w.-]+)/g)) found.add(host!)
  }
  expect([...found].sort()).toEqual(['127.0.0.1', 'huggingface.co'])
})
it('asks the network in two files only', () => {
  expect(code('src').filter((file) => /\bfetch\(|node:https?'|XMLHttpRequest|WebSocket/.test(readFileSync(file, 'utf8'))).map((file) => file.replaceAll('\\', '/')).sort()).toEqual(['src/main/local-ai.ts', 'src/main/model.ts'])
})
