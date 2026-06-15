// Gathers the standalone binaries the app ships with into resources/bin:
//   - ffmpeg  (from the ffmpeg-static npm package)
//   - ffprobe (from the ffprobe-static npm package)
//   - yt-dlp  (downloaded from the latest GitHub release — a self-contained
//              executable that does NOT require Python on the user's machine)
//
// electron-builder copies resources/bin into the packaged app (see
// electron-builder.yml -> extraResources), and the app resolves these by
// absolute path at runtime, so end users never need anything on their PATH.

import { createWriteStream, existsSync, mkdirSync, copyFileSync, chmodSync, statSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { get } from 'https'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const binDir = join(root, 'resources', 'bin')
mkdirSync(binDir, { recursive: true })

const isWin = process.platform === 'win32'
const exe = (name) => (isWin ? `${name}.exe` : name)

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = createWriteStream(dest)
    const request = (u) =>
      get(u, { headers: { 'User-Agent': 'cascade-downloader-build' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume()
          request(res.headers.location)
          return
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} for ${u}`))
          return
        }
        res.pipe(file)
        file.on('finish', () => file.close(() => resolve()))
      }).on('error', (err) => {
        file.close()
        reject(err)
      })
    request(url)
  })
}

async function main() {
  // ffmpeg + ffprobe come from the static npm packages (downloaded on install).
  const ffmpegStatic = (await import('ffmpeg-static')).default
  const ffprobeStatic = (await import('ffprobe-static')).default
  if (!ffmpegStatic || !existsSync(ffmpegStatic)) {
    throw new Error('ffmpeg-static binary not found — run `npm install` first.')
  }
  const ffmpegOut = join(binDir, exe('ffmpeg'))
  const ffprobeOut = join(binDir, exe('ffprobe'))
  copyFileSync(ffmpegStatic, ffmpegOut)
  copyFileSync(ffprobeStatic.path, ffprobeOut)
  if (!isWin) {
    chmodSync(ffmpegOut, 0o755)
    chmodSync(ffprobeOut, 0o755)
  }
  console.log(`✓ ffmpeg  -> ${ffmpegOut}`)
  console.log(`✓ ffprobe -> ${ffprobeOut}`)

  // yt-dlp: self-contained release executable (no Python needed).
  const ytdlpOut = join(binDir, exe('yt-dlp'))
  const asset = isWin ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp'
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`
  console.log(`… downloading yt-dlp from ${url}`)
  await download(url, ytdlpOut)
  if (!isWin) chmodSync(ytdlpOut, 0o755)
  const mb = (statSync(ytdlpOut).size / 1024 / 1024).toFixed(1)
  console.log(`✓ yt-dlp  -> ${ytdlpOut} (${mb} MB)`)

  console.log('\nAll binaries ready in resources/bin')
}

main().catch((err) => {
  console.error('\nfetch-binaries failed:', err.message)
  process.exit(1)
})
