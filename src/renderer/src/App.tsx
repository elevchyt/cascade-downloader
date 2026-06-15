import { useEffect, useRef, useState } from 'react'
import { Inbox, Trash2, Loader2 } from 'lucide-react'
import { TitleBar } from '@/components/TitleBar'
import { SetupScreen } from '@/components/SetupScreen'
import { DownloadForm, type StartConfig } from '@/components/DownloadForm'
import { QueueItem } from '@/components/QueueItem'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import type { Job } from '@/lib/types'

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

interface EngineGate {
  ready: boolean
  canInstall: boolean
}

function App(): React.JSX.Element {
  const [env, setEnv] = useState<{ ytdlp: string | null; ffmpeg: string | null } | null>(null)
  const [gate, setGate] = useState<'checking' | 'setup' | 'ready'>('checking')
  const [engineStatus, setEngineStatus] = useState<EngineGate>({ ready: false, canInstall: true })
  const [outputDir, setOutputDir] = useState('')
  const [jobs, setJobs] = useState<Job[]>([])
  const jobsRef = useRef<Job[]>([])
  jobsRef.current = jobs

  // Boot: verify the engine (yt-dlp + ffmpeg) is available before showing the app.
  useEffect(() => {
    window.cascade.getDefaultDownloadDir().then(setOutputDir)
    window.cascade.checkEngine().then((s) => {
      setEngineStatus({ ready: s.ready, canInstall: s.canInstall })
      setEnv({ ytdlp: s.ytdlp, ffmpeg: s.ffmpeg })
      setGate(s.ready ? 'ready' : 'setup')
    })
  }, [])

  function handleEngineReady(): void {
    window.cascade.checkEngine().then((s) => setEnv({ ytdlp: s.ytdlp, ffmpeg: s.ffmpeg }))
    setGate('ready')
  }

  // Subscribe to download progress events from the main process.
  useEffect(() => {
    const unsub = window.cascade.onDownloadEvent((ev) => {
      setJobs((prev) =>
        prev.map((job) => {
          if (job.id !== ev.jobId) return job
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
              return { ...job, status: 'error', error: ev.message }
            default:
              return job
          }
        })
      )
    })
    return unsub
  }, [])

  async function handlePickFolder(): Promise<void> {
    const dir = await window.cascade.selectFolder(outputDir)
    if (dir) setOutputDir(dir)
  }

  function handleStart(config: StartConfig): void {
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
      downloadPlaylist: config.downloadPlaylist,
      outputDir,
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
      outputDir,
      mode: config.mode,
      container: config.container,
      videoQuality: config.videoQuality,
      audioFormat: config.audioFormat,
      audioBitrate: config.audioBitrate,
      downloadPlaylist: config.downloadPlaylist,
      embedMetadata: config.embedMetadata
    })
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

  const activeCount = jobs.filter((j) =>
    ['downloading', 'processing', 'queued'].includes(j.status)
  ).length
  const hasFinished = jobs.some((j) => ['done', 'error', 'cancelled'].includes(j.status))

  if (gate === 'checking') {
    return (
      <div className="app-backdrop flex h-screen w-screen items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (gate === 'setup') {
    return <SetupScreen status={engineStatus} onReady={handleEngineReady} />
  }

  return (
    <div className="app-backdrop flex h-screen flex-col overflow-hidden">
      <TitleBar env={env} />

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
                onPickFolder={handlePickFolder}
                onStart={handleStart}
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
                    onOpenFolder={(dir) => window.cascade.openFolder(dir)}
                  />
                ))}
              </div>
            </ScrollArea>
          )}
        </Card>
      </div>
    </div>
  )
}

export default App
