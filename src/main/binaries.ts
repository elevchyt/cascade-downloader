import { app } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'

const isWin = process.platform === 'win32'
const exe = (name: string): string => (isWin ? `${name}.exe` : name)

/**
 * Directory that holds the bundled yt-dlp / ffmpeg / ffprobe binaries.
 * - Packaged app:   <resources>/bin       (electron-builder extraResources)
 * - Dev / unpacked: <projectRoot>/resources/bin  (`pnpm fetch:bin`)
 */
function binDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'bin')
    : join(app.getAppPath(), 'resources', 'bin')
}

export interface ResolvedBinaries {
  ytdlp: string
  ffmpeg: string
  /** Whether each binary was found bundled (vs. falling back to PATH). */
  bundled: { ytdlp: boolean; ffmpeg: boolean }
}

/**
 * Prefer the bundled binary; fall back to the bare command name so a
 * developer machine that has yt-dlp / ffmpeg on PATH still works without
 * running `pnpm fetch:bin`. End users always get the bundled copies.
 */
export function resolveBinaries(): ResolvedBinaries {
  const dir = binDir()
  const ytdlpPath = join(dir, exe('yt-dlp'))
  const ffmpegPath = join(dir, exe('ffmpeg'))
  const hasYtdlp = existsSync(ytdlpPath)
  const hasFfmpeg = existsSync(ffmpegPath)
  return {
    ytdlp: hasYtdlp ? ytdlpPath : 'yt-dlp',
    ffmpeg: hasFfmpeg ? ffmpegPath : 'ffmpeg',
    bundled: { ytdlp: hasYtdlp, ffmpeg: hasFfmpeg }
  }
}
