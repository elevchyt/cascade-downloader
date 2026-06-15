import { useState } from 'react'
import { Download, Loader2, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { cn, formatBytes } from '@/lib/utils'

interface EngineStatus {
  ready: boolean
  canInstall: boolean
}

type CompState = { phase: 'idle' | 'download' | 'extract' | 'done'; received: number; total: number }

const COMPONENTS = [
  { key: 'yt-dlp' as const, label: 'yt-dlp', hint: 'download engine' },
  { key: 'ffmpeg' as const, label: 'FFmpeg', hint: 'conversion & merging' }
]

interface SetupScreenProps {
  status: EngineStatus
  onReady: () => void
}

export function SetupScreen({ status, onReady }: SetupScreenProps): React.JSX.Element {
  const [installing, setInstalling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [prog, setProg] = useState<Record<'yt-dlp' | 'ffmpeg', CompState>>({
    'yt-dlp': { phase: 'idle', received: 0, total: 0 },
    ffmpeg: { phase: 'idle', received: 0, total: 0 }
  })

  async function recheck(): Promise<void> {
    const s = await window.cascade.checkEngine()
    if (s.ready) onReady()
  }

  async function start(): Promise<void> {
    setInstalling(true)
    setError(null)
    setProg({
      'yt-dlp': { phase: 'idle', received: 0, total: 0 },
      ffmpeg: { phase: 'idle', received: 0, total: 0 }
    })
    const unsub = window.cascade.onEngineProgress((p) => {
      setProg((prev) => ({
        ...prev,
        [p.component]: { phase: p.phase, received: p.received, total: p.total }
      }))
    })
    const res = await window.cascade.installEngine()
    unsub()
    setInstalling(false)
    if (res.ok) onReady()
    else setError(res.error ?? 'The engine could not be installed.')
  }

  function rowPercent(s: CompState): number {
    if (s.phase === 'done') return 100
    if (s.phase === 'extract') return 100
    if (s.total > 0) return Math.min(100, (s.received / s.total) * 100)
    return s.phase === 'idle' ? 0 : 5
  }

  return (
    <div className="app-backdrop flex h-screen w-screen flex-col items-center justify-center px-8">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center text-center">
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary shadow-xl shadow-primary/30">
            <Download className="h-8 w-8 text-primary-foreground" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Set up Cascade</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {status.canInstall ? (
              <>
                Cascade needs its media engine — <span className="text-foreground">yt-dlp</span> and{' '}
                <span className="text-foreground">FFmpeg</span> — to download and convert videos.
                This is a one-time setup of about&nbsp;120&nbsp;MB.
              </>
            ) : (
              <>
                Cascade needs <span className="text-foreground">yt-dlp</span> and{' '}
                <span className="text-foreground">FFmpeg</span> available on your PATH. Install them,
                then re-check below.
              </>
            )}
          </p>
        </div>

        {/* Progress rows — shown while installing or after */}
        {status.canInstall && (installing || error) && (
          <div className="mt-7 space-y-4 rounded-xl border border-border bg-card/60 p-4">
            {COMPONENTS.map(({ key, label, hint }) => {
              const s = prog[key]
              const pct = rowPercent(s)
              const done = s.phase === 'done'
              return (
                <div key={key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      {done ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : installing ? (
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      ) : (
                        <span className="h-4 w-4" />
                      )}
                      {label}
                      <span className="text-xs font-normal text-muted-foreground">{hint}</span>
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {s.phase === 'extract'
                        ? 'Extracting…'
                        : s.total > 0
                          ? `${formatBytes(s.received)} / ${formatBytes(s.total)}`
                          : done
                            ? 'Done'
                            : ''}
                    </span>
                  </div>
                  <Progress
                    value={pct}
                    indicatorClassName={cn(done && 'bg-emerald-400')}
                  />
                </div>
              )
            })}
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="whitespace-pre-wrap break-words">{error}</span>
          </div>
        )}

        <div className="mt-7">
          {status.canInstall ? (
            <Button size="lg" className="w-full text-base font-semibold" disabled={installing} onClick={start}>
              {installing ? (
                <>
                  <Loader2 className="animate-spin" />
                  Installing engine…
                </>
              ) : error ? (
                <>
                  <RefreshCw />
                  Retry
                </>
              ) : (
                <>
                  <Download />
                  Download &amp; install engine
                </>
              )}
            </Button>
          ) : (
            <Button size="lg" variant="secondary" className="w-full" onClick={recheck}>
              <RefreshCw />
              Re-check
            </Button>
          )}
          <p className="mt-3 text-center text-xs text-muted-foreground">
            Saved to your app data folder · only needed once
          </p>
        </div>
      </div>
    </div>
  )
}
