import { useState } from 'react'
import {
  Clapperboard,
  Music,
  FolderOpen,
  Loader2,
  Download,
  ListVideo,
  Link2
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { ErrorNotice } from '@/components/ErrorNotice'
import { useSignIn } from '@/components/SignInDialog'
import { cn, formatDuration } from '@/lib/utils'
import {
  AUDIO_BITRATES,
  AUDIO_FORMATS,
  VIDEO_CONTAINERS,
  bitDepthsFor,
  isLossless,
  qualitiesFor,
  type AudioBitDepth,
  type AudioFormat,
  type DownloadMode,
  type ErrorReport,
  type VideoContainer,
  type VideoInfo
} from '@/lib/types'

export interface StartConfig {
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
}

interface DownloadFormProps {
  outputDir: string
  /** Name of the browser whose YouTube sign-in may be used. */
  signInLabel: string | null
  onPickFolder: () => void
  onStart: (config: StartConfig) => void
}

function Field({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
    </div>
  )
}

export function DownloadForm({
  outputDir,
  signInLabel,
  onPickFolder,
  onStart
}: DownloadFormProps): React.JSX.Element {
  const openSignIn = useSignIn()
  const [url, setUrl] = useState('')
  const [info, setInfo] = useState<VideoInfo | null>(null)
  const [fetching, setFetching] = useState(false)
  const [fetchError, setFetchError] = useState<ErrorReport | null>(null)

  const [mode, setMode] = useState<DownloadMode>('video')
  const [container, setContainer] = useState<VideoContainer>('mp4')
  const [videoQuality, setVideoQuality] = useState('1080')
  const [audioFormat, setAudioFormat] = useState<AudioFormat>('mp3')
  const [audioBitrate, setAudioBitrate] = useState('320')
  const [audioBitDepth, setAudioBitDepth] = useState<AudioBitDepth>('16')
  const [downloadPlaylist, setDownloadPlaylist] = useState(false)
  const [embedMetadata, setEmbedMetadata] = useState(true)

  const looksLikeUrl = /^https?:\/\/\S+$/i.test(url.trim())

  async function handleFetch(): Promise<void> {
    const target = url.trim()
    if (!target) return
    setFetching(true)
    setFetchError(null)
    setInfo(null)
    const res = await window.cascade.getInfo(target)
    setFetching(false)
    if (res.ok && res.info) {
      setInfo(res.info)
      setDownloadPlaylist(res.info.isPlaylist)
    } else {
      setFetchError(res.error ?? { message: 'Could not read that link.', details: target })
    }
  }

  function handleContainer(next: VideoContainer): void {
    setContainer(next)
    if (!qualitiesFor(next).some((q) => q.value === videoQuality)) setVideoQuality('1080')
  }

  function handleAudioFormat(format: AudioFormat): void {
    setAudioFormat(format)
    if (!bitDepthsFor(format).some((d) => d.value === audioBitDepth)) setAudioBitDepth('24')
  }

  function handleStart(): void {
    const target = url.trim()
    if (!target) return
    onStart({
      url: target,
      info,
      mode,
      container,
      videoQuality,
      audioFormat,
      audioBitrate,
      audioBitDepth,
      downloadPlaylist,
      embedMetadata
    })
    // Reset the link, keep the chosen options for the next one.
    setUrl('')
    setInfo(null)
    setFetchError(null)
  }

  return (
    <div className="space-y-5">
      {/* URL row */}
      <div className="space-y-2">
        <Label>YouTube link</Label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={url}
              onChange={(e) => {
                setUrl(e.target.value)
                setInfo(null)
                setFetchError(null)
              }}
              onKeyDown={(e) => e.key === 'Enter' && looksLikeUrl && handleFetch()}
              placeholder="Paste a video or playlist URL…"
              className="pl-9"
              spellCheck={false}
            />
          </div>
          <Button
            variant="secondary"
            onClick={handleFetch}
            disabled={!looksLikeUrl || fetching}
            className="h-11"
          >
            {fetching ? <Loader2 className="animate-spin" /> : 'Preview'}
          </Button>
        </div>
      </div>

      {/* Preview / error */}
      {fetchError && <ErrorNotice error={fetchError} onRetry={handleFetch} />}

      {info && (
        <div className="flex gap-3 rounded-xl border border-border bg-secondary/30 p-3">
          {info.thumbnail ? (
            <img
              src={info.thumbnail}
              alt=""
              className="h-[72px] w-[128px] shrink-0 rounded-lg object-cover"
            />
          ) : (
            <div className="flex h-[72px] w-[128px] shrink-0 items-center justify-center rounded-lg bg-muted">
              <ListVideo className="h-6 w-6 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-sm font-medium leading-snug">{info.title}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{info.uploader}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {info.isPlaylist ? (
                <Badge variant="secondary">
                  <ListVideo className="mr-1 h-3 w-3" />
                  Playlist · {info.playlistCount} videos
                </Badge>
              ) : (
                <Badge variant="secondary">Single video</Badge>
              )}
              {info.duration > 0 && (
                <Badge variant="outline">{formatDuration(info.duration)}</Badge>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mode + options */}
      <Tabs value={mode} onValueChange={(v) => setMode(v as DownloadMode)}>
        <TabsList className="w-full">
          <TabsTrigger value="video" className="flex-1">
            <Clapperboard className="h-4 w-4" />
            Video
          </TabsTrigger>
          <TabsTrigger value="audio" className="flex-1">
            <Music className="h-4 w-4" />
            Audio only
          </TabsTrigger>
        </TabsList>

        <TabsContent value="video">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Format / container">
              <Select value={container} onValueChange={(v) => handleContainer(v as VideoContainer)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VIDEO_CONTAINERS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Quality (max resolution)">
              <Select value={videoQuality} onValueChange={setVideoQuality}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {qualitiesFor(container).map((q) => (
                    <SelectItem key={q.value} value={q.value}>
                      {q.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          {container === 'mp4' && (
            <p className="mt-3 text-xs text-muted-foreground">
              YouTube has H.264 up to 1080p. For 2K or 4K, choose MKV or WebM.
            </p>
          )}
        </TabsContent>

        <TabsContent value="audio">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Audio format">
              <Select value={audioFormat} onValueChange={(v) => handleAudioFormat(v as AudioFormat)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AUDIO_FORMATS.map((f) => (
                    <SelectItem key={f.value} value={f.value}>
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {isLossless(audioFormat) ? (
              <Field label="Bit depth">
                <Select
                  value={audioBitDepth}
                  onValueChange={(v) => setAudioBitDepth(v as AudioBitDepth)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {bitDepthsFor(audioFormat).map((d) => (
                      <SelectItem key={d.value} value={d.value}>
                        {d.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : (
              <Field label="Quality (bitrate)">
                <Select value={audioBitrate} onValueChange={setAudioBitrate}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AUDIO_BITRATES.map((b) => (
                      <SelectItem key={b.value} value={b.value}>
                        {b.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </div>
          {isLossless(audioFormat) && (
            <p className="mt-3 text-xs text-muted-foreground">
              YouTube audio is already compressed, so this makes larger files for editing, not
              better sound.
            </p>
          )}
        </TabsContent>
      </Tabs>

      {/* Toggles */}
      <div className="space-y-3 rounded-xl border border-border bg-secondary/20 p-4">
        <ToggleRow
          label="Download entire playlist"
          hint={
            info && !info.isPlaylist
              ? 'This link is a single video'
              : 'When the link is a playlist, grab every video'
          }
          checked={downloadPlaylist}
          disabled={info ? !info.isPlaylist : false}
          onChange={setDownloadPlaylist}
        />
        <ToggleRow
          label="Embed metadata"
          hint="Title, artist, and chapter tags"
          checked={embedMetadata}
          onChange={setEmbedMetadata}
        />
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">YouTube sign-in</p>
            <p className="text-xs text-muted-foreground">
              {signInLabel
                ? `Uses ${signInLabel} when YouTube asks for it`
                : 'For when YouTube asks if you’re a bot'}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => openSignIn()}>
            {signInLabel ? 'Change' : 'Set up'}
          </Button>
        </div>
      </div>

      {/* Output folder + action */}
      <div className="space-y-2">
        <Label>Save to</Label>
        <div className="flex gap-2">
          <div className="flex h-11 flex-1 items-center truncate rounded-lg border border-input bg-secondary/40 px-3.5 text-sm text-muted-foreground">
            <span className="truncate">{outputDir || 'Loading…'}</span>
          </div>
          <Button variant="outline" onClick={onPickFolder} className="h-11">
            <FolderOpen />
            Change
          </Button>
        </div>
      </div>

      <Button
        size="lg"
        className={cn('w-full text-base font-semibold')}
        disabled={!looksLikeUrl || !outputDir}
        onClick={handleStart}
      >
        <Download />
        Download {mode === 'audio' ? 'audio' : 'video'}
      </Button>
    </div>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  disabled,
  onChange
}: {
  label: string
  hint: string
  checked: boolean
  disabled?: boolean
  onChange: (v: boolean) => void
}): React.JSX.Element {
  return (
    <div className={cn('flex items-center justify-between gap-4', disabled && 'opacity-50')}>
      <div className="space-y-0.5">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  )
}
