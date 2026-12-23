import { redact } from './logger'

/** What the renderer shows: a plain sentence, with the raw output kept for reports. */
export interface ErrorReport {
  message: string
  details: string
  /** Signing in to YouTube could solve this. */
  needsSignIn?: boolean
}

// First match wins, so specific causes come before generic ones.
const KNOWN: [RegExp, string][] = [
  [
    /cookies? database|cookies? from .*(failed|could not)|failed to decrypt|unsupported (browser|keyring)/i,
    'Cascade could not read the sign-in from your browser. Close that browser and try again, or choose another one.'
  ],
  [
    /ENOTFOUND|EAI_AGAIN|ENETUNREACH|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|name resolution|getaddrinfo failed|network is unreachable/i,
    'No internet connection. Check your network and try again.'
  ],
  [/ENOSPC|no space left/i, 'Your disk is full. Free up some space and try again.'],
  [
    /confirm you.{1,3}re not a bot/i,
    'YouTube wants to confirm you’re not a bot. Use your YouTube sign-in, or try again later.'
  ],
  [/confirm your age|age.restricted/i, 'This video is age-restricted and needs a signed-in account.'],
  [/private video|video is private/i, 'This video is private.'],
  [/members.only|join this channel/i, 'This video is for channel members only.'],
  [
    /not (made this video )?available in your country|geo.?restrict/i,
    'This video is not available in your country.'
  ],
  [/premieres in|live event will begin/i, 'This video has not been released yet.'],
  [/video unavailable|video has been removed|no longer available/i, 'This video is unavailable.'],
  [/unsupported URL|is not a valid URL/i, 'That link is not supported.'],
  [
    /HTTP Error 429|too many requests/i,
    'YouTube is limiting requests from your connection. Wait a few minutes and try again.'
  ],
  [
    /HTTP Error 403/i,
    'YouTube refused the download. Try again. If it keeps failing, restart Cascade so it can update its engine.'
  ],
  [
    /no video formats found|requested format is not available|failed to extract|precondition check failed/i,
    'YouTube did not offer a downloadable version. Restart Cascade so it can update its engine, then try again.'
  ],
  [
    /unable to create directory|EACCES|EPERM|EROFS|permission denied|read-only file system/i,
    'Cascade is not allowed to write there. Choose another folder or check its permissions.'
  ],
  [
    /ERR_CONNECTION|ERR_TIMED_OUT|ERR_CERT|ECONNRESET|ECONNREFUSED|ETIMEDOUT|timed out|connection (reset|aborted)|incomplete ?read/i,
    'The connection was interrupted. Try again.'
  ]
]

/** Why YouTube wants a signed-in user, if that is what the output says. */
export function signInReason(raw: string): 'bot' | 'account' | null {
  const errors = raw.split(/\r?\n/).filter((l) => l.startsWith('ERROR:')).join('\n')
  if (/confirm you.{1,3}re not a bot/i.test(errors)) return 'bot'
  if (/confirm your age|members.only|join this channel|private video/i.test(errors)) return 'account'
  return null
}

function fallbackMessage(raw: string): string {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const line = lines.filter((l) => l.startsWith('ERROR:')).at(-1) ?? lines[0] ?? 'Unknown error'
  return line
    .replace(/^ERROR:\s*(\[[^\]]+\]\s*(\S+:\s)?)?/, '')
    .replace(/;?\s*please report this issue.*/i, '')
    .slice(0, 300)
}

export function toReport(err: unknown, context?: string): ErrorReport {
  const e = err as { stderr?: string; message?: string; stack?: string; killed?: boolean }
  const raw =
    typeof err === 'string' ? err : e?.stderr?.trim() || e?.message || String(err)
  const cause = err instanceof Error && err.cause ? `\nCaused by: ${String(err.cause)}` : ''
  // Warnings often mention things that were retried successfully: judge by the errors.
  const errorLines = raw.split(/\r?\n/).filter((l) => l.startsWith('ERROR:')).join('\n')
  const subject = (errorLines || raw) + cause
  const known = e?.killed
    ? 'That took too long and was stopped. Try again.'
    : KNOWN.find(([re]) => re.test(subject))?.[1]
  return {
    message: known ?? fallbackMessage(raw),
    needsSignIn: signInReason(raw) !== null,
    details: redact([context, raw + cause].filter(Boolean).join('\n'))
  }
}
