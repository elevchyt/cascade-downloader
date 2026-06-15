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

**End users need nothing installed.** The packaged app ships its own copies of
[**yt-dlp**](https://github.com/yt-dlp/yt-dlp) (the download engine) and
[**ffmpeg**/**ffprobe**](https://ffmpeg.org/) (merging, remuxing, audio
conversion). They live in `resources/bin` inside the install and are resolved by
absolute path at runtime — the app never touches the user's `PATH`. The title
bar shows an **Engine ready** badge once they're detected.

> For development the app falls back to `yt-dlp` / `ffmpeg` on your `PATH` if you
> haven't run `pnpm fetch:bin` yet, so you can iterate without bundling.

## Development

```bash
pnpm install
pnpm dev
```

This project uses **pnpm**. The repo pins a hoisted node-linker (`.npmrc`) so
electron-builder can package native dependencies correctly.

## Build (Windows installer)

```bash
pnpm build:win
```

This runs `pnpm fetch:bin` (downloads yt-dlp + copies ffmpeg/ffprobe into
`resources/bin`), builds the app, and produces a self-contained NSIS installer
in `release/`. The installer bundles the binaries, so the result runs on a clean
machine with nothing else installed.

- `pnpm fetch:bin` — gather the bundled binaries on their own.
- `pnpm build:dir` — produce an unpacked `release/win-unpacked/` build (no installer) for quick testing.

## Tech stack

| Layer       | Choice                                              |
| ----------- | --------------------------------------------------- |
| Shell       | Electron 33 + electron-vite                         |
| UI          | React 18, TypeScript, Tailwind CSS, shadcn/ui       |
| Icons       | lucide-react                                        |
| Package mgr | pnpm                                                |
| Engine      | bundled yt-dlp + ffmpeg/ffprobe                     |
| Packaging   | electron-builder (NSIS)                             |

## How it works

The renderer (React) sends download requests over a typed `contextBridge` API to the Electron main process, which spawns the **bundled** `yt-dlp` with the appropriate arguments and streams parsed progress back to the UI. yt-dlp handles the actual downloading and hands off to the bundled `ffmpeg` for any format conversion or audio extraction. Binary paths are resolved by `src/main/binaries.ts` — bundled copies under `resources/bin` in production, with a `PATH` fallback in development.

> Download content you have the rights to. Respect YouTube's Terms of Service and applicable copyright law.

## License

MIT
