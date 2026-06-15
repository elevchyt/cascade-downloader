import { Download } from 'lucide-react'
import { Badge } from '@/components/ui/badge'

interface TitleBarProps {
  env: { ytdlp: string | null; ffmpeg: string | null } | null
}

export function TitleBar({ env }: TitleBarProps): React.JSX.Element {
  const ready = env?.ytdlp && env?.ffmpeg
  return (
    <header className="drag-region flex h-11 items-center justify-between px-4 select-none">
      <div className="flex items-center gap-2.5">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary shadow-lg shadow-primary/30">
          <Download className="h-4 w-4 text-primary-foreground" />
        </div>
        <span className="text-sm font-semibold tracking-tight">Cascade</span>
        <span className="text-xs text-muted-foreground">YouTube Downloader</span>
      </div>
      <div className="no-drag flex items-center gap-2 pr-32">
        {env &&
          (ready ? (
            <Badge variant="success">Engine ready</Badge>
          ) : (
            <Badge variant="warning">
              {!env.ytdlp ? 'yt-dlp missing' : 'ffmpeg missing'}
            </Badge>
          ))}
      </div>
    </header>
  )
}
