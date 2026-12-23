import {
  X,
  RotateCw,
  Square,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Music,
  Clapperboard,
  ListVideo
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ErrorNotice } from '@/components/ErrorNotice'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import { isLossless, type Job } from '@/lib/types'

const STATUS_META: Record<
  Job['status'],
  { label: string; variant: 'default' | 'secondary' | 'success' | 'warning' | 'destructive' }
> = {
  queued: { label: 'Queued', variant: 'secondary' },
  fetching: { label: 'Reading link', variant: 'secondary' },
  downloading: { label: 'Downloading', variant: 'default' },
  processing: { label: 'Converting', variant: 'warning' },
  done: { label: 'Completed', variant: 'success' },
  error: { label: 'Failed', variant: 'destructive' },
  cancelled: { label: 'Cancelled', variant: 'secondary' }
}

interface QueueItemProps {
  job: Job
  onCancel: (id: string) => void
  onRemove: (id: string) => void
  onRetry: (job: Job) => void
  onOpenFolder: (dir: string) => void
}

export function QueueItem({
  job,
  onCancel,
  onRemove,
  onRetry,
  onOpenFolder
}: QueueItemProps): React.JSX.Element {
  const meta = STATUS_META[job.status]
  const active = job.status === 'downloading' || job.status === 'processing'
  const isPlaylist = job.downloadPlaylist && job.playlistCount > 1
  const title = job.info?.title ?? job.currentTitle ?? job.url

  return (
    <div className="rounded-xl border border-border bg-card/60 p-3 transition-colors hover:border-border/80">
      <div className="flex gap-3">
        {/* Thumb */}
        <div className="relative h-[60px] w-[106px] shrink-0 overflow-hidden rounded-lg bg-muted">
          {job.info?.thumbnail ? (
            <img src={job.info.thumbnail} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              {job.mode === 'audio' ? (
                <Music className="h-5 w-5 text-muted-foreground" />
              ) : (
                <Clapperboard className="h-5 w-5 text-muted-foreground" />
              )}
            </div>
          )}
          {job.status === 'done' && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50">
              <CheckCircle2 className="h-7 w-7 text-emerald-400" />
            </div>
          )}
        </div>

        {/* Body */}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="line-clamp-1 text-sm font-medium leading-snug">{title}</p>
            <div className="flex shrink-0 items-center gap-1">
              {active && (
                <Button
                  variant="destructive"
                  size="sm"
                  className="h-7 gap-1.5 px-2.5"
                  title="Stop this download"
                  onClick={() => onCancel(job.id)}
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop
                </Button>
              )}
              {job.status === 'done' && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  title="Open folder"
                  onClick={() => onOpenFolder(job.outputDir)}
                >
                  <FolderOpen className="h-4 w-4" />
                </Button>
              )}
              {(job.status === 'error' || job.status === 'cancelled') && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  title="Try again"
                  onClick={() => onRetry(job)}
                >
                  <RotateCw className="h-4 w-4" />
                </Button>
              )}
              {!active && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  title="Remove"
                  onClick={() => onRemove(job.id)}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {/* Meta badges */}
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge variant={meta.variant} className="gap-1">
              {job.status === 'downloading' && <Loader2 className="h-3 w-3 animate-spin" />}
              {job.status === 'error' && <AlertCircle className="h-3 w-3" />}
              {meta.label}
            </Badge>
            <Badge variant="outline" className="uppercase">
              {job.mode === 'audio' ? job.audioFormat : job.container}
            </Badge>
            <Badge variant="outline">
              {job.mode === 'audio'
                ? isLossless(job.audioFormat)
                  ? `${job.audioBitDepth}-bit`
                  : job.audioBitrate === 'best'
                    ? 'best'
                    : `${job.audioBitrate}kbps`
                : job.videoQuality === 'best'
                  ? 'best'
                  : `${job.videoQuality}p`}
            </Badge>
            {isPlaylist && (
              <Badge variant="outline" className="gap-1">
                <ListVideo className="h-3 w-3" />
                {job.playlistIndex > 0
                  ? `${job.playlistIndex}/${job.playlistCount}`
                  : `${job.playlistCount}`}
              </Badge>
            )}
          </div>

          {/* Progress / status line */}
          {(active || job.status === 'queued') && (
            <div className="mt-2.5 space-y-1.5">
              <Progress
                value={job.percent}
                indicatorClassName={cn(
                  job.status === 'processing' && 'bg-amber-400'
                )}
              />
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="truncate">
                  {job.status === 'processing'
                    ? job.stage || 'Converting…'
                    : job.stage || (job.status === 'queued' ? 'Waiting…' : 'Starting…')}
                </span>
                <span className="shrink-0 tabular-nums">
                  {job.percent > 0 && `${job.percent.toFixed(1)}%`}
                  {job.speed && ` · ${job.speed}`}
                  {job.eta && ` · ETA ${job.eta}`}
                </span>
              </div>
            </div>
          )}

          {job.status === 'error' && job.error && (
            <ErrorNotice
              className="mt-2 p-2 text-xs"
              error={job.error}
              onRetry={() => onRetry(job)}
            />
          )}
        </div>
      </div>
    </div>
  )
}
