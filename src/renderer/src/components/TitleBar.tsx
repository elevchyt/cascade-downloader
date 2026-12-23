import { Download, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { UpdateState } from '@/lib/types'

interface TitleBarProps {
  update: UpdateState | null
  onShowUpdate: () => void
  /** Percent while a newer yt-dlp is being fetched in the background. */
  engineUpdate: number | null
}

export function TitleBar({ update, onShowUpdate, engineUpdate }: TitleBarProps): React.JSX.Element {
  return (
    <header className="drag-region flex h-11 items-center justify-between px-4 select-none">
      <div className="flex items-center gap-2.5">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary shadow-lg shadow-primary/30">
          <Download className="h-4 w-4 text-primary-foreground" />
        </div>
        <span className="text-sm font-semibold tracking-tight">Cascade</span>
        <span className="text-xs text-muted-foreground">
          YouTube Downloader{update && ` · ${update.currentVersion}`}
        </span>
      </div>
      <div className="no-drag flex items-center gap-2 pr-32">
        {update && update.phase !== 'none' && (
          <button onClick={onShowUpdate}>
            <Badge>
              {update.phase === 'downloading'
                ? `Downloading update ${Math.round(update.percent)}%`
                : update.phase === 'downloaded'
                  ? 'Restart to update'
                  : `Update to ${update.version}`}
            </Badge>
          </button>
        )}
        {engineUpdate !== null ? (
          <Badge variant="secondary" className="gap-1 tabular-nums">
            <Loader2 className="h-3 w-3 animate-spin" />
            Updating yt-dlp {Math.floor(engineUpdate)}%
          </Badge>
        ) : (
          <Badge variant="success">Engine ready</Badge>
        )}
      </div>
    </header>
  )
}
