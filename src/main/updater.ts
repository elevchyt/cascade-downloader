import { app, shell } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import { log } from './logger'
import { toReport, type ErrorReport } from './errors'

const RELEASES_URL = 'https://github.com/elevchyt/cascade-downloader/releases/latest'

export interface UpdateState {
  phase: 'none' | 'available' | 'downloading' | 'downloaded' | 'installing' | 'error'
  currentVersion: string
  version: string
  notes: string
  percent: number
  received: number
  total: number
  bytesPerSecond: number
  error: ErrorReport | null
}

let state: UpdateState = {
  phase: 'none',
  currentVersion: '',
  version: '',
  notes: '',
  percent: 0,
  received: 0,
  total: 0,
  bytesPerSecond: 0,
  error: null
}

let notify: (s: UpdateState) => void = () => {}

function set(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch }
  notify(state)
}

/** GitHub serves release notes as HTML; show them as plain text. */
function plainNotes(notes: UpdateInfo['releaseNotes']): string {
  const html = Array.isArray(notes) ? notes.map((n) => n.note ?? '').join('\n') : (notes ?? '')
  return html
    .replace(/<li[^>]*>\s*/gi, '• ')
    .replace(/<\/(p|h\d|li|ul|ol|pre|div)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n\s*\n+/g, '\n')
    .trim()
}

export function initUpdater(onState: (s: UpdateState) => void): void {
  notify = onState
  state.currentVersion = app.getVersion()
  autoUpdater.logger = log
  // Nothing is downloaded or installed until the user says so.
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false

  autoUpdater.on('update-available', (info) =>
    set({ phase: 'available', version: info.version, notes: plainNotes(info.releaseNotes) })
  )
  autoUpdater.on('download-progress', (p) =>
    set({
      phase: 'downloading',
      percent: p.percent,
      received: p.transferred,
      total: p.total,
      bytesPerSecond: p.bytesPerSecond
    })
  )
  autoUpdater.on('update-downloaded', () => set({ phase: 'downloaded', percent: 100 }))
  autoUpdater.on('error', (err) => {
    // A failed check at launch is only logged: the app works fine without it.
    if (state.phase === 'none') log.warn('Update check failed:', err)
    else set({ phase: 'error', error: toReport(err, `Update to ${state.version} failed`) })
  })
}

export const getUpdateState = (): UpdateState => state

export async function checkForUpdate(): Promise<void> {
  if (!app.isPackaged) return
  // Failures are reported through the 'error' event.
  await autoUpdater.checkForUpdates().catch(() => {})
}

export async function downloadUpdate(): Promise<void> {
  if (state.phase !== 'available' && state.phase !== 'error') return
  set({ phase: 'downloading', percent: 0, received: 0, total: 0, bytesPerSecond: 0, error: null })
  await autoUpdater.downloadUpdate().catch(() => {})
}

export function installUpdate(): void {
  if (state.phase !== 'downloaded') return
  set({ phase: 'installing' })
  log.info(`Installing update ${state.version}`)
  // The updater relaunches without our arguments; keep the sandbox choice (Linux AppImage).
  if (app.commandLine.hasSwitch('no-sandbox')) process.env.ELECTRON_DISABLE_SANDBOX = '1'
  try {
    autoUpdater.quitAndInstall(false, true)
  } catch (err) {
    log.error('Installing the update failed:', err)
    set({ phase: 'error', error: toReport(err, `Installing ${state.version} failed`) })
  }
}

export const openReleases = (): Promise<void> => shell.openExternal(RELEASES_URL)
