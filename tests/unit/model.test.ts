import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { ModelFiles, type ModelFile } from '../../src/main/model'

const content = Buffer.from('a small stand-in for a large file '.repeat(2000))
let folder: string
let server: Server
let files: ModelFile[]
let ranges: (string | undefined)[]
let cutAt: number | null
let isStuck = false
beforeEach(async () => {
  folder = join(mkdtempSync(join(tmpdir(), 'binom-')), 'model')
  ;[ranges, cutAt, isStuck] = [[], null, false]
  server = createServer(({ headers: { range } }, response) => {
    ranges.push(range)
    const from = Number(/bytes=(\d+)-/.exec(range ?? '')?.[1] ?? 0)
    response.writeHead(range ? 206 : 200, { 'content-length': content.length - from })
    if (cutAt !== null) { response.write(content.subarray(from, cutAt)); if (!isStuck) setTimeout(() => response.destroy(), 30) } else response.end(content.subarray(from))
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  files = ['one', 'two'].map((name) => ({ name, size: content.length, sha256: createHash('sha256').update(content).digest('hex'), url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/${name}` }))
})
afterEach(() => { server.closeAllConnections(); server.close(); rmSync(folder, { recursive: true, force: true }) })
const model = (): ModelFiles => new ModelFiles(folder, files, () => undefined)

it('loads all files and then is ready, also after a restart', async () => {
  const one = model()
  expect(one.state()).toMatchObject({ at: 'none', done: 0, size: 2 * content.length })
  await one.load()
  expect(one.state()).toMatchObject({ at: 'ready', error: null, done: 2 * content.length })
  expect(readFileSync(one.path(1)).equals(content)).toBe(true)
  expect(model().isReady).toBe(true)
})
it('goes on where a cut connection ended', async () => {
  cutAt = 5000
  const one = model()
  await one.load()
  expect(one.state()).toMatchObject({ at: 'none', done: 5000, error: expect.stringContaining('goes on where it was') as unknown })
  cutAt = null
  await one.load()
  expect(ranges).toEqual([undefined, 'bytes=5000-', undefined])
  expect(one.isReady).toBe(true)
})
it('deletes a file with the wrong checksum and never uses it', async () => {
  files[0]!.sha256 = '0'.repeat(64)
  const one = model()
  await one.load()
  expect(one.isReady).toBe(false)
  expect(one.state().error).toContain('not the right one')
  expect(existsSync(join(folder, 'one'))).toBe(false)
  expect(existsSync(join(folder, 'one.part'))).toBe(false)
})
it('stops without an error when the user cancels, and removes everything on demand', async () => {
  ;[cutAt, isStuck] = [5000, true]
  const one = model()
  const loading = one.load()
  await new Promise((resolve) => { setTimeout(resolve, 100) })
  expect(one.state()).toMatchObject({ at: 'loading' })
  one.cancel()
  await loading
  expect(one.state()).toMatchObject({ at: 'none', error: null, done: 5000 })
  one.remove()
  expect(existsSync(folder)).toBe(false)
})
it('does not take a half file for a whole one', () => {
  const one = model()
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'one'), content.subarray(0, 10))
  expect(one.isReady).toBe(false)
})
