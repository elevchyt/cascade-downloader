import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { SignInState } from '@/lib/types'

/** Opens the sign-in dialog; `retry` runs once a browser has been chosen. */
export const SignInContext = createContext<(retry?: () => void) => void>(() => {})
export const useSignIn = (): ((retry?: () => void) => void) => useContext(SignInContext)

interface SignInDialogProps {
  state: SignInState
  onSave: (browser: string | null) => void
  onClose: () => void
}

export function SignInDialog({ state, onSave, onClose }: SignInDialogProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const [browser, setBrowser] = useState(state.browser ?? state.available[0]?.id ?? '')

  useEffect(() => ref.current?.showModal(), [])

  return (
    <dialog
      ref={ref}
      aria-labelledby="signin-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      className="no-drag w-full max-w-md rounded-2xl border border-border bg-card p-6 text-foreground shadow-2xl backdrop:bg-black/60"
    >
      <h2 id="signin-title" className="text-base font-semibold">
        Use your YouTube sign-in
      </h2>
      <div className="mt-2 space-y-2 text-sm text-muted-foreground">
        <p>
          When YouTube wants to confirm you&rsquo;re not a bot, Cascade can use the sign-in from
          your browser. Sign in to YouTube there first, then choose that browser here.
        </p>
        <p>
          It is used only when YouTube asks for it, and only sent to YouTube. Downloading a lot
          while signed in can lead YouTube to limit your account.
        </p>
      </div>

      {state.available.length > 0 ? (
        <fieldset className="mt-4 space-y-1">
          <legend className="sr-only">Browser</legend>
          {state.available.map((b) => (
            <label
              key={b.id}
              className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-secondary/40"
            >
              <input
                type="radio"
                name="browser"
                className="accent-primary"
                checked={browser === b.id}
                onChange={() => setBrowser(b.id)}
              />
              {b.label}
            </label>
          ))}
        </fieldset>
      ) : (
        <p className="mt-4 rounded-lg bg-secondary/40 p-3 text-sm">
          No supported browser found. Install Firefox, sign in to YouTube there, and try again.
        </p>
      )}

      <div className="mt-6 flex justify-end gap-2">
        {state.browser && (
          <Button variant="ghost" className="mr-auto" onClick={() => onSave(null)}>
            Turn off
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!browser} onClick={() => onSave(browser)}>
          Use this sign-in
        </Button>
      </div>
    </dialog>
  )
}
