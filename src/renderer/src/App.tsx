import { useCallback, useEffect, useState } from 'react'
import { Inbox, Trash2, Loader2 } from 'lucide-react'
import { TitleBar } from '@/components/TitleBar'
import { SetupScreen } from '@/components/SetupScreen'
import { DownloadForm, type StartConfig } from '@/components/DownloadForm'
import { QueueItem } from '@/components/QueueItem'
import { ErrorNotice } from '@/components/ErrorNotice'
import { SignInContext, SignInDialog } from '@/components/SignInDialog'
import { UpdateDialog } from '@/components/UpdateDialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { EngineStatus, ErrorReport, Job, SignInState, UpdateState } from '@/lib/types'

const CONVERTING_STAGES = [
  'Converting audio',
  'Merging streams',
  'Remuxing video',
  'Embedding thumbnail',
  'Writing metadata'
]

function makeId(): string {
  return `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

const ACTIVE: Job['status'][] = ['downloading', 'processing', 'queued']

function App(): React.JSX.Element {
  const [engine, setEngine] = useState<EngineStatus | null>(null)
  const [ready, setReady] = useState(false)
  const [engineUpdate, setEngineUpdate] = useState<number | null>(null)
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [showUpdate, setShowUpdate] = useState(false)
  const [appError, setAppError] = useState<ErrorReport | null>(null)
  const [signIn, setSignIn] = useState<SignInState | null>(null)
  const [signInRequest, setSignInRequest] = useState<{ retry?: () => void } | null>(null)
  const [outputDir, setOutputDir] = useState('')
  const [jobs, setJobs] = useState<Job[]>([])

  useEffect(() => {
    const showError = (reason: unknown): void => {
      const details = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)
      window.cascade.logError(details)
      setAppError({ message: 'Something unexpected went wrong.', details })
    }
    const onError = (e: globalThis.ErrorEvent): void => showError(e.error ?? e.message)
    const onRejection = (e: PromiseRejectionEvent): void => showError(e.reason)
    window.addEventListener('error', onError)
    window.addEventListener('unhandledrejection', onRejection)
    const unsub = window.cascade.onAppError(setAppError)
    return () => {
      window.removeEventListener('error', onError)
      window.removeEventListener('unhandledrejection', onRejection)
      unsub()
    }
  }, [])

  // Prompt when the launch check finds a new release (it may finish before we subscribe).
  useEffect(() => {
    const unsub = window.cascade.onUpdate((s) => {
      setUpdate(s)
      if (s.phase === 'available' || s.phase === 'downloaded' || s.phase === 'error')
        setShowUpdate(true)
    })
    void window.cascade.getUpdate().then((s) => {
      // The snapshot can arrive after a newer event: never let it overwrite one.
      setUpdate((prev) => prev ?? s)
      if (s.phase !== 'none') setShowUpdate(true)
    })
    return unsub
  }, [])

  const handleEngineReady = useCallback(() => setReady(true), [])

  // Boot: verify the engine is available before showing the app.
  useEffect(() => {
    void window.cascade.getSignIn().then(setSignIn)
    void window.cascade.getDefaultDownloadDir().then(setOutputDir)
    void window.cascade.checkEngine().then((s) => {
      setEngine(s)
      setReady(s.ready)
    })
  }, [])

  // Once usable, bring yt-dlp up to date in the background.
  useEffect(() => {
    if (!ready) return
    const unsub = window.cascade.onEngineProgress((p) =>
      setEngineUpdate(
        p.phase === 'done' || p.phase === 'error'
          ? null
          : p.phase === 'download' && p.total > 0
            ? (p.received / p.total) * 100
            : 100
      )
    )
    void window.cascade.updateEngine().finally(() => setEngineUpdate(null))
    return unsub
  }, [ready])

  // Subscribe to download progress events from the main process.
  useEffect(() => {
    const unsub = window.cascade.onDownloadEvent((ev) => {
      setJobs((prev) =>
        prev.map((job) => {
          // Late events must not revive a job the user stopped.
          if (job.id !== ev.jobId || job.status === 'cancelled') return job
          switch (ev.type) {
            case 'progress':
              return {
                ...job,
                status: job.status === 'processing' ? 'processing' : 'downloading',
                percent: ev.percent,
                speed: ev.speed && ev.speed !== 'NA' ? ev.speed : '',
                eta: ev.eta && ev.eta !== 'NA' ? ev.eta : '',
                currentTitle: ev.title || job.currentTitle,
                playlistIndex: ev.playlistIndex || job.playlistIndex,
                playlistCount: ev.playlistCount || job.playlistCount
              }
            case 'stage': {
              const converting = CONVERTING_STAGES.includes(ev.stage)
              return {
                ...job,
                stage: ev.stage,
                status: converting ? 'processing' : job.status
              }
            }
            case 'done':
              return { ...job, status: 'done', percent: 100, speed: '', eta: '', stage: '' }
            case 'error':
              return { ...job, status: 'error', error: ev.error }
            default:
              return job
          }
        })
      )
    })
    return unsub
  }, [])

  const openSignIn = useCallback((retry?: () => void) => {
    // Look again: a browser may have been installed since launch.
    void window.cascade.getSignIn().then((s) => {
      setSignIn(s)
      setSignInRequest({ retry })
    })
  }, [])

  async function handleSaveSignIn(browser: string | null): Promise<void> {
    const retry = signInRequest?.retry
    setSignInRequest(null)
    setSignIn(await window.cascade.setSignIn(browser))
    if (browser) retry?.()
  }

  async function handlePickFolder(): Promise<void> {
    const dir = await window.cascade.selectFolder(outputDir)
    if (dir) setOutputDir(dir)
  }

  function handleStart(config: StartConfig, dir = outputDir): void {
    const id = makeId()
    const job: Job = {
      id,
      url: config.url,
      info: config.info,
      mode: config.mode,
      container: config.container,
      videoQuality: config.videoQuality,
      audioFormat: config.audioFormat,
      audioBitrate: config.audioBitrate,
      audioBitDepth: config.audioBitDepth,
      downloadPlaylist: config.downloadPlaylist,
      embedMetadata: config.embedMetadata,
      outputDir: dir,
      status: 'downloading',
      percent: 0,
      speed: '',
      eta: '',
      stage: 'Starting…',
      currentTitle: config.info?.title ?? '',
      playlistIndex: 0,
      playlistCount: config.info?.playlistCount ?? 1,
      error: null
    }
    setJobs((prev) => [job, ...prev])

    window.cascade.startDownload(id, {
      url: config.url,
      outputDir: dir,
      mode: config.mode,
      container: config.container,
      videoQuality: config.videoQuality,
      audioFormat: config.audioFormat,
      audioBitrate: config.audioBitrate,
      audioBitDepth: config.audioBitDepth,
      downloadPlaylist: config.downloadPlaylist,
      embedMetadata: config.embedMetadata
    })
  }

  function handleRetry(job: Job): void {
    handleRemove(job.id)
    handleStart(job, job.outputDir)
  }

  function handleCancel(id: string): void {
    window.cascade.cancelDownload(id)
    setJobs((prev) =>
      prev.map((j) => (j.id === id ? { ...j, status: 'cancelled', speed: '', eta: '' } : j))
    )
  }

  function handleRemove(id: string): void {
    setJobs((prev) => prev.filter((j) => j.id !== id))
  }

  function clearFinished(): void {
    setJobs((prev) =>
      prev.filter((j) => !['done', 'error', 'cancelled'].includes(j.status))
    )
  }

  const activeCount = jobs.filter((j) => ACTIVE.includes(j.status)).length
  const hasFinished = jobs.some((j) => ['done', 'error', 'cancelled'].includes(j.status))

  const overlays = (
    <>
      {showUpdate && update && update.phase !== 'none' && (
        <UpdateDialog
          update={update}
          activeDownloads={activeCount}
          onClose={() => setShowUpdate(false)}
        />
      )}
      {signInRequest && signIn && (
        <SignInDialog
          state={signIn}
          onSave={handleSaveSignIn}
          onClose={() => setSignInRequest(null)}
        />
      )}
      {appError && (
        <ErrorNotice
          className="fixed bottom-4 right-4 z-50 w-96 bg-card shadow-2xl"
          error={appError}
          onDismiss={() => setAppError(null)}
        />
      )}
    </>
  )

  if (!engine) {
    return (
      <div className="app-backdrop flex h-screen w-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        {overlays}
      </div>
    )
  }

  if (!ready) {
    return (
      <>
        <SetupScreen status={engine} onReady={handleEngineReady} />
        {overlays}
      </>
    )
  }

  return (
    <SignInContext.Provider value={openSignIn}>
      <div className="app-backdrop flex h-screen flex-col overflow-hidden">
        <TitleBar
          update={update}
          onShowUpdate={() => setShowUpdate(true)}
          engineUpdate={engineUpdate}
        />
        {overlays}

        <div className="grid flex-1 grid-cols-[minmax(420px,1fr)_minmax(380px,1.05fr)] gap-5 overflow-hidden p-5 pt-1">
          {/* Left: configure a download */}
          <Card className="overflow-hidden">
            <ScrollArea className="h-full">
              <div className="p-6">
                <h2 className="mb-1 text-base font-semibold">New download</h2>
                <p className="mb-5 text-sm text-muted-foreground">
                  Single videos or whole playlists — video or audio-only.
                </p>
                <DownloadForm
                  outputDir={outputDir}
                  signInLabel={
                    signIn?.available.find((b) => b.id === signIn.browser)?.label ?? null
                  }
                  onPickFolder={handlePickFolder}
                  onStart={(config) => handleStart(config)}
                />
              </div>
            </ScrollArea>
          </Card>

          {/* Right: the queue */}
          <Card className="flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/70 px-5 py-4">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">Queue</h2>
                {activeCount > 0 && (
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-primary">
                    {activeCount} active
                  </span>
                )}
              </div>
              {hasFinished && (
                <Button variant="ghost" size="sm" onClick={clearFinished}>
                  <Trash2 className="h-4 w-4" />
                  Clear finished
                </Button>
              )}
            </div>

            {jobs.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary/60">
                  <Inbox className="h-7 w-7 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-sm font-medium">No downloads yet</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Paste a link and hit download to get started.
                  </p>
                </div>
              </div>
            ) : (
              <ScrollArea className="flex-1">
                <div className="space-y-2.5 p-4">
                  {jobs.map((job) => (
                    <QueueItem
                      key={job.id}
                      job={job}
                      onCancel={handleCancel}
                      onRemove={handleRemove}
                      onRetry={handleRetry}
                      onOpenFolder={(dir) => window.cascade.openFolder(dir)}
                    />
                  ))}
                </div>
              </ScrollArea>
            )}
          </Card>
        </div>
      </div>
    </SignInContext.Provider>
  )
}

export default App
