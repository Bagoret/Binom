import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'

export interface Question { system: string; user: string; jpeg?: Buffer; schema?: object; limit: number }
export interface LocalAi {
  readonly name: string
  readonly isReady: boolean
  ask(question: Question): Promise<string>
}

const START_LIMIT = 90_000
const ANSWER_LIMIT = 180_000
/** It takes about 3 GB of memory, so it does not stay longer than needed. */
const REST = 60_000

const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const server = createServer().on('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = server.address() as AddressInfo
    server.close(() => resolve(port))
  })
})

/** Its input is a pipe from Binom. When that closes, also because Binom was killed, the program ends too. */
export const aiProcess = (program: string, args: string[]): [string, string[]] =>
  ['/bin/sh', ['-c', 'exec 3<&0; "$0" "$@" 3<&- </dev/null & p=$!; (read _ <&3; kill $p) 2>/dev/null & wait $p', program, ...args]]

/** Runs llama.cpp on this computer only: 127.0.0.1, a new port and a new key each time, offline. */
export class LlamaAi implements LocalAi {
  private running: { child: ChildProcess; address: string; key: string } | null = null
  private rest: NodeJS.Timeout | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private isClosed = false

  constructor(readonly name: string, private readonly program: string, private readonly files: { readonly isReady: boolean; path(index: number): string }) {}

  get isReady(): boolean {
    return this.files.isReady
  }

  /** One question at a time. */
  ask(question: Question): Promise<string> {
    const answer = this.queue.then(() => this.askNow(question))
    this.queue = answer.catch(() => undefined)
    return answer
  }

  private async askNow({ system, user, jpeg, schema, limit }: Question): Promise<string> {
    if (this.rest) clearTimeout(this.rest)
    const { address, key } = this.running ?? await this.start()
    try {
      const answer = await fetch(`${address}/v1/chat/completions`, {
        method: 'POST', signal: AbortSignal.timeout(ANSWER_LIMIT), headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          temperature: 0, max_tokens: limit, response_format: schema ? { type: 'json_schema', json_schema: { name: 'answer', schema, strict: true } } : { type: 'json_object' },
          messages: [{ role: 'system', content: system }, {
            role: 'user', content: jpeg ? [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` } }, { type: 'text', text: user }] : user,
          }],
        }),
      })
      if (!answer.ok) throw new Error(`The local AI answered with ${answer.status}`)
      const { choices } = (await answer.json()) as { choices?: { message?: { content?: unknown } }[] }
      const content = choices?.[0]?.message?.content
      if (typeof content !== 'string') throw new Error('The local AI gave no answer')
      return content
    } finally {
      this.rest = setTimeout(() => this.stop(), REST)
      this.rest.unref()
    }
  }

  private async start(): Promise<{ address: string; key: string }> {
    if (this.isClosed) throw new Error('Binom is closing')
    const [port, key] = [await freePort(), randomBytes(24).toString('hex')]
    const child = spawn(...aiProcess(this.program, ['-m', this.files.path(0), '--mmproj', this.files.path(1), '--host', '127.0.0.1', '--port', String(port),
      '-c', '8192', '-np', '1', '-ngl', '99', '--jinja', '--offline', '--reasoning', 'off', '--log-disable']), { stdio: ['pipe', 'ignore', 'ignore'], env: { LLAMA_API_KEY: key } })
    let hasEnded = false
    const ended = (): void => { hasEnded = true; if (this.running?.child === child) this.running = null }
    child.stdin.on('error', () => undefined)
    child.on('error', ended).on('exit', ended)
    const running = { child, address: `http://127.0.0.1:${port}`, key }
    this.running = running
    const until = Date.now() + START_LIMIT
    while (!hasEnded && Date.now() < until) {
      const answer = await fetch(`${running.address}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => null)
      if (answer?.ok) return running
      await new Promise((resolve) => { setTimeout(resolve, 200) })
    }
    this.stop()
    throw new Error('The local AI did not start')
  }

  stop(): void {
    if (this.rest) clearTimeout(this.rest)
    this.running?.child.stdin?.end()
    this.running = null
  }

  close(): void {
    this.isClosed = true
    this.stop()
  }
}
