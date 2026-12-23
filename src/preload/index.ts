import { contextBridge, ipcRenderer } from 'electron'

export interface VideoInfo {
  url: string
  id: string
  title: string
  uploader: string
  thumbnail: string | null
  duration: number
  isPlaylist: boolean
  playlistCount: number
}

export interface DownloadOptions {
  url: string
  outputDir: string
  mode: 'video' | 'audio'
  container: 'mp4' | 'mkv' | 'webm'
  videoQuality: string
  audioFormat: 'mp3' | 'vorbis' | 'opus' | 'wav' | 'flac'
  audioBitrate: string
  audioBitDepth: '16' | '24' | '32'
  downloadPlaylist: boolean
  embedMetadata: boolean
}

export type DownloadEvent =
  | {
      jobId: string
      type: 'progress'
      percent: number
      speed: string
      eta: string
      downloaded: number
      total: number
      playlistIndex: number
      playlistCount: number
      title: string
    }
  | { jobId: string; type: 'stage'; stage: string }
  | { jobId: string; type: 'log'; line: string }
  | { jobId: string; type: 'done' }
  | { jobId: string; type: 'error'; error: ErrorReport }

export interface ErrorReport {
  message: string
  details: string
  needsSignIn?: boolean
}

export interface SignInState {
  browser: string | null
  available: { id: string; label: string }[]
}

export type ComponentKey = 'yt-dlp' | 'ffmpeg' | 'deno'

export interface EngineStatus {
  ready: boolean
  canInstall: boolean
  components: { key: ComponentKey; version: string | null; approxBytes: number }[]
}

export interface EngineProgress {
  component: ComponentKey
  phase: 'download' | 'verify' | 'extract' | 'done' | 'error'
  received: number
  total: number
}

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

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: unknown, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  getDefaultDownloadDir: (): Promise<string> => ipcRenderer.invoke('app:getDefaultDownloadDir'),
  checkEngine: (): Promise<EngineStatus> => ipcRenderer.invoke('engine:check'),
  installEngine: (): Promise<{ ok: boolean; error?: ErrorReport }> =>
    ipcRenderer.invoke('engine:install'),
  updateEngine: (): Promise<boolean> => ipcRenderer.invoke('engine:update'),
  onEngineProgress: (cb: (p: EngineProgress) => void) => subscribe('engine:progress', cb),
  getSignIn: (): Promise<SignInState> => ipcRenderer.invoke('signin:get'),
  setSignIn: (browser: string | null): Promise<SignInState> =>
    ipcRenderer.invoke('signin:set', browser),
  getUpdate: (): Promise<UpdateState> => ipcRenderer.invoke('updater:get'),
  downloadUpdate: (): Promise<void> => ipcRenderer.invoke('updater:download'),
  installUpdate: (): Promise<void> => ipcRenderer.invoke('updater:install'),
  openReleases: (): Promise<void> => ipcRenderer.invoke('updater:openReleases'),
  onUpdate: (cb: (s: UpdateState) => void) => subscribe('updater:state', cb),
  onAppError: (cb: (e: ErrorReport) => void) => subscribe('app:error', cb),
  copyReport: (report: ErrorReport): Promise<void> => ipcRenderer.invoke('report:copy', report),
  openLog: (): Promise<void> => ipcRenderer.invoke('report:openLog'),
  reportIssue: (report: ErrorReport): Promise<void> => ipcRenderer.invoke('report:issue', report),
  logError: (details: string): void => ipcRenderer.send('report:renderer', details),
  selectFolder: (current?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:selectFolder', current),
  getInfo: (url: string): Promise<{ ok: boolean; info?: VideoInfo; error?: ErrorReport }> =>
    ipcRenderer.invoke('ytdlp:getInfo', url),
  startDownload: (jobId: string, options: DownloadOptions): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('ytdlp:start', jobId, options),
  cancelDownload: (jobId: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('ytdlp:cancel', jobId),
  openFolder: (path: string): Promise<string> => ipcRenderer.invoke('shell:openFolder', path),
  showItem: (path: string): Promise<void> => ipcRenderer.invoke('shell:showItem', path),
  onDownloadEvent: (cb: (event: DownloadEvent) => void) => subscribe('download:event', cb)
}

export type CascadeApi = typeof api

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('cascade', api)
} else {
  // @ts-ignore fallback when context isolation is disabled
  window.cascade = api
}
