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

**End users need nothing installed.** The installer stays small; on **first
run** Cascade downloads its media engine —
[**yt-dlp**](https://github.com/yt-dlp/yt-dlp) (the download engine) and
[**ffmpeg**/**ffprobe**](https://ffmpeg.org/) (merging, remuxing, audio
conversion) — into the user's app-data folder (`%APPDATA%/cascade-downloader/bin`
on Windows, `~/.config/cascade-downloader/bin` on Linux), a one-time download of
about 120 MB (~80 MB on Linux). A friendly setup screen shows the progress, and
the binaries are resolved by absolute path at runtime — the app never touches the
user's `PATH`.

> In development the app falls back to `yt-dlp` / `ffmpeg` on your `PATH` if they
> exist, so the setup screen is skipped and you can iterate without downloading.

## Development

```bash
pnpm install
pnpm dev
```

This project uses **pnpm**. The repo pins a hoisted node-linker (`pnpm-workspace.yaml`) so
electron-builder can package dependencies correctly.

## Build (Windows installer)

```bash
pnpm build:win
```

Builds the app and produces a small NSIS installer in `release/`. The engine is
fetched on first run, not bundled, so the installer stays lightweight.

- `pnpm make:icon` — regenerate the app icon (`build/icon.ico`, `build/icon.png`, `resources/icon.png`).
- `pnpm build:dir` — produce an unpacked `release/win-unpacked/` build (no installer) for quick testing.

## Build (Linux AppImage)

```bash
pnpm build:linux
```

Produces a portable `release/Cascade-<version>-x86_64.AppImage`. On first run the
engine is fetched from the standalone `yt-dlp_linux` build and a static FFmpeg
build ([johnvansickle.com](https://johnvansickle.com/ffmpeg/)), unpacked with the
system `tar`.

## Tech stack

| Layer       | Choice                                              |
| ----------- | --------------------------------------------------- |
| Shell       | Electron 33 + electron-vite                         |
| UI          | React 18, TypeScript, Tailwind CSS, shadcn/ui       |
| Icons       | lucide-react                                        |
| Package mgr | pnpm                                                |
| Engine      | yt-dlp + ffmpeg/ffprobe (downloaded on first run)   |
| Packaging   | electron-builder (NSIS, AppImage)                   |

## How it works

The renderer (React) sends download requests over a typed `contextBridge` API to the Electron main process, which spawns `yt-dlp` with the appropriate arguments and streams parsed progress back to the UI. yt-dlp handles the actual downloading and hands off to `ffmpeg` for any format conversion or audio extraction.

`src/main/engine.ts` manages the engine: on first run it downloads yt-dlp and ffmpeg into the app-data folder (with a `PATH` fallback in development) and resolves them by absolute path. The first-run download is driven by `SetupScreen` in the renderer.

> Download content you have the rights to. Respect YouTube's Terms of Service and applicable copyright law.

## License

MIT
