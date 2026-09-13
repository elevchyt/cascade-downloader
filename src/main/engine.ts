import { app } from 'electron'
import { createWriteStream, existsSync, promises as fsp } from 'fs'
import { join } from 'path'
import { get } from 'https'
import { execFile } from 'child_process'
import { promisify } from 'util'
import extract from 'extract-zip'

const execFileAsync = promisify(execFile)

const isWin = process.platform === 'win32'
const isLinux = process.platform === 'linux'
const linuxArch = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x64' : null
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

/** Managed install requires prebuilt binaries we know how to fetch + unpack. */
export const managedInstallSupported = isWin || (isLinux && linuxArch !== null)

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

const YT_DLP_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/'

// Per-platform download sources. Windows: yt-dlp.exe + the gyan.dev "essentials"
// zip (~109 MB). Linux: the standalone yt-dlp_linux build (no Python required) +
// John Van Sickle's static ffmpeg tarball (~40 MB). Both ffmpeg builds include
// libmp3lame / libopus / libvorbis (everything our audio conversions need) and
// ffmpeg + ffprobe.
const SOURCES = isWin
  ? {
      ytdlp: YT_DLP_BASE + 'yt-dlp.exe',
      ffmpeg: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
    }
  : {
      ytdlp: YT_DLP_BASE + (linuxArch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux'),
      ffmpeg: `https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-${linuxArch === 'arm64' ? 'arm64' : 'amd64'}-static.tar.xz`
    }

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
 * Download the media engine into app-data. Windows and Linux (x64 / arm64) only;
 * other platforms fall back to PATH and never reach here.
 */
export async function installEngine(onProgress: ProgressFn): Promise<void> {
  if (!managedInstallSupported) {
    throw new Error('Automatic engine install is only supported on Windows and Linux.')
  }
  const dir = engineDir()
  await fsp.mkdir(dir, { recursive: true })

  // 1) yt-dlp — a single self-contained executable (no Python required).
  const ytTmp = join(dir, 'yt-dlp.download')
  await download(SOURCES.ytdlp, ytTmp, (received, total) =>
    onProgress({ component: 'yt-dlp', phase: 'download', received, total })
  )
  await fsp.rename(ytTmp, enginePaths.ytdlp)
  if (!isWin) await fsp.chmod(enginePaths.ytdlp, 0o755)
  onProgress({ component: 'yt-dlp', phase: 'done', received: 1, total: 1 })

  // 2) ffmpeg + ffprobe — shipped as an archive we extract (zip on Windows,
  // tar.xz on Linux, unpacked with the system tar).
  const archivePath = join(dir, isWin ? 'ffmpeg.zip' : 'ffmpeg.tar.xz')
  await download(SOURCES.ffmpeg, archivePath, (received, total) =>
    onProgress({ component: 'ffmpeg', phase: 'download', received, total })
  )
  onProgress({ component: 'ffmpeg', phase: 'extract', received: 0, total: 1 })

  const extractDir = join(dir, '_ffmpeg_extract')
  await fsp.rm(extractDir, { recursive: true, force: true })
  if (isWin) {
    await extract(archivePath, { dir: extractDir })
  } else {
    await fsp.mkdir(extractDir, { recursive: true })
    await execFileAsync('tar', ['-xJf', archivePath, '-C', extractDir])
  }

  const ffmpegSrc = await findFile(extractDir, exe('ffmpeg'))
  const ffprobeSrc = await findFile(extractDir, exe('ffprobe'))
  if (!ffmpegSrc) throw new Error('ffmpeg executable not found in downloaded archive.')
  await fsp.copyFile(ffmpegSrc, enginePaths.ffmpeg)
  if (ffprobeSrc) await fsp.copyFile(ffprobeSrc, enginePaths.ffprobe)
  if (!isWin) {
    await fsp.chmod(enginePaths.ffmpeg, 0o755)
    if (ffprobeSrc) await fsp.chmod(enginePaths.ffprobe, 0o755)
  }

  // Cleanup temp artifacts.
  await fsp.rm(extractDir, { recursive: true, force: true })
  await fsp.rm(archivePath, { force: true })
  onProgress({ component: 'ffmpeg', phase: 'done', received: 1, total: 1 })
}
