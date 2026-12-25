import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { aiProcess, LlamaAi } from '../../src/main/local-ai'

// A stand-in for llama-server that answers what it was asked, only with the right key.
const SERVER = `const { createServer } = require('node:http'); const { writeFileSync } = require('node:fs')
writeFileSync(__dirname + '/pid', String(process.pid))
createServer((request, response) => { let body = ''; request.on('data', (part) => { body += part }); request.on('end', () => {
  if (request.url === '/health') return response.end('{}')
  if (request.headers.authorization !== 'Bearer ' + process.env.LLAMA_API_KEY) { response.statusCode = 401; return response.end() }
  response.end(JSON.stringify({ choices: [{ message: { content: JSON.parse(body).messages[1].content } }] })) }) }).listen(Number(process.argv[process.argv.indexOf('--port') + 1]), '127.0.0.1')`
let folder: string
let program: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'binom-'))
  program = join(folder, 'server')
  writeFileSync(join(folder, 'server.cjs'), SERVER)
  writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${folder}/server.cjs" "$@"\n`)
  chmodSync(program, 0o700)
})
afterEach(() => { rmSync(folder, { recursive: true }) })
const lives = (): boolean => {
  try { process.kill(Number(readFileSync(join(folder, 'pid'), 'utf8')), 0); return true } catch { return false }
}
const until = async (check: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => { setTimeout(resolve, 50) })
  expect(check()).toBe(true)
}
const files = { isReady: true, path: String }

it.skipIf(process.platform === 'win32')('starts for a question, answers one at a time, and ends when told', async () => {
  const ai = new LlamaAi('Small', program, files)
  expect(await Promise.all(['one', 'two'].map((user) => ai.ask({ system: '', user, limit: 10 })))).toEqual(['one', 'two'])
  expect(lives()).toBe(true)
  ai.stop()
  await until(() => !lives())
  expect(await ai.ask({ system: '', user: 'again', limit: 10 })).toBe('again')
  ai.close()
  await until(() => !lives())
  await expect(ai.ask({ system: '', user: 'late', limit: 10 })).rejects.toThrow()
})
it.skipIf(process.platform === 'win32')('does not stay behind when Binom is killed', async () => {
  // Another process starts it and is then killed hard.
  const [command, args] = aiProcess(program, ['--port', '0'])
  const parent = spawn(process.execPath, ['-e', `require('node:child_process').spawn(${JSON.stringify(command)}, ${JSON.stringify(args)}, { stdio: ['pipe', 'ignore', 'ignore'] }); setInterval(() => {}, 1000)`])
  await until(lives)
  parent.kill('SIGKILL')
  await until(() => !lives())
  expect(execFileSync('ps', ['-Ao', 'command'], { encoding: 'utf8' })).not.toContain(`${folder}/server.cjs`)
})
it.skipIf(process.platform === 'win32')('says so soon when the program cannot run', async () => {
  writeFileSync(program, '#!/bin/sh\nexit 1\n')
  await expect(new LlamaAi('Small', program, files).ask({ system: '', user: 'x', limit: 1 })).rejects.toThrow('did not start')
})
