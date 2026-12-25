// A window with the made-up page. The test asks the native code what it sees at each element.
const { app, BrowserWindow } = require('electron')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
app.setPath('userData', mkdtempSync(join(tmpdir(), 'binom-page-')))
globalThis.look = (x, y) => JSON.parse(require('../../../native/bin/test-addon.node').look(x, y))
globalThis.act = (role, name, text = '') => require('../../../native/bin/test-addon.node').act(role, name, text)
globalThis.holds = (text) => require('../../../native/bin/test-addon.node').holds(text)
void app.whenReady().then(async () => {
  const window = new BrowserWindow({ width: 900, height: 760, show: false })
  await window.loadFile(join(__dirname, process.env.PAGE ?? 'index.html'))
  window.showInactive()
})
