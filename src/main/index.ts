import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join } from 'path'
import {
  checkEnvironment,
  getInfo,
  setBinaries,
  startDownload,
  type DownloadOptions,
  type RunningDownload
} from './ytdlp'
import { resolveBinaries } from './binaries'

const isDev = !app.isPackaged

let mainWindow: BrowserWindow | null = null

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
    shell.openExternal(details.url)
    return { action: 'deny' }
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

function registerIpc(): void {
  ipcMain.handle('app:getDefaultDownloadDir', () => app.getPath('downloads'))

  ipcMain.handle('env:check', () => checkEnvironment())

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
      const message =
        err instanceof Error
          ? err.message.includes('ENOENT')
            ? 'yt-dlp was not found on PATH.'
            : err.message
          : String(err)
      return { ok: false, error: message.split('\n').slice(-3).join('\n') }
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
      onError: (message) => {
        jobs.delete(jobId)
        send('download:event', { jobId, type: 'error', message })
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

app.whenReady().then(() => {
  // Point the engine at the bundled binaries (falls back to PATH in dev).
  const bins = resolveBinaries()
  setBinaries({ ytdlp: bins.ytdlp, ffmpeg: bins.ffmpeg })

  registerIpc()
  createWindow()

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
  for (const job of jobs.values()) job.cancel()
  jobs.clear()
})
