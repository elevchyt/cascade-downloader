import { spawn, execFile, type ChildProcess } from 'child_process'
import { promisify } from 'util'
import { binaryPath, childEnv, engineDir, managedInstallSupported } from './engine'
import { signInReason, toReport, type ErrorReport } from './errors'
import { log } from './logger'
import { RouteFinder } from './route'

const execFileAsync = promisify(execFile)

export type DownloadMode = 'video' | 'audio'
export type VideoContainer = 'mp4' | 'mkv' | 'webm'
export type AudioFormat = 'mp3' | 'vorbis' | 'opus' | 'wav' | 'flac'

export type AudioBitDepth = '16' | '24' | '32'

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
  // wav / flac only
  audioBitDepth: AudioBitDepth
  // playlist
  downloadPlaylist: boolean
  embedMetadata: boolean
}

/** Arguments shared by every yt-dlp call. */
function baseArgs(): string[] {
  // A personal yt-dlp config could change formats or output paths under us.
  const args = ['--ignore-config']
  if (managedInstallSupported) {
    args.push('--ffmpeg-location', engineDir(), '--js-runtimes', `deno:${binaryPath('deno')}`)
  }
  return args
}

function ytThumb(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}

/** Fetch metadata for a URL (single video or playlist) without downloading. */
export async function getInfo(url: string): Promise<VideoInfo> {
  const route = new RouteFinder(url)
  for (;;) {
    try {
      const info = await readInfo(url, route.args())
      route.succeeded()
      return info
    } catch (err) {
      const output = (err as { stderr?: string }).stderr?.trim()
      if (!output) throw err
      const error = route.failed(output)
      if (error !== null) throw new Error(error)
    }
  }
}

async function readInfo(url: string, routeArgs: string[]): Promise<VideoInfo> {
  const args = [...baseArgs(), ...routeArgs, '-J', '--flat-playlist', '--no-warnings', '--', url]
  const { stdout } = await execFileAsync(binaryPath('yt-dlp'), args, {
    timeout: 90000,
    env: childEnv(),
    windowsHide: true,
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
    // By codec, not extension: YouTube also serves AV1 as .mp4, which older players
    // cannot open. Other codecs are only a fallback for videos without H.264.
    const h264 = `${h}[vcodec~='^(avc|h264)']`
    return (
      `bestvideo${h264}+bestaudio[ext=m4a]/bestvideo${h264}+bestaudio/best${h264}/` +
      `bestvideo${h}+bestaudio[ext=m4a]/bestvideo${h}+bestaudio/best${h}/best`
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

/** ffmpeg output options that set the bit depth of a lossless file. */
function losslessArgs(format: 'wav' | 'flac', depth: AudioBitDepth): string {
  if (format === 'wav') {
    return `-c:a ${{ '16': 'pcm_s16le', '24': 'pcm_s24le', '32': 'pcm_f32le' }[depth]}`
  }
  // ffmpeg has no 24-bit sample format: FLAC stores 24 bits out of s32.
  return depth === '16' ? '-c:a flac -sample_fmt s16' : '-c:a flac -sample_fmt s32'
}

export function buildArgs(opts: DownloadOptions, routeArgs: string[] = []): string[] {
  const args: string[] = [
    ...baseArgs(),
    ...routeArgs,
    '--newline',
    '--no-mtime',
    '--progress-template',
    buildProgressTemplate()
  ]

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

  // Cover art / thumbnails are never downloaded or embedded.
  args.push('--no-embed-thumbnail', '--no-write-thumbnail')

  if (opts.mode === 'audio') {
    args.push('-x', '--audio-format', opts.audioFormat)
    if (opts.audioFormat === 'wav' || opts.audioFormat === 'flac') {
      args.push(
        '--postprocessor-args',
        `ExtractAudio:${losslessArgs(opts.audioFormat, opts.audioBitDepth)}`
      )
    } else {
      // yt-dlp: 0 (best VBR) .. 10, or a bitrate like 192K
      args.push('--audio-quality', opts.audioBitrate === 'best' ? '0' : `${opts.audioBitrate}K`)
    }
  } else {
    args.push('-f', videoFormatSelector(opts.container, opts.videoQuality))
    args.push('--merge-output-format', opts.container)
    args.push('--remux-video', opts.container)
  }

  args.push('--', opts.url)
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
  onError: (error: ErrorReport) => void
}

export interface RunningDownload {
  cancel: () => void
}

function parseNumber(v: string): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function startDownload(opts: DownloadOptions, cb: DownloadCallbacks): RunningDownload {
  const isWin = process.platform === 'win32'
  const route = new RouteFinder(opts.url)
  let child: ChildProcess
  let cancelled = false
  let settled = false
  let stderrBuf = ''
  let finishedItems = 0

  const handleLine = (raw: string): void => {
    const line = raw.trimEnd()
    if (!line) return

    if (line.startsWith(PROG)) {
      const parts = line.split('||')
      // parts: [PROG, percent, speed, eta, downloaded, total, plIndex, plCount, title]
      const percent = parseFloat((parts[1] ?? '').replace('%', '').trim()) || 0
      if (percent >= 100) finishedItems++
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
    else if (line.includes('[Metadata]')) cb.onStage('Writing metadata')
    else if (/Downloading item \d+ of \d+/.test(line)) cb.onStage(line.split(']').pop()?.trim() ?? line)

    cb.onLog(line)
  }

  const fail = (err: unknown): void => {
    if (settled || cancelled) return
    settled = true
    log.error(`Download failed: ${opts.url}\n${err instanceof Error ? err.message : err}`)
    cb.onError(toReport(err, `Download failed: ${opts.url}`))
  }

  const run = (): void => {
    let stdoutBuf = ''
    stderrBuf = ''
    const proc = spawn(binaryPath('yt-dlp'), buildArgs(opts, route.args()), {
      windowsHide: true,
      env: childEnv(),
      // Own process group, so cancelling also stops the ffmpeg it started.
      detached: !isWin
    })
    child = proc

    proc.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString()
      const lines = stdoutBuf.split(/\r?\n/)
      stdoutBuf = lines.pop() ?? ''
      for (const l of lines) handleLine(l)
    })

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stderrBuf += text
      for (const l of text.split(/\r?\n/)) {
        if (l.trim()) cb.onLog(l.trim())
      }
    })

    proc.on('error', fail)

    proc.on('close', (code) => {
      if (stdoutBuf.trim()) handleLine(stdoutBuf)
      // Stopped by the user — the renderer already shows "Cancelled".
      if (cancelled || settled) return
      if (code === 0) {
        settled = true
        route.succeeded()
        cb.onDone(0)
        return
      }
      const output = route.failed(stderrBuf.trim() || `yt-dlp exited with code ${code}`)
      if (output === null) {
        cb.onStage('YouTube refused, trying another way…')
        // Playlist videos that are already on disk are skipped.
        run()
        return
      }
      const skipped = output.split(/\r?\n/).filter((l) => l.startsWith('ERROR:')).length
      // With --ignore-errors the rest of the playlist has been downloaded.
      if (opts.downloadPlaylist && finishedItems > 0 && skipped > 0) {
        settled = true
        log.warn(`Playlist finished with errors: ${opts.url}\n${output}`)
        cb.onError({
          message: `Finished, but ${skipped} playlist ${skipped === 1 ? 'video' : 'videos'} could not be downloaded.`,
          details: toReport(output, `Playlist: ${opts.url}`).details,
          needsSignIn: signInReason(output) !== null
        })
        return
      }
      fail(output)
    })
  }
  run()

  return {
    cancel: (): void => {
      cancelled = true
      if (!child.pid) return
      if (isWin) {
        // Kill the whole tree so ffmpeg children die too.
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
      } else {
        try {
          process.kill(-child.pid, 'SIGTERM')
        } catch {
          // Already gone.
        }
      }
    }
  }
}
