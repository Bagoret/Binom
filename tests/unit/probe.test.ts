import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isBrowserProgram, MacProbe } from '../../src/main/probe'

describe.skipIf(process.platform === 'win32')('MacProbe', () => {
  let folder: string
  let probe: MacProbe
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'worktrace-'))
    const helper = join(folder, 'helper')
    // A stand-in that ends after "check gone" and gives back all else.
    writeFileSync(helper, '#!/bin/sh\nn=0\nwhile read -r a b; do n=$((n+1)); [ "$b" = gone ] && exit 1; echo "{\\"titles\\":false,\\"automation\\":\\"$b $n\\",\\"icon\\":null,\\"window\\":null}"; done\n')
    chmodSync(helper, 0o755)
    probe = new MacProbe(helper)
  })
  afterEach(() => { probe.close(); rmSync(folder, { recursive: true }) })

  it('answers questions in their order', async () => {
    expect(await Promise.all([probe.checkBrowser('a'), probe.checkBrowser('b')])).toEqual(['a 1', 'b 2'])
  })
  it('starts the helper again after it ended', async () => {
    await expect(probe.checkBrowser('gone')).rejects.toThrow()
    expect(await probe.checkBrowser('a')).toBe('a 1')
  })
  it('starts a new helper once titles were allowed', async () => {
    probe.close()
    probe = new MacProbe(join(folder, 'helper'), () => true)
    await probe.read()
    expect(await probe.checkBrowser('a')).toBe('a 1')
    await probe.read()
    expect(await probe.checkBrowser('b')).toBe('b 3')
  })
  it('takes a page from the window only if the window is surely not private', async () => {
    const helper = join(folder, 'pages')
    const answer = (title: string): string => JSON.stringify({ titles: true, automation: 'open', seen: { title, url: 'https://shop.example/orders' },
      window: { app: 'Chrome', appId: 'com.google.Chrome', path: '/c', title: null, url: null, browser: true, privateWindow: null } })
    writeFileSync(helper, `#!/bin/sh\nread -r a; echo '${answer('Orders - Google Chrome')}'; read -r a; echo '${answer('Secret - Google Chrome (Incognito)')}'\n`)
    chmodSync(helper, 0o755)
    probe.close()
    probe = new MacProbe(helper)
    expect((await probe.read()).window).toMatchObject({ title: 'Orders', url: 'https://shop.example/orders', privateWindow: false })
    const second = await probe.read()
    expect(second.window).toMatchObject({ title: null, url: null, privateWindow: null })
    expect(JSON.stringify(second)).not.toContain('Secret')
  })
  it('sends no second command through a path', async () => {
    expect(await probe.icon('/x\nask com.google.Chrome')).toBeNull()
    expect(await probe.checkBrowser('a')).toBe('a 1')
  })
  it('fails when there is no helper', async () => {
    await expect(new MacProbe('/nowhere').read()).rejects.toThrow()
  })
})

it('knows browsers on Windows and Linux', () => {
  for (const one of ['chrome.exe', 'msedge.exe', 'firefox-bin', 'chromium-browser', 'brave', 'Tor Browser']) expect(isBrowserProgram(one, ''), one).toBe(true)
  for (const one of ['WINWORD.EXE', 'code', 'explorer.exe', 'searchhost.exe']) expect(isBrowserProgram(one, 'Offer'), one).toBe(false)
  expect(isBrowserProgram('odd.exe', 'Start page - Private Browsing')).toBe(true)
})
