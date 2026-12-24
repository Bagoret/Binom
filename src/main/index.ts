import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  app, BrowserWindow, dialog, Menu, nativeTheme, powerMonitor, session, shell, systemPreferences,
} from 'electron'
import type { Api, AppState } from '../core/api'
import { sopDraft, sopFileName } from '../core/sop'
import { dayOf, HOUR, offsetAt, SECOND } from '../core/time'
import { MAX_GAP } from '../core/tracker'
import { AiNames } from './ai'
import { EXAMPLE_NOW, EXAMPLE_TODAY, ExampleProbe, fillExample } from './example'
import { serve } from './ipc'
import { Journal } from './journal'
import { MacProbe, OtherProbe, type Probe } from './probe'
import { Recorder } from './recorder'
import { loadSettings, readSettings } from './settings'
import { oldestKept, Store } from './store'
import { createTray } from './tray'

const isMac = process.platform === 'darwin'
const example = process.env.WORKTRACE_EXAMPLE === '1' || process.argv.includes('--example')
const DEV_PAGE = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const PAGE = DEV_PAGE ?? pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href

// Example data never comes near the user's own.
if (example) app.setPath('userData', mkdtempSync(join(tmpdir(), 'worktrace-example-')))
else if (process.env.WORKTRACE_DATA) app.setPath('userData', process.env.WORKTRACE_DATA)

app.enableSandbox()
for (const name of ['disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'no-pings']) {
  app.commandLine.appendSwitch(name)
}

const started = Date.now()
const now = (): number => (example ? EXAMPLE_NOW + Date.now() - started : Date.now())
const offset = (at: number): number => (example ? 0 : offsetAt(at))
const today = (): string => (example ? EXAMPLE_TODAY : dayOf(now(), offset(now())))

const mayReadTitles = (): boolean => !isMac || systemPreferences.isTrustedAccessibilityClient(false)

function run(): void {
  const store = new Store(join(app.getPath('userData'), 'data'))
  if (example) {
    fillExample(store)
    if (process.env.WORKTRACE_FIRST_START !== '1') store.setSetting('welcomed', true)
  }
  let settings = loadSettings(store)
  const journal = new Journal(store)
  const ai = new AiNames(store, journal)
  let window: BrowserWindow | null = null
  let quitting = false

  const helper = isMac ? new MacProbe(app.isPackaged
    ? join(process.resourcesPath, 'front-window')
    : join(app.getAppPath(), 'native/bin/front-window'), mayReadTitles) : null
  const probe: Probe = example ? new ExampleProbe() : helper ?? new OtherProbe()
  const recorder = new Recorder({
    store, probe, now, offset, exclusions: () => settings,
    // The variable is for trials on a computer where nobody types.
    idleSeconds: () => (example || process.env.WORKTRACE_NEVER_IDLE === '1' ? 0 : powerMonitor.getSystemIdleTime()),
    changed: () => changed(), ignored: ['com.apple.loginwindow', 'com.apple.ScreenSaver.Engine', 'lockapp.exe'],
  })

  const permissionForTitles = (): AppState['titles'] => {
    if (!isMac) return 'not needed'
    if (example) return process.env.WORKTRACE_FIRST_START === '1' ? 'missing' : 'granted'
    return mayReadTitles() ? 'granted' : 'missing'
  }

  function state(): AppState {
    const { current } = recorder
    const blocks = current && !current.hidden ? journal.day(today()).blocks : []
    // A new task shows up after its first reading. Until then the one before must not stand here.
    const newest = blocks.at(-1)
    const last = newest && now() - newest.end <= MAX_GAP ? newest : undefined
    return {
      now: now(), offset: offset(now()), today: today(), platform: process.platform, version: app.getVersion(), example,
      status: recorder.status, pausedUntil: recorder.pausedUntil, away: recorder.away, failing: recorder.failing,
      current: current && { app: current.app, appId: current.appId, title: current.title, site: current.site, hidden: current.hidden },
      currentTask: last ? { id: last.id, name: last.name, category: last.category } : null,
      titles: permissionForTitles(),
      browser: recorder.browser && {
        appId: recorder.browser.appId, name: recorder.browser.name, access: recorder.browser.automation,
      },
      welcomed: store.setting('welcomed') === true, settings,
    }
  }

  const tray = createTray({
    status: () => recorder.status, pausedUntil: () => recorder.pausedUntil,
    offset: () => offset(now()),
    toggle: () => { if (recorder.status === 'on') recorder.stop(); else begin() },
    hour: () => recorder.pauseForAnHour(), open: () => show(), quit: () => app.quit(),
  })

  function changed(): void {
    tray.update()
    if (window && !window.isDestroyed() && window.isVisible()) window.webContents.send('worktrace:changed')
  }

  /** Nothing is recorded before the user has seen what is recorded. */
  function begin(): void {
    if (store.setting('welcomed') === true) recorder.start()
    else show()
  }

  function show(): void {
    if (window && !window.isDestroyed()) {
      window.show()
      window.focus()
      return
    }
    window = new BrowserWindow({
      width: 1200, height: 800, minWidth: 820, minHeight: 560, show: false, title: 'Worktrace',
      ...(isMac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 20, y: 20 } } : { autoHideMenuBar: true }),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#ffffff',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true,
        nodeIntegration: false, spellcheck: false, devTools: !app.isPackaged,
      },
    })
    window.once('ready-to-show', () => window?.show())
    window.on('show', changed)
    window.on('close', (event) => {
      if (quitting || !window) return
      event.preventDefault()
      window.hide()
      if (recorder.status !== 'on' || store.setting('closeSaid') === true) return
      store.setSetting('closeSaid', true)
      void dialog.showMessageBox({
        message: 'Worktrace keeps recording', buttons: ['OK', 'Pause recording'], defaultId: 0, cancelId: 0,
        detail: `Its icon in the ${isMac ? 'menu bar' : 'notification area'} shows the state. There you can pause it, open this window or quit.`,
      }).then(({ response }) => { if (response === 1) recorder.stop() })
    })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event) => event.preventDefault())
    void window.loadURL(PAGE)
  }

  function applyLogin(): void {
    if (app.isPackaged && !example) app.setLoginItemSettings({ openAtLogin: settings.openAtLogin })
  }

  /** Runs at the start and each hour. */
  function tidy(): void {
    if (settings.keepDays > 0) {
      const oldest = oldestKept(now(), settings.keepDays)
      store.deleteBefore(dayOf(oldest, offset(oldest)))
    }
  }

  const icons = new Map<string, Promise<string | null>>()
  async function readIcon(appId: string): Promise<string | null> {
    const path = store.appPath(appId)
    if (!path) return null
    try {
      if (helper) return await helper.icon(path)
      const icon = await app.getFileIcon(path, { size: 'normal' })
      return icon.isEmpty() ? null : icon.toDataURL()
    } catch {
      return null // the app is gone
    }
  }

  const api: Api = {
    state: async () => state(),
    day: async (day) => journal.day(day),
    block: async (id, day) => journal.block(id, day),
    range: async (from, to) => journal.range(from, to),
    repeats: async () => journal.repeats(today()),
    icon: (appId) => {
      const known = icons.get(appId) ?? readIcon(appId)
      icons.set(appId, known)
      return known
    },
    record: async (what) => {
      if (what === 'start') begin()
      else if (what === 'stop') recorder.stop()
      else recorder.pauseForAnHour()
    },
    rename: async (id, day, name) => { journal.rename(id, day, name.replace(/\s+/g, ' ').trim()); changed() },
    recategorize: async (id, day, category) => { journal.recategorize(id, day, category); changed() },
    mergeUp: async (id, day) => { journal.mergeUp(id, day); changed() },
    split: async (sessionId) => { journal.split(sessionId); changed() },
    saveSettings: async (given) => {
      settings = readSettings(given)
      store.setSetting('settings', settings)
      recorder.restart()
      store.hideExcluded(settings)
      applyLogin()
      tidy()
      changed()
      return settings
    },
    welcomeDone: async () => { store.setSetting('welcomed', true); recorder.start() },
    openPermission: async (which) => {
      if (!isMac || example) return
      const page = which === 'titles' ? 'Privacy_Accessibility' : 'Privacy_Automation'
      // Puts Worktrace into the list, so that the user finds it there.
      if (which === 'titles') systemPreferences.isTrustedAccessibilityClient(true)
      await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${page}`)
    },
    askBrowser: async () => { await recorder.askBrowser() },
    aiStatus: () => (example ? Promise.resolve({ available: false, reason: 'The example does not use AI.' }) : ai.status()),
    deleteLastHour: async () => { recorder.restart(); store.deleteSince(now() - HOUR); changed() },
    deleteEverything: async () => {
      const { response } = await dialog.showMessageBox({
        type: 'warning', message: 'Delete everything that Worktrace has recorded?', buttons: ['Cancel', 'Delete everything'],
        defaultId: 0, cancelId: 0, detail: 'All days, tasks and corrections go. Your settings stay. This cannot be undone.',
      })
      if (response !== 1) return false
      recorder.restart()
      store.deleteEverything()
      icons.clear()
      changed()
      return true
    },
    exportSop: async (id) => {
      const repeat = journal.repeat(today(), id)
      if (!repeat) return null
      const { filePath } = await dialog.showSaveDialog({
        defaultPath: join(app.getPath('documents'), sopFileName(repeat.name)), filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (!filePath) return null
      writeFileSync(filePath, sopDraft(repeat, today()))
      return filePath
    },
  }
  serve(api, (event) => event.senderFrame !== null && event.senderFrame.url.split('#')[0]!.startsWith(PAGE.split('#')[0]!))

  // The window may load its own files and nothing else.
  session.defaultSession.webRequest.onBeforeRequest(({ url }, answer) => {
    const own = url.startsWith('file:') || url.startsWith('data:') || url.startsWith('devtools:')
    answer({ cancel: !own && !(DEV_PAGE && new URL(url).host === new URL(DEV_PAGE).host) })
  })
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
  session.defaultSession.setPermissionCheckHandler(() => false)

  powerMonitor.on('lock-screen', () => recorder.setAway('locked'))
  powerMonitor.on('unlock-screen', () => recorder.setAway(null))
  powerMonitor.on('suspend', () => recorder.setAway('asleep'))
  powerMonitor.on('resume', () => recorder.setAway(null))

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' as const }] : [{ role: 'fileMenu' as const }]),
    { role: 'editMenu' }, { role: 'windowMenu' },
  ]))
  app.on('activate', show)
  app.on('second-instance', show)
  app.on('window-all-closed', () => undefined)
  app.on('before-quit', () => { quitting = true })
  app.on('will-quit', () => { recorder.close(); helper?.close(); store.close() })

  // The first start and Settings show at once what was allowed, also while nothing is recorded.
  let access = ''
  setInterval(() => {
    if (!window?.isVisible()) return
    void recorder.recheckBrowser().catch(() => undefined).then(() => {
      const next = `${permissionForTitles()} ${recorder.browser?.automation}`
      if (next !== access) changed()
      access = next
    })
  }, 2 * SECOND)

  tidy()
  setInterval(tidy, HOUR)
  if (!example) {
    setInterval(() => {
      if (settings.aiNames) void ai.improve(today(), now()).then((found) => { if (found > 0) changed() })
    }, HOUR / 12)
  }
  recorder.run()
  // After a login it starts quietly in the menu bar.
  if (!app.getLoginItemSettings().wasOpenedAtLogin || store.setting('welcomed') !== true) show()
}

if (!example && !app.requestSingleInstanceLock()) app.quit()
else {
  void app.whenReady().then(run).catch((error: unknown) => {
    dialog.showErrorBox('Worktrace could not start', error instanceof Error ? error.message : String(error))
    app.exit(1)
  })
}
