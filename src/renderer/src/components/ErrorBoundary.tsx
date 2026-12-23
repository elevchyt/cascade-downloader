import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorNotice } from '@/components/ErrorNotice'

/** Shows a rendering crash instead of leaving an empty window. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    window.cascade.logError(`${error.stack ?? error.message}${info.componentStack ?? ''}`)
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="app-backdrop flex h-screen flex-col items-center justify-center gap-4 px-8">
        <ErrorNotice
          className="w-full max-w-md"
          error={{
            message: 'Something went wrong while showing Cascade.',
            details: error.stack ?? error.message
          }}
        />
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </div>
    )
  }
}
