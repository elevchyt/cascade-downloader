import { spawn, execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

/**
 * Resolved binary names. yt-dlp and ffmpeg are expected on PATH (the common
 * Windows / macOS / Linux install case). These can be overridden at runtime.
 */
let YT_DLP_BIN = 'yt-dlp'
let FFMPEG_BIN = 'ffmpeg'

export function setBinaries(opts: { ytdlp?: string; ffmpeg?: string }): void {
  if (opts.ytdlp) YT_DLP_BIN = opts.ytdlp
  if (opts.ffmpeg) FFMPEG_BIN = opts.ffmpeg
}

function ffmpegDir(): string {
  // yt-dlp wants the *directory* containing ffmpeg, not the binary itself.
  const idx = Math.max(FFMPEG_BIN.lastIndexOf('/'), FFMPEG_BIN.lastIndexOf('\\'))
  return idx > 0 ? FFMPEG_BIN.slice(0, idx) : ''
}

export type DownloadMode = 'video' | 'audio'
export type VideoContainer = 'mp4' | 'mkv' | 'webm'
export type AudioFormat = 'mp3' | 'vorbis' | 'opus'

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
  mode: DownloadMode
  // video
  container: VideoContainer
  // 'best' or a max height like '1080'
  videoQuality: string
  // audio
  audioFormat: AudioFormat
  // 'best' or a bitrate like '320'
  audioBitrate: string
  // playlist
  downloadPlaylist: boolean
  embedThumbnail: boolean
  embedMetadata: boolean
}

export interface EnvStatus {
  ytdlp: string | null
  ffmpeg: string | null
}

export async function checkEnvironment(): Promise<EnvStatus> {
  const status: EnvStatus = { ytdlp: null, ffmpeg: null }
  try {
    const { stdout } = await execFileAsync(YT_DLP_BIN, ['--version'], { timeout: 15000 })
    status.ytdlp = stdout.trim()
  } catch {
    status.ytdlp = null
  }
  try {
    const { stdout } = await execFileAsync(FFMPEG_BIN, ['-version'], { timeout: 15000 })
    status.ffmpeg = stdout.split('\n')[0]?.trim() ?? 'ffmpeg'
  } catch {
    status.ffmpeg = null
  }
  return status
}

function ytThumb(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}

/** Fetch metadata for a URL (single video or playlist) without downloading. */
export async function getInfo(url: string): Promise<VideoInfo> {
  const args = ['-J', '--flat-playlist', '--no-warnings', url]
  const { stdout } = await execFileAsync(YT_DLP_BIN, args, {
    timeout: 60000,
    maxBuffer: 1024 * 1024 * 64
  })
  const data = JSON.parse(stdout)

  if (data._type === 'playlist') {
    const entries: any[] = Array.isArray(data.entries) ? data.entries : []
    const first = entries[0] ?? {}
    const thumb =
      (Array.isArray(data.thumbnails) && data.thumbnails.at(-1)?.url) ||
      (first.id ? ytThumb(first.id) : null)
    return {
      url,
      id: data.id ?? '',
      title: data.title ?? 'Untitled playlist',
      uploader: data.uploader ?? data.channel ?? '',
      thumbnail: thumb,
      duration: 0,
      isPlaylist: true,
      playlistCount: data.playlist_count ?? entries.length
    }
  }

  const thumb =
    data.thumbnail ||
    (Array.isArray(data.thumbnails) && data.thumbnails.at(-1)?.url) ||
    (data.id ? ytThumb(data.id) : null)
  return {
    url,
    id: data.id ?? '',
    title: data.title ?? 'Untitled',
    uploader: data.uploader ?? data.channel ?? '',
    thumbnail: thumb,
    duration: data.duration ?? 0,
    isPlaylist: false,
    playlistCount: 1
  }
}

const PROG = '[CASCADE]'

function buildProgressTemplate(): string {
  // Pipe-delimited, easy to split on the renderer side.
  return (
    `${PROG}||%(progress._percent_str)s||%(progress._speed_str)s||` +
    `%(progress._eta_str)s||%(progress.downloaded_bytes)s||%(progress.total_bytes)s||` +
    `%(info.playlist_index)s||%(info.n_entries)s||%(info.title)s`
  )
}

function videoFormatSelector(container: VideoContainer, quality: string): string {
  const h = quality === 'best' ? '' : `[height<=${quality}]`
  if (container === 'mp4') {
    return (
      `bestvideo${h}[ext=mp4]+bestaudio[ext=m4a]/` +
      `bestvideo${h}[vcodec^=avc]+bestaudio/` +
      `bestvideo${h}+bestaudio/best${h}/best`
    )
  }
  if (container === 'webm') {
    return (
      `bestvideo${h}[ext=webm]+bestaudio[ext=webm]/` +
      `bestvideo${h}+bestaudio/best${h}/best`
    )
  }
  // mkv accepts anything
  return `bestvideo${h}+bestaudio/best${h}/best`
}

export function buildArgs(opts: DownloadOptions): string[] {
  const args: string[] = ['--newline', '--no-mtime', '--progress-template', buildProgressTemplate()]

  const dir = ffmpegDir()
  if (dir) args.push('--ffmpeg-location', dir)

  // Output template — playlists get their own subfolder.
  const template = opts.downloadPlaylist
    ? '%(playlist_title)s/%(playlist_index)03d - %(title).150B [%(id)s].%(ext)s'
    : '%(title).180B [%(id)s].%(ext)s'
  args.push('-o', template)
  args.push('-P', opts.outputDir)

  args.push(opts.downloadPlaylist ? '--yes-playlist' : '--no-playlist')
  if (opts.downloadPlaylist) {
    args.push('--no-abort-on-error', '--ignore-errors')
  }

  if (opts.embedMetadata) args.push('--embed-metadata')

  if (opts.mode === 'audio') {
    args.push('-x', '--audio-format', opts.audioFormat)
    // yt-dlp: 0 (best VBR) .. 10, or a bitrate like 192K
    args.push('--audio-quality', opts.audioBitrate === 'best' ? '0' : `${opts.audioBitrate}K`)
    // Thumbnail embedding is reliable for mp3/opus.
    if (opts.embedThumbnail && (opts.audioFormat === 'mp3' || opts.audioFormat === 'opus')) {
      args.push('--embed-thumbnail')
    }
  } else {
    args.push('-f', videoFormatSelector(opts.container, opts.videoQuality))
    args.push('--merge-output-format', opts.container)
    args.push('--remux-video', opts.container)
    if (opts.embedThumbnail) args.push('--embed-thumbnail')
  }

  args.push(opts.url)
  return args
}

export interface DownloadCallbacks {
  onProgress: (p: {
    percent: number
    speed: string
    eta: string
    downloaded: number
    total: number
    playlistIndex: number
    playlistCount: number
    title: string
  }) => void
  onStage: (stage: string) => void
  onLog: (line: string) => void
  onDone: (code: number) => void
  onError: (message: string) => void
}

export interface RunningDownload {
  cancel: () => void
}

function parseNumber(v: string): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function startDownload(opts: DownloadOptions, cb: DownloadCallbacks): RunningDownload {
  const args = buildArgs(opts)
  const child = spawn(YT_DLP_BIN, args, { windowsHide: true })

  let stderrBuf = ''

  const handleLine = (raw: string): void => {
    const line = raw.trimEnd()
    if (!line) return

    if (line.startsWith(PROG)) {
      const parts = line.split('||')
      // parts: [PROG, percent, speed, eta, downloaded, total, plIndex, plCount, title]
      const percent = parseFloat((parts[1] ?? '').replace('%', '').trim()) || 0
      cb.onProgress({
        percent,
        speed: (parts[2] ?? '').trim(),
        eta: (parts[3] ?? '').trim(),
        downloaded: parseNumber((parts[4] ?? '').trim()),
        total: parseNumber((parts[5] ?? '').trim()),
        playlistIndex: parseNumber((parts[6] ?? '').trim()),
        playlistCount: parseNumber((parts[7] ?? '').trim()),
        title: (parts.slice(8).join('||') ?? '').trim()
      })
      return
    }

    if (line.includes('[ExtractAudio]')) cb.onStage('Converting audio')
    else if (line.includes('[Merger]')) cb.onStage('Merging streams')
    else if (line.includes('[VideoRemuxer]') || line.includes('[VideoConvertor]'))
      cb.onStage('Remuxing video')
    else if (line.includes('[EmbedThumbnail]')) cb.onStage('Embedding thumbnail')
    else if (line.includes('[Metadata]')) cb.onStage('Writing metadata')
    else if (/Downloading item \d+ of \d+/.test(line)) cb.onStage(line.split(']').pop()?.trim() ?? line)

    cb.onLog(line)
  }

  let stdoutBuf = ''
  child.stdout.on('data', (chunk: Buffer) => {
    stdoutBuf += chunk.toString()
    const lines = stdoutBuf.split(/\r?\n/)
    stdoutBuf = lines.pop() ?? ''
    for (const l of lines) handleLine(l)
  })

  child.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString()
    stderrBuf += text
    for (const l of text.split(/\r?\n/)) {
      if (l.trim()) cb.onLog(l.trim())
    }
  })

  child.on('error', (err) => {
    cb.onError(
      err.message.includes('ENOENT')
        ? 'yt-dlp was not found. Make sure yt-dlp is installed and on your PATH.'
        : err.message
    )
  })

  child.on('close', (code) => {
    if (stdoutBuf.trim()) handleLine(stdoutBuf)
    if (code === 0) {
      cb.onDone(0)
    } else {
      const tail = stderrBuf.split(/\r?\n/).filter(Boolean).slice(-4).join('\n')
      cb.onError(tail || `yt-dlp exited with code ${code}`)
    }
  })

  return {
    cancel: (): void => {
      if (process.platform === 'win32' && child.pid) {
        // Kill the whole tree so ffmpeg children die too.
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
      } else {
        child.kill('SIGTERM')
      }
    }
  }
}
