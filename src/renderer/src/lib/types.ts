export type {
  ComponentKey,
  EngineProgress,
  EngineStatus,
  ErrorReport,
  SignInState,
  UpdateState
} from '../../../preload'
import type { ErrorReport } from '../../../preload'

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

export type JobStatus =
  | 'queued'
  | 'fetching'
  | 'downloading'
  | 'processing'
  | 'done'
  | 'error'
  | 'cancelled'

export interface Job {
  id: string
  url: string
  info: VideoInfo | null
  mode: DownloadMode
  container: VideoContainer
  videoQuality: string
  audioFormat: AudioFormat
  audioBitrate: string
  audioBitDepth: AudioBitDepth
  downloadPlaylist: boolean
  embedMetadata: boolean
  outputDir: string
  status: JobStatus
  percent: number
  speed: string
  eta: string
  stage: string
  currentTitle: string
  playlistIndex: number
  playlistCount: number
  error: ErrorReport | null
}

const VIDEO_QUALITIES: { value: string; label: string }[] = [
  { value: 'best', label: 'Best available' },
  { value: '2160', label: '2160p · 4K' },
  { value: '1440', label: '1440p · 2K' },
  { value: '1080', label: '1080p · Full HD' },
  { value: '720', label: '720p · HD' },
  { value: '480', label: '480p' },
  { value: '360', label: '360p' },
  { value: '240', label: '240p' }
]

/** YouTube offers H.264, which MP4 uses, only up to 1080p. */
export const qualitiesFor = (container: VideoContainer): typeof VIDEO_QUALITIES =>
  container === 'mp4'
    ? VIDEO_QUALITIES.filter((q) => q.value === 'best' || Number(q.value) <= 1080)
    : VIDEO_QUALITIES

export const VIDEO_CONTAINERS: { value: VideoContainer; label: string }[] = [
  { value: 'mp4', label: 'MP4 · H.264 (most compatible)' },
  { value: 'mkv', label: 'MKV · Matroska (any codec)' },
  { value: 'webm', label: 'WebM · VP9 / Opus' }
]

export const AUDIO_FORMATS: { value: AudioFormat; label: string }[] = [
  { value: 'mp3', label: 'MP3 · MPEG Layer-3' },
  { value: 'vorbis', label: 'OGG Vorbis' },
  { value: 'opus', label: 'OGG Opus' },
  { value: 'wav', label: 'WAV · Uncompressed' },
  { value: 'flac', label: 'FLAC · Lossless' }
]

/** Lossless formats have a bit depth instead of a bitrate. */
export const isLossless = (format: AudioFormat): boolean => format === 'wav' || format === 'flac'

const BIT_DEPTHS: { value: AudioBitDepth; label: string }[] = [
  { value: '16', label: '16-bit · CD quality' },
  { value: '24', label: '24-bit · Studio' },
  { value: '32', label: '32-bit float' }
]

/** 32-bit float exists only for WAV. */
export const bitDepthsFor = (format: AudioFormat): typeof BIT_DEPTHS =>
  format === 'wav' ? BIT_DEPTHS : BIT_DEPTHS.filter((d) => d.value !== '32')

export const AUDIO_BITRATES: { value: string; label: string }[] = [
  { value: 'best', label: 'Best (source quality)' },
  { value: '320', label: '320 kbps' },
  { value: '256', label: '256 kbps' },
  { value: '192', label: '192 kbps' },
  { value: '160', label: '160 kbps' },
  { value: '128', label: '128 kbps' },
  { value: '96', label: '96 kbps' }
]
