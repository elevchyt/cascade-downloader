import { useEffect, useRef } from 'react'
import { Loader2, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { ErrorNotice } from '@/components/ErrorNotice'
import { formatBytes } from '@/lib/utils'
import type { UpdateState } from '@/lib/types'

interface UpdateDialogProps {
  update: UpdateState
  activeDownloads: number
  onClose: () => void
}

export function UpdateDialog({
  update,
  activeDownloads,
  onClose
}: UpdateDialogProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const { phase } = update
  const installing = phase === 'installing'

  // A native modal dialog traps focus and closes on Escape.
  useEffect(() => ref.current?.showModal(), [])

  return (
    <dialog
      ref={ref}
      aria-labelledby="update-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!installing) onClose()
      }}
      className="no-drag w-full max-w-md rounded-2xl border border-border bg-card p-6 text-foreground shadow-2xl backdrop:bg-black/60"
    >
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary">
          <Sparkles className="h-5 w-5 text-primary-foreground" />
        </div>
        <div>
          <h2 id="update-title" className="text-base font-semibold">
            {phase === 'downloaded' || installing
              ? `Cascade ${update.version} is ready`
              : `Cascade ${update.version} is available`}
          </h2>
          <p className="text-xs text-muted-foreground">You have {update.currentVersion}</p>
        </div>
      </div>

      {phase === 'available' && update.notes && (
        <div className="mt-4 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-secondary/40 p-3 text-xs leading-relaxed text-muted-foreground">
          {update.notes}
        </div>
      )}

      {phase === 'downloading' && (
        <div className="mt-5 space-y-2">
          <Progress value={update.percent} />
          <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
            <span>
              {update.total > 0
                ? `${formatBytes(update.received)} / ${formatBytes(update.total)}`
                : 'Starting download…'}
            </span>
            <span>
              {update.total > 0 &&
                `${Math.round(update.percent)}% · ${formatBytes(update.bytesPerSecond)}/s`}
            </span>
          </div>
        </div>
      )}

      {phase === 'downloaded' && (
        <p className="mt-4 text-sm text-muted-foreground">
          {activeDownloads > 0
            ? `Restarting now stops ${activeDownloads === 1 ? 'a running download' : `${activeDownloads} running downloads`}.`
            : 'Restart Cascade to finish the update.'}
        </p>
      )}

      {phase === 'error' && update.error && <ErrorNotice className="mt-4" error={update.error} />}

      <div className="mt-6 flex justify-end gap-2">
        {phase === 'error' && (
          <Button variant="ghost" onClick={() => window.cascade.openReleases()}>
            Download manually
          </Button>
        )}
        {!installing && (
          <Button variant="outline" onClick={onClose}>
            {phase === 'downloading' ? 'Hide' : 'Later'}
          </Button>
        )}
        {phase === 'available' && (
          <Button onClick={() => window.cascade.downloadUpdate()}>
            Update now
          </Button>
        )}
        {phase === 'error' && (
          <Button onClick={() => window.cascade.downloadUpdate()}>
            <RefreshCw />
            Retry
          </Button>
        )}
        {(phase === 'downloaded' || installing) && (
          <Button disabled={installing} onClick={() => window.cascade.installUpdate()}>
            {installing && <Loader2 className="animate-spin" />}
            {installing ? 'Restarting…' : 'Restart now'}
          </Button>
        )}
      </div>
    </dialog>
  )
}
