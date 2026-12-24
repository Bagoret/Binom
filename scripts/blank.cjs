const { app, BrowserWindow } = require('electron')
app.whenReady().then(() => new BrowserWindow({ width: 1100, height: 1100, show: false, transparent: true, frame: false }).loadURL('about:blank'))
