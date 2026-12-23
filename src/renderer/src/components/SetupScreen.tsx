import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Download, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { ErrorNotice } from '@/components/ErrorNotice'
import { cn, formatBytes } from '@/lib/utils'
import type { ComponentKey, EngineProgress, EngineStatus, ErrorReport } from '@/lib/types'

const LABELS: Record<ComponentKey, { label: string; hint: string }> = {
  'yt-dlp': { label: 'yt-dlp', hint: 'download engine' },
  ffmpeg: { label: 'FFmpeg', hint: 'conversion & merging' },
  deno: { label: 'Deno', hint: 'YouTube player support' }
}

interface SetupScreenProps {
  status: EngineStatus
  onReady: () => void
}

export function SetupScreen({ status, onReady }: SetupScreenProps): React.JSX.Element {
  const missing = status.components.filter((c) => c.version === null)
  const [installing, setInstalling] = useState(false)
  const [error, setError] = useState<ErrorReport | null>(null)
  const [progress, setProgress] = useState<Partial<Record<ComponentKey, EngineProgress>>>({})
  const started = useRef(false)

  const start = useCallback(async (): Promise<void> => {
    setInstalling(true)
    setError(null)
    // Keep finished rows; the ones that failed start over.
    setProgress((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([, p]) => p.phase === 'done'))
    )
    const res = await window.cascade.installEngine()
    setInstalling(false)
    if (res.ok) onReady()
    else if (res.error) setError(res.error)
  }, [onReady])

  // Subscribed for the whole screen: the last events can arrive after the install call returns.
  useEffect(
    () =>
      window.cascade.onEngineProgress((p) => setProgress((prev) => ({ ...prev, [p.component]: p }))),
    []
  )

  // Missing components are installed right away, without asking.
  useEffect(() => {
    if (!status.canInstall || started.current) return
    started.current = true
    void start()
  }, [status.canInstall, start])

  async function recheck(): Promise<void> {
    if ((await window.cascade.checkEngine()).ready) onReady()
  }

  const rows = missing.map((c) => {
    const p = progress[c.key]
    const total = p?.phase === 'download' && p.total > 0 ? p.total : c.approxBytes
    const fraction = !p || p.phase === 'error' ? 0 : p.phase === 'download' ? p.received / total : 1
    return { key: c.key, phase: p?.phase, total, received: p?.received ?? 0, fraction }
  })
  const totalBytes = rows.reduce((sum, r) => sum + r.total, 0)
  const overall =
    totalBytes > 0 ? (rows.reduce((sum, r) => sum + r.total * r.fraction, 0) / totalBytes) * 100 : 0

  return (
    <div className="app-backdrop flex h-screen w-screen flex-col items-center justify-center overflow-y-auto px-8">
      <div className="drag-region absolute inset-x-0 top-0 h-11" />
      <div className="w-full max-w-md py-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary shadow-xl shadow-primary/30">
            <Download className="h-8 w-8 text-primary-foreground" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Setting up Cascade</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {status.canInstall
              ? `Downloading the tools Cascade needs, about ${formatBytes(totalBytes, 0)}. This happens once.`
              : 'Install yt-dlp and FFmpeg so they are available on your PATH, then check again.'}
          </p>
        </div>

        {status.canInstall && (
          <>
            <div className="mt-7 space-y-2">
              <Progress value={overall} aria-label="Overall setup progress" />
              <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
                <span>{installing ? 'Installing…' : error ? 'Setup stopped' : 'Starting…'}</span>
                <span>{Math.floor(overall)}%</span>
              </div>
            </div>

            <div className="mt-4 space-y-4 rounded-xl border border-border bg-card/60 p-4">
              {rows.map((r) => (
                <div key={r.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      {r.phase === 'done' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      ) : r.phase === 'error' ? (
                        <AlertCircle className="h-4 w-4 text-red-300" />
                      ) : (
                        <Loader2
                          className={cn('h-4 w-4 text-primary', installing && 'animate-spin')}
                        />
                      )}
                      {LABELS[r.key].label}
                      <span className="text-xs font-normal text-muted-foreground">
                        {LABELS[r.key].hint}
                      </span>
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {r.phase === 'done'
                        ? 'Done'
                        : r.phase === 'error'
                          ? 'Failed'
                          : r.phase === 'verify'
                            ? 'Verifying…'
                            : r.phase === 'extract'
                              ? 'Unpacking…'
                              : r.phase === 'download'
                                ? `${formatBytes(r.received)} / ${formatBytes(r.total)}`
                                : 'Waiting…'}
                    </span>
                  </div>
                  <Progress
                    value={r.fraction * 100}
                    aria-label={`${LABELS[r.key].label} progress`}
                    indicatorClassName={cn(r.phase === 'done' && 'bg-emerald-400')}
                  />
                </div>
              ))}
            </div>
          </>
        )}

        {error && <ErrorNotice className="mt-4" error={error} />}

        {(error || !status.canInstall) && (
          <Button size="lg" className="mt-6 w-full" onClick={status.canInstall ? start : recheck}>
            <RefreshCw />
            {status.canInstall ? 'Retry' : 'Check again'}
          </Button>
        )}
      </div>
    </div>
  )
}
