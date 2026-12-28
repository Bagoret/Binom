// A made-up order in a made-up shop, recorded without any permission: for demo, tests and pictures.
import { BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import type { ClickFacts, Compared } from '../core/menu'
import type { Area, TaskEvent } from '../core/steps'
import type { Sample } from '../core/types'
import type { Done, Hands, Target } from './replayer'
import type { Shot, Watcher } from './watcher'

const part = (head: string, body: string): string => `<!doctype html><meta charset="utf-8"><style>
body{margin:0;font:15px system-ui;color:#1f2933;background:#fff}header{background:#114b5f;color:#fff;padding:14px 24px;font-weight:600}nav{float:left;width:170px;padding:20px 24px;color:#52606d;line-height:2.2}
main{margin-left:218px;padding:20px 28px}h1{font-size:22px;margin:0 0 16px}button{font:inherit;padding:8px 14px;border:0;border-radius:6px;background:#1a936f;color:#fff}label{display:block;margin:0 0 14px;max-width:380px}
input:not([type]),select{display:block;box-sizing:border-box;width:100%;font:inherit;padding:8px;margin-top:4px;border:1px solid #9aa5b1;border-radius:6px;background:#fff}td,th{padding:8px 28px 8px 0;text-align:left;border-bottom:1px solid #e4e7eb}.i{padding:8px;width:38px;height:38px}</style>
<header>Lumen Candles, example shop</header><nav>Orders<br>Products<br>Customers</nav><main><h1>${head}</h1>${body}</main>`
const ORDERS = part('Orders', '<p><button id="new">New order</button></p><table><tr><th>Order<th>Customer<th>Total<tr><td>1042<td>Example person<td>38.00<tr><td>1041<td>Sample person<td>19.00</table>')
const FORM = part('New order', '<label>Customer name<input id="name"></label><label>Product<select id="product"><option>Beeswax candle</select></label><label><input id="gift" type="checkbox"> Gift wrap</label><p><button id="save">Save order</button></p>')
const CHOICES = ['Beeswax candle', 'Tea light', 'Pillar candle']
const LIST = `<div id="menu" style="position:absolute;left:246px;top:239px;width:378px;border:1px solid #9aa5b1;border-radius:6px;background:#fff;box-shadow:0 6px 20px #0003">${CHOICES.map((one, i) => `<div id="choice${i}" style="height:20px;padding:8px">${one}</div>`).join('')}</div>`
const FORM_OPEN = FORM.replace('</main>', `${LIST}</main>`)
const FORM_CHOSEN = FORM.replace('Beeswax candle', 'Tea light')
const SAVED = part('Order 1043 saved', '<p>The order was saved.</p><p><button class="i" id="print">&#9113;</button></p>')

const SITE = 'https://shop.example'
type Scene = [page: string, title: string, path: string, target: string, event: Pick<TaskEvent, 'what'> & Partial<TaskEvent>]
const named = (role: string, name: string | null): Pick<TaskEvent, 'element'> => ({ element: { role, name, secure: false } })
const facts = (frame: Area, value: string | null, options?: string[]): ClickFacts =>
  ({ value, menu: options ? { options, path: [] } : null, frame, point: { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 }, size: { w: 900, h: 560 } })
const MAIL_APP = { app: 'Mail', appId: 'com.apple.mail', url: null, browser: false, privateWindow: null }
const SCENES: Scene[] = [
  [ORDERS, 'Orders', '/orders', '#new', { what: 'click', ...named('AXButton', 'New order') }],
  [FORM, 'New order', '/orders/new', '#name', { what: 'click', ...named('AXTextField', 'Customer name') }],
  [FORM, 'New order', '/orders/new', '#name', { what: 'typing', ...named('AXTextField', 'Customer name') }],
  [FORM, 'New order', '/orders/new', '#product', { what: 'click', ...named('AXPopUpButton', 'Product'), facts: facts({ x: 246, y: 200, w: 380, h: 36 }, 'Beeswax candle') }],
  [FORM_OPEN, 'New order', '/orders/new', '#choice1', { what: 'click', ...named('AXMenuItem', 'Tea light'), facts: facts({ x: 247, y: 276, w: 378, h: 36 }, null, CHOICES) }],
  [FORM_CHOSEN, 'New order', '/orders/new', '#gift', { what: 'click', ...named('AXCheckBox', 'Gift wrap') }],
  [FORM_CHOSEN, 'New order', '/orders/new', '#save', { what: 'click', ...named('AXButton', 'Save order'), scrolled: true }],
  [SAVED, 'Order 1043 saved', '/orders/1043', '#print', { what: 'click', ...named('AXButton', null) }],
]
const MESSAGE = part('Question about my order', '<p>From: Example person</p><p>Hello, when does my order arrive?</p><p><button id="reply">Reply</button></p>')
const ANSWER = part('Question about my order', '<label>Message<input id="text"></label><p><button id="send">Send</button></p>')
const MAIL: Scene[] = [
  [MESSAGE, 'Question about my order', '', '#reply', { what: 'click', ...named('AXButton', 'Reply') }],
  [ANSWER, 'Question about my order', '', '#text', { what: 'typing', ...named('AXTextArea', 'Message') }],
  [ANSWER, 'Question about my order', '', '#send', { what: 'click', ...named('AXButton', 'Send') }],
]
/** Normal work: an order, an answer to a mail, and another order without gift wrap. */
export const EXAMPLE_WORK: Scene[] = [...SCENES, ...MAIL, ...SCENES.filter(([, , , target]) => target !== '#gift')]
export const EXAMPLE_END = { app: 'Google Chrome', site: 'shop.example', title: 'Label of order 1043' }

export class ExampleWatcher implements Watcher {
  private window: BrowserWindow | null = null
  private timer: NodeJS.Timeout | null = null

  /** `again`: goes on for ever, for trials of a whole day of work */
  constructor(private readonly scenes = SCENES, private readonly pace = 450, private readonly again = false) {}

  async start(onEvent: (event: TaskEvent, number: number) => void): Promise<void> {
    this.window = new BrowserWindow({ width: 900, height: 560, show: false, frame: false, webPreferences: { sandbox: true, offscreen: true } })
    let i = 0
    const next = (): void => {
      const [, title, path, , event] = this.scenes[i % this.scenes.length]!
      onEvent({
        at: Date.now(), element: null, secureFocus: false, ...event,
        window: { path: '', title, ...(path ? { app: 'Google Chrome', appId: 'com.google.Chrome', url: SITE + path, browser: true, privateWindow: false } : MAIL_APP) },
      }, i)
      // Loading a page for each picture is slow, so nobody clicks on before it is there.
      if (++i < this.scenes.length || this.again) void this.queue.then(() => { if (this.window) this.timer = setTimeout(next, this.pace) })
    }
    this.timer = setTimeout(next, 300)
    return Promise.resolve()
  }

  private queue: Promise<unknown> = Promise.resolve()

  /** Only the list of products opens a menu. */
  compare(open: number, pick: number): Promise<Compared | null> {
    const isMenu = open !== pick && this.scenes[pick % this.scenes.length]![3] === '#choice1'
    return Promise.resolve(isMenu ? { region: { x: 246, y: 239, w: 380, h: 110 }, inside: true, gone: true, change: 'none', before: [], menu: [], after: [], value: 'Tea light', pictures: true } : null)
  }

  shoot(number: number, path: string): Promise<Shot | null> {
    const shot = this.queue.then(() => this.take(number, path)).catch(() => null)
    this.queue = shot
    return shot
  }

  private async take(number: number, path: string): Promise<Shot | null> {
    const { window } = this
    const [page, , , target] = this.scenes[number % this.scenes.length]!
    if (!window) return null
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`)
    const mark = (await window.webContents.executeJavaScript(`(() => { const box = document.querySelector('${target}').getBoundingClientRect()
      return { x: box.x / innerWidth, y: box.y / innerHeight, w: box.width / innerWidth, h: box.height / innerHeight } })()`)) as Shot['mark']
    let image = await window.webContents.capturePage()
    // A hidden window can be asked before it has drawn anything.
    for (let i = 0; image.isEmpty() && i < 20; i++) {
      await new Promise((resolve) => { setTimeout(resolve, 50) })
      image = await window.webContents.capturePage()
    }
    if (image.isEmpty()) return null
    writeFileSync(path, image.toJPEG(80), { mode: 0o600 })
    return { ...image.getSize(), mark }
  }

  stop(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    const { window } = this
    this.window = null
    void this.queue.then(() => window?.destroy())
    return Promise.resolve()
  }
}

/** The made-up shop, for repeating its SOP without any permission. */
export class ExampleHands implements Hands {
  private title = 'Orders'
  /** what stands in the fields, for tests */
  readonly written: string[] = []

  front(): Sample {
    return { app: 'Google Chrome', appId: 'com.google.Chrome', title: this.title, address: null, site: 'shop.example', hidden: false }
  }
  start(): Promise<void> { this.title = 'Orders'; return Promise.resolve() }
  press({ name }: Target): Promise<Done> {
    if (name === 'New order') this.title = 'New order'
    return Promise.resolve({ ok: true })
  }
  write(_target: Target, text: string): Promise<Done> { this.written.push(text); return Promise.resolve({ ok: true }) }
  touches(): Promise<number> { return Promise.resolve(0) }
  stop(): Promise<void> { return Promise.resolve() }
}
