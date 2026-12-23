import { app, net } from 'electron'
import { createHash } from 'crypto'
import { createWriteStream, existsSync, promises as fsp } from 'fs'
import { join } from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'
import extract from 'extract-zip'
import { log } from './logger'

const execFileAsync = promisify(execFile)

const isWin = process.platform === 'win32'
const isLinux = process.platform === 'linux'
const isArm = process.arch === 'arm64'
const exe = (name: string): string => (isWin ? `${name}.exe` : name)

export type ComponentKey = 'yt-dlp' | 'ffmpeg' | 'deno'

/** The managed engine lives in the user's writable app-data folder. */
export function engineDir(): string {
  return join(app.getPath('userData'), 'bin')
}

/** Managed install requires prebuilt binaries we know how to fetch + unpack. */
export const managedInstallSupported =
  (isWin && process.arch === 'x64') || (isLinux && (process.arch === 'x64' || isArm))

/**
 * On supported platforms only the managed copies are used. A yt-dlp found on
 * PATH is usually a distro package that is months or years old, and YouTube
 * rejects those, so PATH is only a fallback where we cannot install.
 */
export function binaryPath(name: ComponentKey | 'ffprobe'): string {
  return managedInstallSupported ? join(engineDir(), exe(name)) : name
}

/**
 * Environment for child processes. The AppImage runtime points
 * LD_LIBRARY_PATH at its own bundled libraries, which must not leak into
 * unrelated programs.
 */
export function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  const appDir = env.APPDIR
  if (appDir && env.LD_LIBRARY_PATH) {
    const kept = env.LD_LIBRARY_PATH.split(':').filter((p) => p && !p.startsWith(appDir))
    if (kept.length) env.LD_LIBRARY_PATH = kept.join(':')
    else delete env.LD_LIBRARY_PATH
  }
  return env
}

interface ComponentSpec {
  key: ComponentKey
  url: string
  /** Published SHA-256 for `url`. */
  checksumUrl: string
  archive: 'none' | 'zip' | 'tar.xz'
  binaries: string[]
  versionArg: string
  /** Rough download size, used until the server reports the real one. */
  approxBytes: number
}

const MB = 1024 * 1024
const YT_DLP_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/'
const FFMPEG_LINUX_BASE =
  'https://github.com/yt-dlp/FFmpeg-Builds/releases/latest/download/'
const DENO_BASE = 'https://github.com/denoland/deno/releases/latest/download/'

function spec(): ComponentSpec[] {
  const ytAsset = isWin ? 'yt-dlp.exe' : isArm ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux'
  // The GitHub build for Windows is twice the size of the gyan.dev "essentials" one.
  const ffmpegUrl = isWin
    ? 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
    : `${FFMPEG_LINUX_BASE}ffmpeg-master-latest-${isArm ? 'linuxarm64' : 'linux64'}-gpl.tar.xz`
  const denoUrl =
    DENO_BASE +
    (isWin
      ? 'deno-x86_64-pc-windows-msvc.zip'
      : `deno-${isArm ? 'aarch64' : 'x86_64'}-unknown-linux-gnu.zip`)
  return [
    {
      key: 'yt-dlp',
      url: YT_DLP_BASE + ytAsset,
      checksumUrl: YT_DLP_BASE + 'SHA2-256SUMS',
      archive: 'none',
      binaries: ['yt-dlp'],
      versionArg: '--version',
      approxBytes: (isWin ? 18 : 36) * MB
    },
    {
      key: 'ffmpeg',
      url: ffmpegUrl,
      checksumUrl: isWin ? `${ffmpegUrl}.sha256` : `${FFMPEG_LINUX_BASE}checksums.sha256`,
      archive: isWin ? 'zip' : 'tar.xz',
      binaries: ['ffmpeg', 'ffprobe'],
      versionArg: '-version',
      approxBytes: (isWin ? 109 : isArm ? 52 : 62) * MB
    },
    {
      // yt-dlp needs a JavaScript runtime to solve YouTube's player challenges.
      key: 'deno',
      url: denoUrl,
      checksumUrl: denoUrl + '.sha256sum',
      archive: 'zip',
      binaries: ['deno'],
      versionArg: '--version',
      approxBytes: 42 * MB
    }
  ]
}

export interface ComponentStatus {
  key: ComponentKey
  version: string | null
  approxBytes: number
}

export interface EngineStatus {
  ready: boolean
  canInstall: boolean
  components: ComponentStatus[]
}

async function readVersion(path: string, arg: string): Promise<string> {
  const { stdout } = await execFileAsync(path, [arg], {
    timeout: 60000,
    env: childEnv(),
    windowsHide: true
  })
  return stdout.split('\n')[0].trim()
}

/** Run every component once: a file that exists but does not start counts as missing. */
export async function checkEngine(): Promise<EngineStatus> {
  const components = await Promise.all(
    spec().map(async (c): Promise<ComponentStatus> => {
      let version: string | null = null
      try {
        const versions = await Promise.all(
          c.binaries.map((b) => readVersion(binaryPath(b as ComponentKey), c.versionArg))
        )
        version = versions[0] || c.key
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') log.info(`${c.key} is not installed`)
        else log.warn(`${c.key} does not run:`, err)
      }
      return { key: c.key, version, approxBytes: c.approxBytes }
    })
  )
  return {
    // Without a managed install Deno is optional: yt-dlp still works, with fewer formats.
    ready: components.every(
      (c) => c.version !== null || (c.key === 'deno' && !managedInstallSupported)
    ),
    canInstall: managedInstallSupported,
    components
  }
}

export interface InstallProgress {
  component: ComponentKey
  phase: 'download' | 'verify' | 'extract' | 'done' | 'error'
  received: number
  total: number
}

type ProgressFn = (p: InstallProgress) => void

const STALL_MS = 30000
const ATTEMPTS = 3

/** Fetch with an abort that fires when no data has arrived for STALL_MS. */
async function fetchStream(
  url: string,
  onChunk: (chunk: Uint8Array, total: number) => Promise<void> | void
): Promise<void> {
  const controller = new AbortController()
  let stalled = false
  const abort = (): void => {
    stalled = true
    controller.abort()
  }
  let timer = setTimeout(abort, STALL_MS)
  try {
    // Electron's net uses the system proxy settings and follows redirects.
    const res = await net.fetch(url, { signal: controller.signal, headers: { 'Cache-Control': 'no-cache' } })
    if (!res.ok || !res.body) throw new Error(`HTTP Error ${res.status} while downloading ${url}`)
    const total = Number(res.headers.get('content-length') ?? 0)
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      clearTimeout(timer)
      if (done) return
      await onChunk(value, total)
      timer = setTimeout(abort, STALL_MS)
    }
  } catch (err) {
    if (stalled) throw new Error(`Download timed out: ${url}`)
    throw err
  } finally {
    clearTimeout(timer)
  }
}

async function withRetry<T>(what: string, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run()
    } catch (err) {
      log.warn(`${what}: attempt ${attempt} of ${ATTEMPTS} failed:`, err)
      if (attempt >= ATTEMPTS) throw err
      await new Promise((r) => setTimeout(r, attempt * 1500))
    }
  }
}

async function fetchChecksum(c: ComponentSpec): Promise<string> {
  const chunks: Uint8Array[] = []
  await fetchStream(c.checksumUrl, (chunk) => {
    chunks.push(chunk)
  })
  const text = Buffer.concat(chunks).toString('utf8')
  const asset = c.url.split('/').pop()
  // Multi-file lists are "<hash>  <name>" per line; the others hold a single hash.
  const line = text.split(/\r?\n/).find((l) => l.trim().split(/\s+/)[1] === asset)
  const hash = (line ?? text).match(/\b[a-f0-9]{64}\b/i)
  if (!hash) throw new Error(`No checksum published for ${asset}`)
  return hash[0].toLowerCase()
}

async function download(
  c: ComponentSpec,
  dest: string,
  expected: string,
  onProgress: ProgressFn
): Promise<void> {
  const hash = createHash('sha256')
  const file = createWriteStream(dest)
  // Surfaces through the write callback below; without a listener it would crash the app.
  file.on('error', () => {})
  let received = 0
  let lastReport = 0
  try {
    await fetchStream(c.url, async (chunk, total) => {
      hash.update(chunk)
      received += chunk.length
      await new Promise<void>((resolve, reject) =>
        file.write(chunk, (err) => (err ? reject(err) : resolve()))
      )
      if (Date.now() - lastReport > 100) {
        lastReport = Date.now()
        onProgress({ component: c.key, phase: 'download', received, total })
      }
    })
    await new Promise<void>((resolve, reject) => {
      file.once('error', reject)
      file.end(resolve)
    })
  } finally {
    file.destroy()
  }
  onProgress({ component: c.key, phase: 'verify', received, total: received })
  if (hash.digest('hex') !== expected) {
    throw new Error(`The ${c.key} download is corrupted (checksum mismatch).`)
  }
}

/** Recursively find a file by exact name under a directory. */
async function findFile(dir: string, name: string): Promise<string | null> {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const found = await findFile(full, name)
      if (found) return found
    } else if (entry.isFile() && entry.name.toLowerCase() === name.toLowerCase()) {
      return full
    }
  }
  return null
}

const manifestPath = (): string => join(engineDir(), 'yt-dlp.sha256')

/** Download, verify, unpack and test in a staging folder; only then replace the live files. */
async function installComponent(c: ComponentSpec, onProgress: ProgressFn): Promise<void> {
  const dir = engineDir()
  await fsp.mkdir(dir, { recursive: true })
  const staging = await fsp.mkdtemp(join(dir, '.staging-'))
  try {
    onProgress({ component: c.key, phase: 'download', received: 0, total: c.approxBytes })
    const payload = join(staging, c.archive === 'none' ? exe(c.binaries[0]) : 'archive')
    const checksum = await withRetry(c.key, async () => {
      const expected = await fetchChecksum(c)
      await download(c, payload, expected, onProgress)
      return expected
    })

    let sourceDir = staging
    if (c.archive !== 'none') {
      onProgress({ component: c.key, phase: 'extract', received: 1, total: 1 })
      sourceDir = join(staging, 'unpacked')
      await fsp.mkdir(sourceDir)
      if (c.archive === 'zip') {
        await extract(payload, { dir: sourceDir })
      } else {
        try {
          await execFileAsync('tar', ['-xJf', payload, '-C', sourceDir], { env: childEnv() })
        } catch (err) {
          throw new Error('Could not unpack FFmpeg. Make sure "tar" and "xz" are installed.', {
            cause: err
          })
        }
      }
    }

    const ready: { from: string; to: string }[] = []
    for (const name of c.binaries) {
      const from = await findFile(sourceDir, exe(name))
      if (!from) throw new Error(`${name} was not found in the downloaded archive.`)
      if (!isWin) await fsp.chmod(from, 0o755)
      try {
        await readVersion(from, c.versionArg)
      } catch (err) {
        throw new Error(`${name} was downloaded but does not run on this computer.`, { cause: err })
      }
      ready.push({ from, to: join(dir, exe(name)) })
    }
    for (const { from, to } of ready) await fsp.rename(from, to)
    if (c.key === 'yt-dlp') await fsp.writeFile(manifestPath(), checksum)
    log.info(`Installed ${c.key}`)
    onProgress({ component: c.key, phase: 'done', received: 1, total: 1 })
  } catch (err) {
    onProgress({ component: c.key, phase: 'error', received: 0, total: 0 })
    throw err
  } finally {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {})
  }
}

/** Remove staging folders left behind when the app was killed mid-install. */
export async function cleanStaging(): Promise<void> {
  const dir = engineDir()
  if (!existsSync(dir)) return
  for (const name of await fsp.readdir(dir)) {
    if (!name.startsWith('.staging-')) continue
    const path = join(dir, name)
    // A recent one may belong to another running window of the app.
    const age = Date.now() - (await fsp.stat(path)).mtimeMs
    if (age > 60 * 60 * 1000) await fsp.rm(path, { recursive: true, force: true })
  }
}

let installing: Promise<EngineStatus> | null = null

/** Install whatever is missing or broken. Finished components are kept if another one fails. */
export function installEngine(onProgress: ProgressFn): Promise<EngineStatus> {
  installing ??= (async () => {
    if (!managedInstallSupported) {
      throw new Error('Automatic setup is only available on 64-bit Windows and Linux.')
    }
    const status = await checkEngine()
    const missing = status.components.filter((c) => c.version === null).map((c) => c.key)
    const results = await Promise.allSettled(
      spec()
        .filter((c) => missing.includes(c.key))
        .map((c) => installComponent(c, onProgress))
    )
    const failed = results.find((r) => r.status === 'rejected')
    if (failed) throw failed.reason
    return checkEngine()
  })().finally(() => {
    installing = null
  })
  return installing
}

/**
 * YouTube changes often enough that an old yt-dlp stops working, so replace it
 * whenever the published checksum differs from the installed one.
 */
export async function updateYtdlp(onProgress: ProgressFn): Promise<boolean> {
  if (!managedInstallSupported) return false
  const c = spec()[0]
  const latest = await fetchChecksum(c)
  const current = await fsp.readFile(manifestPath(), 'utf8').catch(() => '')
  if (current.trim() === latest) return false
  log.info('A newer yt-dlp is available')
  await installComponent(c, onProgress)
  return true
}
