import { app } from 'electron'
import { createWriteStream, existsSync, promises as fsp } from 'fs'
import { join } from 'path'
import { get } from 'https'
import extract from 'extract-zip'

const isWin = process.platform === 'win32'
const exe = (name: string): string => (isWin ? `${name}.exe` : name)

/** The managed engine lives in the user's writable app-data folder. */
export function engineDir(): string {
  return join(app.getPath('userData'), 'bin')
}

export const enginePaths = {
  get ytdlp(): string {
    return join(engineDir(), exe('yt-dlp'))
  },
  get ffmpeg(): string {
    return join(engineDir(), exe('ffmpeg'))
  },
  get ffprobe(): string {
    return join(engineDir(), exe('ffprobe'))
  }
}

/** Managed install requires Windows binaries we know how to fetch + unpack. */
export const managedInstallSupported = isWin

export interface ResolvedBinaries {
  ytdlp: string
  ffmpeg: string
  /** True when resolved to the managed copies (vs. a PATH fallback). */
  managed: boolean
}

/**
 * Prefer the managed copies in app-data; fall back to the bare command name so
 * a developer machine with yt-dlp / ffmpeg on PATH works with no download.
 */
export function resolveBinaries(): ResolvedBinaries {
  const hasYtdlp = existsSync(enginePaths.ytdlp)
  const hasFfmpeg = existsSync(enginePaths.ffmpeg)
  const managed = hasYtdlp && hasFfmpeg
  return {
    ytdlp: hasYtdlp ? enginePaths.ytdlp : 'yt-dlp',
    ffmpeg: hasFfmpeg ? enginePaths.ffmpeg : 'ffmpeg',
    managed
  }
}

/** Whether both managed binaries are present on disk. */
export function isManagedInstalled(): boolean {
  return existsSync(enginePaths.ytdlp) && existsSync(enginePaths.ffmpeg)
}

const YT_DLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
// gyan.dev "essentials" build: ~109 MB, includes libmp3lame / libopus / libvorbis
// (everything our audio conversions need) and ffmpeg + ffprobe.
const FFMPEG_ZIP_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'

export interface InstallProgress {
  component: 'yt-dlp' | 'ffmpeg'
  phase: 'download' | 'extract' | 'done'
  received: number
  total: number
}

type ProgressFn = (p: InstallProgress) => void

function download(url: string, dest: string, onProgress: (received: number, total: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const file = createWriteStream(dest)
    const request = (u: string, redirects = 0): void => {
      if (redirects > 6) {
        reject(new Error('Too many redirects'))
        return
      }
      get(u, { headers: { 'User-Agent': 'cascade-downloader' } }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume()
          request(res.headers.location, redirects + 1)
          return
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} while downloading ${u}`))
          return
        }
        const total = Number(res.headers['content-length'] || 0)
        let received = 0
        res.on('data', (chunk: Buffer) => {
          received += chunk.length
          onProgress(received, total)
        })
        res.pipe(file)
        file.on('finish', () => file.close(() => resolve()))
      }).on('error', (err) => {
        file.close()
        reject(err)
      })
    }
    request(url)
  })
}

/** Recursively find a file by exact name under a directory. */
async function findFile(dir: string, name: string): Promise<string | null> {
  const entries = await fsp.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const found = await findFile(full, name)
      if (found) return found
    } else if (entry.name.toLowerCase() === name.toLowerCase()) {
      return full
    }
  }
  return null
}

/**
 * Download the media engine into app-data. Windows only (the managed path);
 * other platforms fall back to PATH and never reach here.
 */
export async function installEngine(onProgress: ProgressFn): Promise<void> {
  if (!managedInstallSupported) {
    throw new Error('Automatic engine install is only supported on Windows.')
  }
  const dir = engineDir()
  await fsp.mkdir(dir, { recursive: true })

  // 1) yt-dlp — a single self-contained executable (no Python required).
  const ytTmp = join(dir, 'yt-dlp.download')
  await download(YT_DLP_URL, ytTmp, (received, total) =>
    onProgress({ component: 'yt-dlp', phase: 'download', received, total })
  )
  await fsp.rename(ytTmp, enginePaths.ytdlp)
  onProgress({ component: 'yt-dlp', phase: 'done', received: 1, total: 1 })

  // 2) ffmpeg + ffprobe — shipped as a zip we extract.
  const zipPath = join(dir, 'ffmpeg.zip')
  await download(FFMPEG_ZIP_URL, zipPath, (received, total) =>
    onProgress({ component: 'ffmpeg', phase: 'download', received, total })
  )
  onProgress({ component: 'ffmpeg', phase: 'extract', received: 0, total: 1 })

  const extractDir = join(dir, '_ffmpeg_extract')
  await fsp.rm(extractDir, { recursive: true, force: true })
  await extract(zipPath, { dir: extractDir })

  const ffmpegSrc = await findFile(extractDir, exe('ffmpeg'))
  const ffprobeSrc = await findFile(extractDir, exe('ffprobe'))
  if (!ffmpegSrc) throw new Error('ffmpeg executable not found in downloaded archive.')
  await fsp.copyFile(ffmpegSrc, enginePaths.ffmpeg)
  if (ffprobeSrc) await fsp.copyFile(ffprobeSrc, enginePaths.ffprobe)

  // Cleanup temp artifacts.
  await fsp.rm(extractDir, { recursive: true, force: true })
  await fsp.rm(zipPath, { force: true })
  onProgress({ component: 'ffmpeg', phase: 'done', received: 1, total: 1 })
}
