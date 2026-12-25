// Gets the llama.cpp server (MIT) that ships with the app, once, and only if its checksum is right.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BUILD = 'b13710'
const SHA256 = 'b7230e12bf630c17c6a152aed77c5c9f9e2e154203013c0e54d5c1be7febb55d'
const NAME = `llama-${BUILD}-bin-macos-arm64.tar.gz`
const FILES = ['llama-server', 'LICENSE', ...['server-impl', 'common.1'].map((name) => `libllama-${name}.dylib`), 'libmtmd.1.dylib', 'libllama.1.dylib', 'libggml.1.dylib',
  ...['cpu', 'blas', 'metal', 'rpc', 'base'].map((name) => `libggml-${name}.1.dylib`)]
const target = 'native/bin/llama'
const mark = join(target, 'BUILD')

if (process.platform === 'darwin' && !(existsSync(mark) && readFileSync(mark, 'utf8') === SHA256)) {
  const folder = mkdtempSync(join(tmpdir(), 'binom-llama-'))
  try {
    // LLAMA_ARCHIVE: a file that is there already
    const archive = process.env.LLAMA_ARCHIVE ? readFileSync(process.env.LLAMA_ARCHIVE)
      : Buffer.from(await (await fetch(`https://github.com/ggml-org/llama.cpp/releases/download/${BUILD}/${NAME}`)).arrayBuffer())
    if (createHash('sha256').update(archive).digest('hex') !== SHA256) throw new Error(`${NAME} has the wrong checksum`)
    writeFileSync(join(folder, NAME), archive)
    execFileSync('tar', ['xzf', NAME], { cwd: folder })
    rmSync(target, { recursive: true, force: true })
    mkdirSync(`${folder}/out`)
    for (const name of FILES) copyFileSync(join(folder, `llama-${BUILD}`, name), join(folder, 'out', name)) // follows links
    writeFileSync(join(folder, 'out', 'BUILD'), SHA256)
    mkdirSync('native/bin', { recursive: true })
    execFileSync('cp', ['-R', `${folder}/out`, target])
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
  console.log(`llama.cpp ${BUILD} is in ${target}`)
}
