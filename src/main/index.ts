import { execFile } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import {
  app, BrowserWindow, dialog, globalShortcut, Menu, nativeTheme, powerMonitor, screen, session, shell, systemPreferences,
} from 'electron'
import type { Api, AppState } from '../core/api'
import { toSample } from '../core/privacy'
import { sopDraft, sopFileName } from '../core/sop'
import { DAY, dayOf, HOUR, MINUTE, offsetAt, SECOND } from '../core/time'
import { MAX_GAP } from '../core/tracker'
import { AiNames } from './ai'
import { EXAMPLE_NOW, EXAMPLE_TODAY, ExampleProbe, fillExample } from './example'
import { EXAMPLE_END, EXAMPLE_WORK, ExampleHands, ExampleWatcher } from './example-task'
import { coverPicture, markedPicture, saveRecording } from './export'
import { movesOf } from '../core/replay'
import { Follower } from './follower'
import { MacHands } from './hands'
import { Replayer } from './replayer'
import { ReplayLog } from './replay-log'
import { serve } from './ipc'
import { Journal } from './journal'
import { MacProbe, OtherProbe, type Probe } from './probe'
import { LlamaAi } from './local-ai'
import { Looker } from './looker'
import { MODEL, ModelFiles } from './model'
import { Recorder } from './recorder'
import { Recordings } from './recordings'
import { loadSettings, readSettings } from './settings'
import { FILE, oldestKept, Store } from './store'
import { OLD_NAME, takeOldData } from './old-data'
import { TaskRecorder } from './task-recorder'
import { createTray } from './tray'
import { MacWatcher } from './watcher'
import { WordWriter } from './words'

const isMac = process.platform === 'darwin'
const example = process.env.BINOM_EXAMPLE === '1' || process.argv.includes('--example')
const DEV_PAGE = app.isPackaged ? undefined : process.env.ELECTRON_RENDERER_URL
const PAGE = DEV_PAGE ?? pathToFileURL(join(import.meta.dirname, '../renderer/index.html')).href

// Example data never comes near the user's own.
if (example) app.setPath('userData', mkdtempSync(join(tmpdir(), 'binom-example-')))
else if (process.env.BINOM_DATA) app.setPath('userData', process.env.BINOM_DATA)

app.enableSandbox()
for (const name of ['disable-background-networking', 'disable-component-update', 'disable-domain-reliability', 'no-pings']) {
  app.commandLine.appendSwitch(name)
}

const started = Date.now()
const now = (): number => (example ? EXAMPLE_NOW + Date.now() - started : Date.now())
const offset = (at: number): number => (example ? 0 : offsetAt(at))
const today = (): string => (example ? EXAMPLE_TODAY : dayOf(now(), offset(now())))

/** Pictures of noticed tasks never take more than this. */
const PICTURE_LIMIT = 2e9
/** So long without input is a break, in seconds. */
const BREAK = 30

const STOP_KEYS = 'Control+Alt+S'

/** On a battery that is nearly empty nothing extra runs. */
async function hasPower(): Promise<boolean> {
  if (!powerMonitor.isOnBatteryPower()) return true
  const { stdout } = await promisify(execFile)('/usr/bin/pmset', ['-g', 'batt'])
  return Number(/(\d+)%/.exec(stdout)?.[1] ?? 0) >= 30
}

const mayReadTitles = (): boolean => !isMac || systemPreferences.isTrustedAccessibilityClient(false)

function run(): void {
  const folder = join(app.getPath('userData'), 'data')
  const oldFolder = process.env.BINOM_DATA ? process.env.BINOM_OLD_DATA : app.isPackaged ? join(app.getPath('appData'), OLD_NAME, 'data') : undefined
  if (!example && oldFolder) takeOldData(oldFolder, folder, FILE)
  const store = new Store(folder)
  if (example) {
    fillExample(store)
    if (process.env.BINOM_FIRST_START !== '1') store.setSetting('welcomed', true)
  }
  let settings = loadSettings(store)
  const journal = new Journal(store)
  // The local AI: its files, the program that runs it, and what it may do.
  const canRunAi = isMac && process.arch === 'arm64'
  const files = new ModelFiles(process.env.BINOM_MODEL ?? join(app.getPath('userData'), 'model'), MODEL.files, () => changed())
  const llama = new LlamaAi(MODEL.name, join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'native/bin'), 'llama/llama-server'), files)
  /** Task names can wait until nobody uses the computer. */
  const isQuiet = (): boolean => !powerMonitor.isOnBatteryPower() && powerMonitor.getSystemIdleTime() >= 120 && !tasks?.state()
  const ai = new AiNames(store, journal, llama, isQuiet)
  let window: BrowserWindow | null = null
  let bar: BrowserWindow | null = null
  let pictures = false
  let quitting = false
  let isHeld = false // the look at normal work has to wait

  const program = (name: string): string => (app.isPackaged ? join(process.resourcesPath, name) : join(app.getAppPath(), 'native/bin', name))
  const helper = isMac ? new MacProbe(program('front-window'), mayReadTitles) : null
  const probe: Probe = example ? new ExampleProbe(process.env.BINOM_FIRST_START === '1' ? 'open' : 'granted') : helper ?? new OtherProbe()
  const recorder = new Recorder({
    store, probe, now, offset, exclusions: () => settings,
    // The variable is for trials on a computer where nobody types.
    idleSeconds: () => (example || process.env.BINOM_NEVER_IDLE === '1' ? 0 : powerMonitor.getSystemIdleTime()),
    changed: () => changed(), ignored: ['com.apple.loginwindow', 'com.apple.ScreenSaver.Engine', 'lockapp.exe'],
  })

  const recordings = new Recordings(store, folder)
  const writer = new WordWriter(recordings, llama, (id, step) => markedPicture(recordings, id, step), () => changed())
  const canFollow = isMac || example
  // Both use the same helper, so that they never get in each other's way.
  const watcher = new MacWatcher(program('task-watcher'))
  const shared = { recordings, now, exclusions: () => settings, mayTakePictures: () => example || pictures, changed: () => changed() }
  const work = process.env.BINOM_EXAMPLE_PACE ? new ExampleWatcher(EXAMPLE_WORK, Number(process.env.BINOM_EXAMPLE_PACE), true) : new ExampleWatcher(EXAMPLE_WORK)
  const follower = canFollow ? new Follower({ ...shared, watcher: example ? work : watcher }) : null
  const looker = new Looker(recordings, llama, (id, step) => markedPicture(recordings, id, step),
    async () => !tasks?.state() && (example || (powerMonitor.getSystemIdleTime() >= BREAK && await hasPower())), () => changed())
  const tasks = canFollow ? new TaskRecorder({
    ...shared, watcher: example ? new ExampleWatcher() : watcher,
    front: async () => {
      if (example) return EXAMPLE_END
      const { window: front } = await probe.read()
      if (!front || front.path.startsWith(process.execPath.split('/Contents/')[0]!)) return null
      const { app: name, site, title, hidden } = toSample(front, settings)
      return hidden ? null : { app: name, site, title }
    },
  }) : null
  // Repeats an approved SOP, one confirmed step at a time.
  const replayLog = new ReplayLog(join(folder, 'replays.jsonl'))
  const exampleHands = new ExampleHands()
  let run = 0
  let panel: BrowserWindow | null = null
  const replayer = new Replayer({
    hands: example ? exampleHands : new MacHands(program('hands')), now, changed: () => changed(),
    front: async () => {
      if (example) return exampleHands.front()
      const { window: front } = await probe.read()
      return front && toSample(front, settings)
    },
    log: (line) => replayLog.add({ id: replayer.state()!.id, run, ...line }),
    wait: (ms) => new Promise((resolve) => { setTimeout(resolve, ms) }),
  })
  /** Looks at normal work only if the user wants it, while the daily log runs, and never beside a recorded task. */
  const follow = (): void => {
    const isAway = recorder.away === 'locked' || recorder.away === 'asleep'
    void follower?.follow(settings.understand && recorder.status === 'on' && !isAway && permissionForTitles() === 'granted' && !isHeld && !tasks?.state() && !replayer.isBusy)
    follower?.tick(recorder.current)
  }
  /** Closes the task at hand first, and holds the next one back. */
  const withoutFollowing = async (work: () => unknown): Promise<void> => {
    isHeld = true
    try {
      await follower?.follow(false)
      await work()
    } finally { isHeld = false }
  }

  const permissionForTitles = (): AppState['titles'] => {
    if (!isMac) return 'not needed'
    if (example) return process.env.BINOM_FIRST_START === '1' ? 'missing' : 'granted'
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
      browsers: recorder.browsers,
      pictures: !isMac ? 'not needed' : example || pictures ? 'granted' : 'missing',
      tasks: tasks && { running: tasks.state(), problem: tasks.problem, stopKeys: isMac ? '⌃⌥S' : 'Ctrl+Alt+S' },
      replay: replayer.state(), replayed: run,
      follow: follower && { isLooking: follower.isLooking, steps: follower.steps, waiting: recordings.waiting().length, isWorking: looker.isWorking, problem: follower.problem },
      model: canRunAi ? { ...files.state(), working: writer.working, failed: writer.failed } : null,
      welcomed: store.setting('welcomed') === true, settings,
    }
  }

  const tray = createTray({
    status: () => recorder.status, pausedUntil: () => recorder.pausedUntil,
    offset: () => offset(now()),
    toggle: () => { if (recorder.status === 'on') recorder.stop(); else begin() },
    looks: () => follower?.isLooking === true,
    task: () => tasks && (tasks.state() ? 'running' : 'none'),
    toggleTask: () => { void (tasks?.state() ? stopTask() : startTask('')).catch(() => show()) },
    hour: () => recorder.pauseForAnHour(), open: () => show(), quit: () => app.quit(),
  })

  function changed(): void {
    follow()
    tray.update()
    for (const one of [window, bar, panel]) if (one && !one.isDestroyed() && one.isVisible()) one.webContents.send('binom:changed')
    if (bar && !tasks?.state()) { // it ended by itself
      closeBar()
      show()
    }
  }

  // A small bar that stays on top while a task is recorded.

  function openSmall(page: string, title: string, width: number, height: number): BrowserWindow {
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const small = new BrowserWindow({
      width, height, x: Math.round(workArea.x + (workArea.width - width) / 2), y: workArea.y + workArea.height - height - 16,
      show: false, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title,
      // A panel takes clicks without bringing Binom to the front.
      ...(isMac ? { type: 'panel' } : {}), backgroundColor: nativeTheme.shouldUseDarkColors ? '#262629' : '#ffffff', webPreferences,
    })
    small.setAlwaysOnTop(true, 'floating')
    small.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    keepInside(small)
    small.once('ready-to-show', () => { if (!small.isDestroyed()) small.showInactive() })
    void small.loadURL(`${PAGE}#${page}`)
    return small
  }
  function openBar(): void {
    bar = openSmall('bar', 'Recording a task', 470, 60)
  }
  async function startReplay(id: number, values: Record<number, string>): Promise<void> {
    const one = recordings.get(id)
    if (!isMac || !one?.sop?.isApproved || tasks?.state() || replayer.isBusy || isHeld) throw new Error('Refused: this SOP cannot run now')
    const { sop } = one
    closePanel()
    run = now()
    await withoutFollowing(() => replayer.start(id, sop.title, movesOf(sop, one, values), values))
    globalShortcut.register(STOP_KEYS, () => replayer.stop())
    panel = openSmall('replay', 'Repeating an SOP', 520, 190)
    window?.hide()
  }
  function closePanel(): void {
    if (panel) globalShortcut.unregister(STOP_KEYS)
    panel?.destroy()
    panel = null
  }
  function closeBar(): void {
    globalShortcut.unregister(STOP_KEYS)
    bar?.destroy()
    bar = null
  }
  async function startTask(name: string): Promise<void> {
    if (!tasks || tasks.state() || isHeld || replayer.isBusy) return
    if (helper && !example) pictures = await helper.mayTakePictures()
    await withoutFollowing(() => tasks.start(name))
    globalShortcut.register(STOP_KEYS, () => { void stopTask() })
    openBar()
    window?.hide()
  }
  async function stopTask(): Promise<void> {
    if (!tasks) return
    closeBar()
    const id = await tasks.stop()
    show()
    const tell = (): void => { if (id !== null) window?.webContents.send('binom:review', id) }
    if (window?.webContents.isLoading()) window.webContents.once('did-finish-load', () => setTimeout(tell, 500))
    else tell()
  }

  const webPreferences = {
    preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true,
    nodeIntegration: false, spellcheck: false, devTools: !app.isPackaged,
  }
  function keepInside(one: BrowserWindow): void {
    one.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    one.webContents.on('will-navigate', (event) => event.preventDefault())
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
      width: 1200, height: 800, minWidth: 820, minHeight: 560, show: false, title: 'Binom',
      ...(isMac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 20, y: 20 } } : { autoHideMenuBar: true }),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1e' : '#ffffff',
      webPreferences,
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
        message: 'Binom keeps recording', buttons: ['OK', 'Pause recording'], defaultId: 0, cancelId: 0,
        detail: `Its icon in the ${isMac ? 'menu bar' : 'notification area'} shows the state. There you can pause it, open this window or quit.`,
      }).then(({ response }) => { if (response === 1) recorder.stop() })
    })
    keepInside(window)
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
      replayLog.deleteBefore(oldest)
    }
    recordings.tidy(settings.keepDays > 0 ? oldestKept(now(), settings.keepDays) : 0, now() - settings.keepPictures * DAY, PICTURE_LIMIT)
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
      recordings.removeSeenWith(settings)
      applyLogin()
      tidy()
      changed()
      return settings
    },
    welcomeDone: async () => { store.setSetting('welcomed', true); recorder.start() },
    openPermission: async (which) => {
      if (!isMac || example) return
      const page = { titles: 'Privacy_Accessibility', browser: 'Privacy_Automation', pictures: 'Privacy_ScreenCapture' }[which]
      if (which === 'pictures' && await helper?.mayTakePictures(true)) return
      // Puts Binom into the list, so that the user finds it there.
      if (which === 'titles') systemPreferences.isTrustedAccessibilityClient(true)
      await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?${page}`)
    },
    askBrowser: (appId) => recorder.askBrowser(appId),
    deleteLastHour: async () => {
      const from = now() - HOUR
      await withoutFollowing(() => {
        recorder.restart()
        store.deleteSince(from)
        recordings.removeSeenSince(from)
      })
      changed()
    },
    deleteEverything: async () => {
      const { response } = await dialog.showMessageBox({
        type: 'warning', message: 'Delete everything that Binom has recorded?', buttons: ['Cancel', 'Delete everything'],
        defaultId: 0, cancelId: 0, detail: 'All days, tasks, corrections, recorded tasks, their pictures and SOPs go. Your settings stay. This cannot be undone.',
      })
      if (response !== 1) return false
      await withoutFollowing(async () => {
        recorder.restart()
        if (tasks?.state()) { closeBar(); await tasks.stop() }
        replayer.close()
        closePanel()
        replayLog.clear()
        recordings.removeAll()
        store.deleteEverything()
      })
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
    taskStart: startTask,
    taskPause: async (isPaused) => tasks?.pause(isPaused),
    taskNote: async (text) => tasks?.note(text),
    taskStop: stopTask,
    replayStart: startReplay,
    replayDo: () => replayer.doIt(),
    replayDid: async () => replayer.did(),
    // While it runs this stops it, afterwards it closes the panel.
    replayStop: async () => {
      if (replayer.isRunning) return replayer.stop()
      replayer.close()
      closePanel()
      show()
    },
    replayLog: async (id) => replayLog.last(id),
    recordings: async () => recordings.list().filter(({ state: at }) => at !== 'recording' && at !== 'seen'),
    seen: async (day) => {
      const from = Date.parse(`${day}T00:00:00Z`) - offset(now()) * MINUTE
      return recordings.seen(from, from + DAY)
    },
    lookNow: async () => looker.now(),
    recording: async (id) => {
      const one = recordings.get(id)
      return one && { ...one, times: recordings.family(id).length }
    },
    picture: async (id, step) => {
      const jpeg = recordings.picture(id, step)
      return jpeg && `data:image/jpeg;base64,${jpeg.toString('base64')}`
    },
    removeStep: async (id, step) => { recordings.removeStep(id, step) },
    removePictures: async (id, step) => { recordings.removePictures(id, step) },
    coverPicture: async (id, step, area) => { coverPicture(recordings, id, step, area) },
    removeOptions: async (id, step) => { recordings.change(id, (one) => { const { menu } = one.steps.find((each) => each.id === step)!; if (menu) menu.options = [] }) },
    setVaries: async (id, step, varies) => { recordings.change(id, (one) => { one.steps.find((each) => each.id === step)!.varies = varies }) },
    writeSop: async (id) => {
      recordings.writeFacts(id)
      changed()
      void writer.write(id) // the facts are there at once, the words follow
    },
    writeWords: async (id) => { void writer.write(id) },
    modelLoad: async () => { if (canRunAi && !(example && !process.env.BINOM_MODEL)) void files.load() },
    modelCancel: async () => files.cancel(),
    modelRemove: async () => { llama.stop(); files.remove() },
    saveSop: async (id, sop) => { if (!recordings.saveSop(id, sop)) throw new Error('Refused: this is no SOP of that recording') },
    removeRecording: async (id) => { recordings.remove(id); replayLog.deleteOf(id) },
    saveRecording: (id, kind) => saveRecording(recordings, id, kind),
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
  app.on('will-quit', () => { replayer.stop('Binom was closed.'); void follower?.follow(false).catch(() => undefined); void tasks?.stop().catch(() => undefined); files.cancel(); llama.close(); recorder.close(); helper?.close(); store.close() })

  // The first start and Settings show at once what was allowed, also while nothing is recorded.
  let access = ''
  setInterval(() => {
    if (!window?.isVisible()) return
    const asked = helper && !example && !pictures ? helper.mayTakePictures().then((may) => { pictures = may }) : null
    void Promise.all([recorder.recheckBrowsers(), asked]).catch(() => undefined).then(() => {
      const next = `${permissionForTitles()} ${pictures} ${JSON.stringify(recorder.browsers)}`
      if (next !== access) changed()
      access = next
    })
  }, 2 * SECOND)

  tidy()
  setInterval(tidy, HOUR)
  setInterval(() => void looker.run(), example ? SECOND : 15 * SECOND)
  if (!example) {
    setInterval(() => {
      if (settings.aiNames && isQuiet()) void ai.improve(today(), now()).then((found) => { if (found > 0) changed() })
    }, HOUR / 12)
  }
  recorder.run()
  // After a login it starts quietly in the menu bar.
  if (!app.getLoginItemSettings().wasOpenedAtLogin || store.setting('welcomed') !== true) show()
}

if (!example && !app.requestSingleInstanceLock()) app.quit()
else {
  void app.whenReady().then(run).catch((error: unknown) => {
    dialog.showErrorBox('Binom could not start', error instanceof Error ? error.message : String(error))
    app.exit(1)
  })
}
