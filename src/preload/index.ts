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
  audioFormat: 'mp3' | 'vorbis' | 'opus'
  audioBitrate: string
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
  | { jobId: string; type: 'error'; message: string }

export interface EngineStatus {
  ready: boolean
  ytdlp: string | null
  ffmpeg: string | null
  managedInstalled: boolean
  canInstall: boolean
}

export interface EngineProgress {
  component: 'yt-dlp' | 'ffmpeg'
  phase: 'download' | 'extract' | 'done'
  received: number
  total: number
}

const api = {
  getDefaultDownloadDir: (): Promise<string> => ipcRenderer.invoke('app:getDefaultDownloadDir'),
  checkEnv: (): Promise<{ ytdlp: string | null; ffmpeg: string | null }> =>
    ipcRenderer.invoke('env:check'),
  checkEngine: (): Promise<EngineStatus> => ipcRenderer.invoke('engine:check'),
  installEngine: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('engine:install'),
  onEngineProgress: (cb: (p: EngineProgress) => void): (() => void) => {
    const listener = (_e: unknown, payload: EngineProgress): void => cb(payload)
    ipcRenderer.on('engine:progress', listener)
    return () => ipcRenderer.removeListener('engine:progress', listener)
  },
  selectFolder: (current?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:selectFolder', current),
  getInfo: (url: string): Promise<{ ok: boolean; info?: VideoInfo; error?: string }> =>
    ipcRenderer.invoke('ytdlp:getInfo', url),
  startDownload: (jobId: string, options: DownloadOptions): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('ytdlp:start', jobId, options),
  cancelDownload: (jobId: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('ytdlp:cancel', jobId),
  openFolder: (path: string): Promise<string> => ipcRenderer.invoke('shell:openFolder', path),
  showItem: (path: string): Promise<void> => ipcRenderer.invoke('shell:showItem', path),
  onDownloadEvent: (cb: (event: DownloadEvent) => void): (() => void) => {
    const listener = (_e: unknown, payload: DownloadEvent): void => cb(payload)
    ipcRenderer.on('download:event', listener)
    return () => ipcRenderer.removeListener('download:event', listener)
  }
}

export type CascadeApi = typeof api

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('cascade', api)
} else {
  // @ts-ignore fallback when context isolation is disabled
  window.cascade = api
}
