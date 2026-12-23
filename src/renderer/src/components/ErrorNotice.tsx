import { useState } from 'react'
import { AlertCircle, X } from 'lucide-react'
import { useSignIn } from '@/components/SignInDialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { ErrorReport } from '@/lib/types'

interface ErrorNoticeProps {
  error: ErrorReport
  className?: string
  onDismiss?: () => void
  /** Runs again once the user has chosen a YouTube sign-in. */
  onRetry?: () => void
}

/** An error in plain words, with the raw output and ways to report it one click away. */
export function ErrorNotice({
  error,
  className,
  onDismiss,
  onRetry
}: ErrorNoticeProps): React.JSX.Element {
  const openSignIn = useSignIn()
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  async function copy(): Promise<void> {
    await window.cascade.copyReport(error)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const link = 'rounded underline-offset-2 hover:text-foreground hover:underline'

  return (
    <div
      role="alert"
      className={cn(
        'flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-red-300',
        className
      )}
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-wrap break-words">{error.message}</p>
        {error.needsSignIn && (
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => openSignIn(onRetry)}
          >
            Use my YouTube sign-in
          </Button>
        )}
        {open && (
          <pre className="mt-2 max-h-40 select-text overflow-auto whitespace-pre-wrap break-all rounded-md bg-black/40 p-2 text-[11px] leading-relaxed text-muted-foreground">
            {error.details}
          </pre>
        )}
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <button className={link} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide details' : 'Show details'}
          </button>
          <button className={link} onClick={copy}>
            {copied ? 'Copied' : 'Copy details'}
          </button>
          <button className={link} onClick={() => window.cascade.openLog()}>
            Open log
          </button>
          <button className={link} onClick={() => window.cascade.reportIssue(error)}>
            Report on GitHub
          </button>
        </div>
      </div>
      {onDismiss && (
        <button aria-label="Dismiss" className="shrink-0 hover:text-foreground" onClick={onDismiss}>
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
