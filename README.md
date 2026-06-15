# Cascade — YouTube Downloader

A slick, dark-mode desktop app for downloading YouTube **videos** and **playlists** — as full video or audio-only — with format and quality conversion. Built with **Electron**, **React**, **Tailwind**, and **shadcn/ui**, powered by **yt-dlp** + **ffmpeg**.

![dark mode](https://img.shields.io/badge/theme-dark-09090b) ![electron](https://img.shields.io/badge/electron-33-47848F) ![license](https://img.shields.io/badge/license-MIT-blue)

## Features

- **Single videos and full playlists** — paste any video or playlist URL.
- **Video mode** — choose the container (`MP4`, `MKV`, `WebM`) and a max resolution (up to 4K). Streams are merged/remuxed into the format you pick.
- **Audio-only mode** — extract to `MP3`, `OGG Vorbis`, or `OGG Opus` at a chosen bitrate (96–320 kbps, or source-best).
- **Live preview** — fetch the title, channel, thumbnail, and playlist size before downloading.
- **Download queue** — concurrent jobs with real-time progress, speed, ETA, and per-playlist position.
- **Embed thumbnail + metadata**, pick the output folder, cancel in flight, and open the result in your file manager.
- **Slick dark UI** — shadcn/ui (new-york) components, frameless window, ambient gradient backdrop.

## Requirements

The app shells out to two tools that must be available on your `PATH`:

- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp) — the download engine.
- [**ffmpeg**](https://ffmpeg.org/) — for merging, remuxing, and audio conversion.

The title bar shows an **Engine ready** badge when both are detected. On Windows you can install them with:

```powershell
winget install yt-dlp.yt-dlp
winget install Gyan.FFmpeg
```

## Development

```bash
npm install
npm run dev
```

## Build (Windows installer)

```bash
npm run build:win
```

The packaged installer is written to `release/`.

## Tech stack

| Layer       | Choice                                              |
| ----------- | --------------------------------------------------- |
| Shell       | Electron 33 + electron-vite                         |
| UI          | React 18, TypeScript, Tailwind CSS, shadcn/ui       |
| Icons       | lucide-react                                        |
| Engine      | yt-dlp (spawned), ffmpeg                             |

## How it works

The renderer (React) sends download requests over a typed `contextBridge` API to the Electron main process, which spawns `yt-dlp` with the appropriate arguments and streams parsed progress back to the UI. yt-dlp handles the actual downloading and hands off to `ffmpeg` for any format conversion or audio extraction.

> Download content you have the rights to. Respect YouTube's Terms of Service and applicable copyright law.

## License

MIT
