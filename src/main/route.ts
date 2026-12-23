import { signInReason } from './errors'
import { log } from './logger'
import { signInBrowser } from './signin'

/** How yt-dlp reaches YouTube. */
interface Route {
  ipv4: boolean
  cookies: boolean
}

// What last got past the bot check, so later requests skip the failing steps.
let preferred: Route = { ipv4: false, cookies: false }

const NETWORK_ERROR = /network is unreachable|failed to resolve|name resolution|no route to host|address family/i

function isYouTube(url: string): boolean {
  try {
    return /(^|\.)(youtube\.com|youtu\.be)$/.test(new URL(url).hostname)
  } catch {
    return false
  }
}

/**
 * One request, retried differently when YouTube asks for a sign-in:
 * first over IPv4 (YouTube often distrusts only the IPv6 address), then with
 * the browser sign-in, if the user turned that on.
 */
export class RouteFinder {
  private route: Route = { ...preferred }
  private triedIpv4 = preferred.ipv4
  private signInError: string | null = null
  private readonly browser: string | null

  constructor(url: string) {
    // The sign-in is for YouTube only, never for other sites yt-dlp supports.
    this.browser = isYouTube(url) ? signInBrowser() : null
  }

  args(): string[] {
    return [
      ...(this.route.ipv4 ? ['--force-ipv4'] : []),
      ...(this.route.cookies && this.browser ? ['--cookies-from-browser', this.browser] : [])
    ]
  }

  succeeded(): void {
    // Only the bot check applies to every video; other reasons concern a single one.
    if (this.signInError && signInReason(this.signInError) === 'bot') preferred = { ...this.route }
  }

  /** The error to show, or null when another route is worth trying. */
  failed(output: string): string | null {
    let error = output
    if (this.route.ipv4 && NETWORK_ERROR.test(output)) {
      // No IPv4 here (any more): undo that step and keep the original reason.
      this.route.ipv4 = false
      preferred.ipv4 = false
      if (!this.signInError) return output
      error = this.signInError
    }
    const reason = signInReason(error)
    if (!reason) return error
    this.signInError = error
    if (reason === 'bot' && !this.triedIpv4) {
      this.triedIpv4 = true
      this.route.ipv4 = true
      log.info('YouTube asked for a sign-in; trying again over IPv4')
      return null
    }
    if (!this.route.cookies && this.browser) {
      this.route.cookies = true
      log.info('YouTube asked for a sign-in; trying again with the browser sign-in')
      return null
    }
    return error
  }
}

/** Forget what worked before, e.g. after the sign-in setting changed. */
export function resetRoute(): void {
  preferred = { ipv4: preferred.ipv4, cookies: false }
}
