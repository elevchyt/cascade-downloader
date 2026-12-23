import { app, shell, BrowserWindow, clipboard, ipcMain, dialog, nativeImage } from 'electron'
import { release } from 'os'
import { join } from 'path'
import { getInfo, startDownload, type DownloadOptions, type RunningDownload } from './ytdlp'
import { checkEngine, cleanStaging, installEngine, updateYtdlp } from './engine'
import { toReport, type ErrorReport } from './errors'
import { log, logPath } from './logger'
import { resetRoute } from './route'
import { getSignIn, setSignInBrowser } from './signin'
import {
  checkForUpdate,
  downloadUpdate,
  getUpdateState,
  initUpdater,
  installUpdate,
  openReleases
} from './updater'

const isDev = !app.isPackaged
const ISSUES_URL = 'https://github.com/elevchyt/cascade-downloader/issues/new'

const appIcon = nativeImage.createFromPath(join(__dirname, '../../resources/icon.png'))

let mainWindow: BrowserWindow | null = null
let quitting = false
let recovered = false

/** Active downloads keyed by jobId so they can be cancelled. */
const jobs = new Map<string, RunningDownload>()

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 780,
    minWidth: 900,
    minHeight: 640,
    show: false,
    backgroundColor: '#09090b',
    icon: appIcon.isEmpty() ? undefined : appIcon,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#09090b',
      symbolColor: '#a1a1aa',
      height: 44
    },
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (/^https?:/i.test(details.url)) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    if (quitting || details.reason === 'clean-exit') return
    log.error('The window crashed:', details)
    // Killed from outside, often because the whole session is ending: a dialog
    // would keep the app alive, so just bring the window back once.
    if (details.reason === 'killed' && !recovered) {
      recovered = true
      mainWindow?.reload()
      return
    }
    void dialog
      .showMessageBox({
        type: 'error',
        title: 'Cascade',
        message: 'Cascade ran into a problem and its window stopped working.',
        detail: `Reason: ${details.reason}\nLog: ${logPath()}`,
        buttons: ['Reload', 'Quit'],
        defaultId: 0,
        cancelId: 1
      })
      .then(({ response }) => {
        if (response === 0) mainWindow?.reload()
        else app.quit()
      })
  })

  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function send(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload)
  }
}

/** Errors nobody handled: log them and tell the user instead of failing silently. */
function reportUnexpected(err: unknown): void {
  log.error('Unexpected error:', err)
  send('app:error', toReport(err, 'Unexpected error'))
}

function reportText(report: ErrorReport): string {
  return [
    `Cascade ${app.getVersion()} on ${process.platform} ${release()} (${process.arch})`,
    '',
    report.message,
    '',
    report.details
  ].join('\n')
}

function registerIpc(): void {
  ipcMain.handle('app:getDefaultDownloadDir', () => {
    try {
      return app.getPath('downloads')
    } catch {
      return app.getPath('home')
    }
  })

  ipcMain.handle('report:copy', (_e, report: ErrorReport) =>
    clipboard.writeText(reportText(report))
  )
  ipcMain.handle('report:openLog', () => shell.showItemInFolder(logPath()))
  // Opens a prefilled form in the browser; the user reviews it and decides whether to send it.
  ipcMain.handle('report:issue', (_e, report: ErrorReport) => {
    const query = new URLSearchParams({
      title: report.message.slice(0, 120),
      body: `What were you doing?\n\n\n\`\`\`\n${reportText(report).slice(-4000)}\n\`\`\``
    })
    return shell.openExternal(`${ISSUES_URL}?${query}`)
  })
  ipcMain.on('report:renderer', (_e, details: string) => log.error('Interface error:', details))

  ipcMain.handle('signin:get', () => getSignIn())
  ipcMain.handle('signin:set', (_e, browser: string | null) => {
    resetRoute()
    return setSignInBrowser(browser)
  })

  ipcMain.handle('updater:get', () => getUpdateState())
  ipcMain.handle('updater:download', () => downloadUpdate())
  ipcMain.handle('updater:install', () => installUpdate())
  ipcMain.handle('updater:openReleases', () => openReleases())

  ipcMain.handle('engine:check', () => checkEngine())

  // Download + unpack whatever is missing, streaming progress to the renderer.
  ipcMain.handle('engine:install', async () => {
    try {
      const status = await installEngine((p) => send('engine:progress', p))
      if (!status.ready) throw new Error('The engine was installed but does not start.')
      return { ok: true }
    } catch (err) {
      log.error('Engine setup failed:', err)
      return { ok: false, error: toReport(err, 'Engine setup failed') }
    }
  })

  // Keep yt-dlp current. Not fatal: the installed version keeps working offline.
  ipcMain.handle('engine:update', async () => {
    try {
      return await updateYtdlp((p) => send('engine:progress', p))
    } catch (err) {
      log.warn('Could not update yt-dlp:', err)
      return false
    }
  })

  ipcMain.handle('dialog:selectFolder', async (_e, current?: string) => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose download folder',
      defaultPath: current,
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('ytdlp:getInfo', async (_e, url: string) => {
    try {
      const info = await getInfo(url)
      return { ok: true, info }
    } catch (err) {
      log.error(`Reading ${url} failed:`, err)
      return { ok: false, error: toReport(err, `Reading failed: ${url}`) }
    }
  })

  ipcMain.handle('ytdlp:start', (_e, jobId: string, options: DownloadOptions) => {
    const running = startDownload(options, {
      onProgress: (p) => send('download:event', { jobId, type: 'progress', ...p }),
      onStage: (stage) => send('download:event', { jobId, type: 'stage', stage }),
      onLog: (line) => send('download:event', { jobId, type: 'log', line }),
      onDone: () => {
        jobs.delete(jobId)
        send('download:event', { jobId, type: 'done' })
      },
      onError: (error) => {
        jobs.delete(jobId)
        send('download:event', { jobId, type: 'error', error })
      }
    })
    jobs.set(jobId, running)
    return { ok: true }
  })

  ipcMain.handle('ytdlp:cancel', (_e, jobId: string) => {
    const job = jobs.get(jobId)
    if (job) {
      job.cancel()
      jobs.delete(jobId)
    }
    return { ok: true }
  })

  ipcMain.handle('shell:openFolder', (_e, path: string) => shell.openPath(path))
  ipcMain.handle('shell:showItem', (_e, path: string) => shell.showItemInFolder(path))
}

process.on('uncaughtException', reportUnexpected)
process.on('unhandledRejection', reportUnexpected)

app.whenReady().then(() => {
  log.info(`Cascade ${app.getVersion()} started on ${process.platform} ${release()}`)
  initUpdater((s) => send('updater:state', s))
  cleanStaging().catch((err) => log.warn('Could not clean up:', err))
  registerIpc()
  createWindow()
  void checkForUpdate()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  // Cancel any in-flight downloads before quitting.
  for (const job of jobs.values()) job.cancel()
  jobs.clear()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  quitting = true
  for (const job of jobs.values()) job.cancel()
  jobs.clear()
})
