# Cascade — YouTube Downloader

A slick, dark-mode desktop app for downloading YouTube **videos** and **playlists** — as full video or audio-only — with format and quality conversion. Built with **Electron**, **React**, **Tailwind**, and **shadcn/ui**, powered by **yt-dlp** + **ffmpeg**.

![dark mode](https://img.shields.io/badge/theme-dark-09090b) ![electron](https://img.shields.io/badge/electron-33-47848F) ![license](https://img.shields.io/badge/license-MIT-blue)

## Features

- **Single videos and full playlists** — paste any video or playlist URL.
- **Video mode** — choose the container (`MP4`, `MKV`, `WebM`) and a max resolution. `MP4` uses H.264 so it plays everywhere, up to 1080p; `MKV` and `WebM` go up to 4K. Streams are merged/remuxed into the format you pick.
- **Audio-only mode** — extract to `MP3`, `OGG Vorbis`, or `OGG Opus` at a chosen bitrate (96–320 kbps, or source-best), or to `WAV` (16/24-bit, 32-bit float) or `FLAC` (16/24-bit).
- **Live preview** — fetch the title, channel, thumbnail, and playlist size before downloading.
- **Download queue** — concurrent jobs with real-time progress, speed, ETA, and per-playlist position.
- **Embed thumbnail + metadata**, pick the output folder, cancel in flight, and open the result in your file manager.
- **Slick dark UI** — shadcn/ui (new-york) components, frameless window, ambient gradient backdrop.

## Requirements

**End users need nothing installed.** On launch, Cascade checks its media engine
and downloads whatever is missing or broken, with a progress bar for each part:

- [**yt-dlp**](https://github.com/yt-dlp/yt-dlp), the download engine
- [**FFmpeg**/**ffprobe**](https://ffmpeg.org/) for merging, remuxing, and audio conversion
- [**Deno**](https://deno.com/), the JavaScript runtime yt-dlp needs for YouTube

The one-time download is about 140 MB on Linux and 170 MB on Windows. Every file
is checked against its published checksum and test-run before it is used. The
engine lives in the app-data folder (`%APPDATA%/cascade-downloader/bin` on
Windows, `~/.config/cascade-downloader/bin` on Linux).

Copies of yt-dlp or FFmpeg already on your `PATH` are **not** used: YouTube
rejects outdated yt-dlp versions, which is what distro packages usually are.
Cascade also updates its own yt-dlp in the background on launch.

## Updates

On launch, Cascade checks this repo's
[releases](https://github.com/elevchyt/cascade-downloader/releases) and asks
before downloading or installing a new version. Version 1.0.0 has no updater, so
it has to be replaced by hand once.

## When YouTube asks if you're a bot

YouTube sometimes distrusts a connection. Cascade first tries again over IPv4. If
that is not enough, choose **Use my YouTube sign-in** and pick a browser where you
are signed in to YouTube. The sign-in is used only when YouTube asks for one, and is
only sent to YouTube. On Windows this works with Firefox only, because Chrome-based
browsers do not let other apps read their sign-in.

## When something goes wrong

Errors are shown in plain language, with **Show details**, **Copy details**,
**Open log**, and **Report on GitHub** (opens a prefilled issue for you to review;
nothing is sent automatically). The log is `logs/cascade.log` in the app-data folder.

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
fetched on launch, not bundled, so the installer stays lightweight.

- `pnpm make:icon` — regenerate the app icon (`build/icon.ico`, `build/icon.png`, `resources/icon.png`).
- `pnpm build:dir` — produce an unpacked `release/win-unpacked/` build (no installer) for quick testing.

## Build (Linux AppImage)

```bash
pnpm build:linux
```

Produces a portable `release/Cascade-<version>-x86_64.AppImage`. FFmpeg comes from
the [yt-dlp FFmpeg builds](https://github.com/yt-dlp/FFmpeg-Builds) and is unpacked with the system `tar` and `xz`.

## Publishing a release

1. Bump `version` in `package.json`, then run `pnpm build:linux` and `pnpm build:win`.
2. Create a GitHub release tagged `v<version>` and attach these files from `release/`:
   - `Cascade-<version>-x86_64.AppImage` and `latest-linux.yml`
   - `Cascade-<version>-setup.exe`, `Cascade-<version>-setup.exe.blockmap`, and `latest.yml`

The updater reads the two `.yml` files. A release without them is invisible to it.

## Tech stack

| Layer       | Choice                                              |
| ----------- | --------------------------------------------------- |
| Shell       | Electron 33 + electron-vite                         |
| UI          | React 18, TypeScript, Tailwind CSS, shadcn/ui       |
| Icons       | lucide-react                                        |
| Package mgr | pnpm                                                |
| Engine      | yt-dlp + ffmpeg/ffprobe + Deno (managed by the app) |
| Packaging   | electron-builder (NSIS, AppImage)                   |

## How it works

The renderer (React) sends download requests over a typed `contextBridge` API to the Electron main process, which spawns `yt-dlp` with the appropriate arguments and streams parsed progress back to the UI. yt-dlp handles the actual downloading and hands off to `ffmpeg` for any format conversion or audio extraction.

- `src/main/engine.ts` checks, installs, and updates the engine; `SetupScreen` shows the progress.
- `src/main/updater.ts` wraps `electron-updater`; `UpdateDialog` is the prompt.
- `src/main/errors.ts` turns raw errors into readable messages; `ErrorNotice` displays them.

> Download content you have the rights to. Respect YouTube's Terms of Service and applicable copyright law.

## License

MIT
